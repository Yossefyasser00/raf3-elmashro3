import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  PayoutStatus,
  Prisma,
  RequestStatus,
  RoleName,
  TeachingMode,
  TutorApplicationStatus,
  WorkshopStatus,
  WorkshopType,
} from '@prisma/client';
import { PrismaService } from '../config/prisma.service';
import { SettingsService } from './settings.service';
import { PushService } from '../notifications/push.service';

@Injectable()
export class AdminService {
  constructor(
    private prisma: PrismaService,
    private settings: SettingsService,
    private pushService: PushService,
  ) {}

  // ------------------------------------------------------------
  // 1. PLATFORM OVERVIEW / STATS
  // ------------------------------------------------------------
  async getOverviewStats() {
    const [
      totalUsers,
      totalStudents,
      totalTutors,
      pendingApplications,
      totalRequests,
      activeRequests,
      disputedRequests,
      completedRequests,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.userRole.count({ where: { role: RoleName.STUDENT } }),
      this.prisma.userRole.count({ where: { role: RoleName.TUTOR } }),
      this.prisma.tutorApplication.count({
        where: {
          status: {
            in: [
              TutorApplicationStatus.PENDING,
              TutorApplicationStatus.UNDER_REVIEW,
            ],
          },
        },
      }),
      this.prisma.request.count(),
      this.prisma.request.count({
        where: {
          status: {
            in: [
              RequestStatus.PUBLISHED,
              RequestStatus.MATCHING,
              RequestStatus.TUTOR_SELECTED,
              RequestStatus.CONFIRMED,
              RequestStatus.IN_PROGRESS,
            ],
          },
        },
      }),
      this.prisma.request.count({
        where: { status: RequestStatus.DISPUTED },
      }),
      this.prisma.request.count({
        where: { status: RequestStatus.COMPLETED },
      }),
    ]);

    const commissionPercent = await this.settings.getNumber('COMMISSION_PERCENT');

    return {
      totalUsers,
      totalStudents,
      totalTutors,
      pendingApplications,
      totalRequests,
      activeRequests,
      disputedRequests,
      completedRequests,
      commissionPercent,
    };
  }

  /**
   * Combined resilient dashboard payload in a single serverless invocation
   * so the admin UI avoids 9 parallel cold-start DB spikes and degrades
   * gracefully per section if any single query hits a transient error.
   */
  async getDashboardData() {
    const partialFailures: string[] = [];
    const safe = async <T>(name: string, fn: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await fn();
      } catch (err) {
        console.error(`[AdminDashboard] section "${name}" failed:`, err);
        partialFailures.push(name);
        return fallback;
      }
    };

    const [applications, requests, users, disputes, commission] = await Promise.all([
      safe('applications', () => this.getTutorApplications(), []),
      safe('requests', () => this.getAllRequests(), []),
      safe('users', () => this.getUsers(), []),
      safe('disputes', () => this.getDisputedRequests(), []),
      safe(
        'commission',
        async () => {
          const [commissionPercent, inPersonSurchargePct, locations] = await Promise.all([
            this.settings.getNumber('COMMISSION_PERCENT'),
            this.settings.getNumber('IN_PERSON_SURCHARGE_PCT'),
            this.settings.getLocations(),
          ]);
          return { commissionPercent, inPersonSurchargePct, locations };
        },
        { commissionPercent: 20, inPersonSurchargePct: 5, locations: [] },
      ),
    ]);

    const [payouts, workshops, invoices, enrollments] = await Promise.all([
      safe('payouts', () => this.getPayouts(), []),
      safe('workshops', () => this.getWorkshops(), []),
      safe(
        'invoices',
        () => this.getAllInvoices(),
        { invoices: [], totalRevenue: 0, totalCommission: 0 },
      ),
      safe('enrollments', () => this.getAllWorkshopEnrollments(), []),
    ]);

    return {
      applications,
      requests,
      users,
      disputes,
      commission,
      payouts,
      workshops,
      invoices,
      enrollments,
      partialFailures,
    };
  }

  // ------------------------------------------------------------
  // 2. TEACHER APPLICATIONS (ACCEPT / REJECT / REQUEST CHANGES)
  // ------------------------------------------------------------
  async getTutorApplications(status?: TutorApplicationStatus) {
    // 1. Auto-discover all users with TUTOR role or tutorProfile who don't have an application record yet
    const tutorsWithoutApp = await this.prisma.user.findMany({
      where: {
        roles: { some: { role: RoleName.TUTOR } },
        tutorApplications: { none: {} },
      },
      include: { tutorProfile: true },
    });

    if (tutorsWithoutApp.length > 0) {
      await this.prisma.tutorApplication.createMany({
        data: tutorsWithoutApp.map((u) => ({
          userId: u.id,
          universityName: 'جامعة المنصورة',
          facultyName: u.tutorProfile?.facultyName || 'غير محدد',
          experienceSummary: u.tutorProfile?.bio ?? 'طلب انضمام مسجل كمدرس',
          preferredMode: u.tutorProfile?.teachingMode ?? TeachingMode.BOTH,
          status: u.tutorProfile?.isVerified
            ? TutorApplicationStatus.ACCEPTED
            : TutorApplicationStatus.PENDING,
        })),
        skipDuplicates: true,
      });
    }

    return this.prisma.tutorApplication.findMany({
      where: status ? { status } : undefined,
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            avatarUrl: true,
            createdAt: true,
            tutorProfile: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async toggleFeaturedTutor(tutorId: string, isFeatured: boolean) {
    return this.prisma.tutorProfile.update({
      where: { id: tutorId },
      data: { isFeaturedOnHome: isFeatured },
    });
  }

  async createTutorProfileForUser(
    userId: string,
    dto: {
      fullName?: string;
      bio?: string;
      priceMinEGP?: number | null;
      priceMaxEGP?: number | null;
      teachingMode?: any;
      isFeaturedOnHome?: boolean;
    },
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    await this.prisma.userRole.upsert({
      where: {
        userId_role: {
          userId,
          role: RoleName.TUTOR,
        },
      },
      create: {
        userId,
        role: RoleName.TUTOR,
      },
      update: {},
    });

    if (dto.fullName) {
      await this.prisma.user.update({
        where: { id: userId },
        data: { fullName: dto.fullName },
      });
    }

    const profile = await this.prisma.tutorProfile.upsert({
      where: { userId },
      create: {
        userId,
        bio: dto.bio ?? 'مدرس معتمد في فك زنقة',
        teachingMode: dto.teachingMode ?? 'BOTH',
        priceMinEGP: dto.priceMinEGP ?? 150,
        priceMaxEGP: dto.priceMaxEGP ?? 400,
        isVerified: true,
        verifiedAt: new Date(),
        isFeaturedOnHome: dto.isFeaturedOnHome ?? false,
      },
      update: {
        bio: dto.bio ?? undefined,
        teachingMode: dto.teachingMode ?? undefined,
        priceMinEGP: dto.priceMinEGP ?? undefined,
        priceMaxEGP: dto.priceMaxEGP ?? undefined,
        isVerified: true,
        verifiedAt: new Date(),
        isFeaturedOnHome: dto.isFeaturedOnHome ?? undefined,
      },
      include: {
        user: {
          select: { fullName: true, avatarUrl: true },
        },
        faculty: true,
        university: true,
      },
    });

    return profile;
  }

  async updateTutorProfile(
    tutorProfileId: string,
    dto: {
      fullName?: string;
      bio?: string;
      priceMinEGP?: number | null;
      priceMaxEGP?: number | null;
      teachingMode?: any;
      isFeaturedOnHome?: boolean;
    },
  ) {
    const profile = await this.prisma.tutorProfile.findUnique({
      where: { id: tutorProfileId },
      include: { user: true },
    });

    if (!profile) {
      throw new NotFoundException('Tutor profile not found');
    }

    const updateData: Prisma.TutorProfileUpdateInput = {
      bio: dto.bio,
      teachingMode: dto.teachingMode,
      priceMinEGP: dto.priceMinEGP ?? null,
      priceMaxEGP: dto.priceMaxEGP ?? null,
      isFeaturedOnHome: dto.isFeaturedOnHome,
    };

    if (dto.fullName) {
      await this.prisma.user.update({
        where: { id: profile.userId },
        data: { fullName: dto.fullName },
      });
    }

    return this.prisma.tutorProfile.update({
      where: { id: tutorProfileId },
      data: updateData,
      include: {
        user: {
          select: { fullName: true, avatarUrl: true },
        },
        faculty: true,
        university: true,
      },
    });
  }

  private async cleanupBookingsTx(tx: Prisma.TransactionClient, bookingIds: string[]) {
    if (bookingIds.length === 0) return;
    await tx.quizAttempt.deleteMany({ where: { bookingId: { in: bookingIds } } });
    await tx.review.deleteMany({ where: { bookingId: { in: bookingIds } } });
    await tx.payment.deleteMany({ where: { bookingId: { in: bookingIds } } });
    await tx.booking.deleteMany({ where: { id: { in: bookingIds } } });
  }

  private async cleanupTutorProfileTx(tx: Prisma.TransactionClient, tutorProfileId: string) {
    const bookings = await tx.booking.findMany({
      where: { tutorId: tutorProfileId },
      select: { id: true },
    });
    await this.cleanupBookingsTx(tx, bookings.map((b) => b.id));
    await tx.review.deleteMany({ where: { tutorId: tutorProfileId } });
    await tx.requestMatch.deleteMany({ where: { tutorId: tutorProfileId } });
    await tx.tutorSubject.deleteMany({ where: { tutorId: tutorProfileId } });
    await tx.tutorTopic.deleteMany({ where: { tutorId: tutorProfileId } });
    await tx.availability.deleteMany({ where: { tutorId: tutorProfileId } });
    await tx.request.updateMany({
      where: { selectedTutorId: tutorProfileId },
      data: { selectedTutorId: null },
    });
    await tx.tutorProfile.delete({ where: { id: tutorProfileId } });
  }

  async deleteTutorProfile(tutorProfileId: string) {
    const profile = await this.prisma.tutorProfile.findUnique({
      where: { id: tutorProfileId },
      include: { user: { select: { fullName: true, avatarUrl: true } } },
    });

    if (!profile) {
      throw new NotFoundException('Tutor profile not found');
    }

    await this.prisma.$transaction(async (tx) => {
      await this.cleanupTutorProfileTx(tx, tutorProfileId);
    });

    return profile;
  }

  async toggleFeaturedWorkshop(workshopId: string, isFeatured: boolean) {
    return this.prisma.workshop.update({
      where: { id: workshopId },
      data: { isFeaturedOnHome: isFeatured },
    });
  }

  async reviewTutorApplication(
    applicationId: string,
    adminId: string,
    dto: {
      status: TutorApplicationStatus;
      adminNotes?: string;
    },
  ) {
    const application = await this.prisma.tutorApplication.findUnique({
      where: { id: applicationId },
      include: { user: true },
    });

    if (!application) {
      throw new NotFoundException('Tutor application not found');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      // 1. Update the application status
      const updatedApp = await tx.tutorApplication.update({
        where: { id: applicationId },
        data: {
          status: dto.status,
          adminNotes: dto.adminNotes,
          reviewedByAdminId: adminId,
          reviewedAt: new Date(),
        },
      });

      // 2. If ACCEPTED, grant TUTOR role and create/update TutorProfile
      if (dto.status === TutorApplicationStatus.ACCEPTED) {
        // Ensure user has TUTOR role
        await tx.userRole.upsert({
          where: {
            userId_role: {
              userId: application.userId,
              role: RoleName.TUTOR,
            },
          },
          create: {
            userId: application.userId,
            role: RoleName.TUTOR,
          },
          update: {},
        });

        // Ensure TutorProfile is created and marked verified
        await tx.tutorProfile.upsert({
          where: { userId: application.userId },
          create: {
            userId: application.userId,
            facultyName: application.facultyName || null,
            bio: application.experienceSummary ?? 'مدرس معتمد في فك زنقة',
            teachingMode: application.preferredMode,
            isVerified: true,
            verifiedAt: new Date(),
            priceMinEGP: 150,
            priceMaxEGP: 400,
          },
          update: {
            ...(application.facultyName ? { facultyName: application.facultyName } : {}),
            isVerified: true,
            verifiedAt: new Date(),
            teachingMode: application.preferredMode,
          },
        });
      }

      // 3. If REJECTED, make sure tutor verification is false
      if (dto.status === TutorApplicationStatus.REJECTED) {
        const existingProfile = await tx.tutorProfile.findUnique({
          where: { userId: application.userId },
        });
        if (existingProfile) {
          await tx.tutorProfile.update({
            where: { userId: application.userId },
            data: { isVerified: false },
          });
        }
      }

      return updatedApp;
    });

    try {
      if (dto.status === TutorApplicationStatus.ACCEPTED) {
        await this.pushService.sendToUser(application.userId, {
          title: '🎉 تم قبول طلب انضمامك!',
          body: 'مبروك! تم قبولك كمدرس على منصة فك زنقة ويمكنك الآن استقبال الطلبات',
          url: '/dashboard/tutor?tab=overview',
          tag: 'application-accepted',
        });
      } else if (dto.status === TutorApplicationStatus.REJECTED) {
        await this.pushService.sendToUser(application.userId, {
          title: '📋 تحديث بخصوص طلب الانضمام',
          body: dto.adminNotes ? `تم مراجعة طلبك: ${dto.adminNotes}` : 'تم مراجعة طلبك كمدرس — يرجى مراجعة التفاصيل',
          url: '/dashboard/tutor?tab=overview',
          tag: 'application-rejected',
        });
      }
    } catch {}

    return result;
  }

  async deleteTutorApplication(applicationId: string) {
    const application = await this.prisma.tutorApplication.findUnique({
      where: { id: applicationId },
    });
    if (!application) {
      throw new NotFoundException('Tutor application not found');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.tutorApplication.delete({ where: { id: applicationId } });

      const profile = await tx.tutorProfile.findUnique({
        where: { userId: application.userId },
      });
      if (profile) {
        await this.cleanupTutorProfileTx(tx, profile.id);
      }

      await tx.userRole.deleteMany({
        where: { userId: application.userId, role: RoleName.TUTOR },
      });
    });

    return { ok: true, id: applicationId };
  }

  // ------------------------------------------------------------
  // 3. ALL STUDENT REQUESTS OVERSIGHT
  // ------------------------------------------------------------
  async getAllRequests(filters?: {
    status?: RequestStatus;
    search?: string;
  }) {
    const where: Prisma.RequestWhereInput = {};

    if (filters?.status) {
      where.status = filters.status;
    }

    if (filters?.search) {
      where.OR = [
        { description: { contains: filters.search, mode: 'insensitive' } },
        { student: { fullName: { contains: filters.search, mode: 'insensitive' } } },
        { student: { email: { contains: filters.search, mode: 'insensitive' } } },
        { subject: { name: { contains: filters.search, mode: 'insensitive' } } },
      ];
    }

    return this.prisma.request.findMany({
      where,
      include: {
        student: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            studentProfile: {
              select: { facultyName: true, gradeLevel: true },
            },
          },
        },
        university: { select: { id: true, name: true } },
        faculty: { select: { id: true, name: true } },
        subject: { select: { id: true, name: true } },
        topic: { select: { id: true, name: true } },
        booking: {
          select: {
            id: true,
            startsAt: true,
            priceEGP: true,
            tutor: {
              select: {
                id: true,
                user: { select: { id: true, fullName: true, email: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 150,
    });
  }

  async overrideRequestStatus(
    requestId: string,
    adminId: string,
    newStatus: RequestStatus,
    reason?: string,
  ) {
    const req = await this.prisma.request.findUnique({
      where: { id: requestId },
    });
    if (!req) throw new NotFoundException('Request not found');

    return this.prisma.$transaction([
      this.prisma.request.update({
        where: { id: requestId },
        data: { status: newStatus },
      }),
      this.prisma.requestStatusHistory.create({
        data: {
          requestId,
          fromStatus: req.status,
          toStatus: newStatus,
          changedByUserId: adminId,
          reason: reason ?? 'Admin status override',
        },
      }),
    ]);
  }

  async deleteRequest(requestId: string) {
    const req = await this.prisma.request.findUnique({
      where: { id: requestId },
      select: { id: true },
    });
    if (!req) {
      throw new NotFoundException('Request not found');
    }

    await this.prisma.$transaction(async (tx) => {
      const bookings = await tx.booking.findMany({
        where: { requestId },
        select: { id: true },
      });
      await this.cleanupBookingsTx(tx, bookings.map((b) => b.id));
      await tx.request.delete({ where: { id: requestId } });
    });

    return { ok: true, id: requestId };
  }

  // ------------------------------------------------------------
  // 4. USER DIRECTORY & PERMISSIONS
  // ------------------------------------------------------------
  async getUsers(search?: string, role?: RoleName) {
    const where: Prisma.UserWhereInput = {};

    if (search) {
      where.OR = [
        { fullName: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (role) {
      where.roles = {
        some: { role },
      };
    }

    return this.prisma.user.findMany({
      where,
      include: {
        roles: true,
        studentProfile: true,
        tutorProfile: true,
        tutorApplications: {
          select: { facultyName: true },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async createWorkshop(dto: {
    title: string;
    description?: string;
    startsAt: string;
    endsAt: string;
    type?: WorkshopType;
    priceEGP?: number;
    capacity?: number;
    tutorId?: string;
  }) {
    return this.prisma.workshop.create({
      data: {
        title: dto.title,
        description: dto.description ?? null,
        type: dto.type ?? (dto.priceEGP && dto.priceEGP > 0 ? WorkshopType.PAID : WorkshopType.FREE),
        priceEGP: dto.priceEGP ? Number(dto.priceEGP) : null,
        startsAt: new Date(dto.startsAt),
        endsAt: new Date(dto.endsAt),
        capacity: dto.capacity ? Number(dto.capacity) : null,
        tutorId: dto.tutorId ?? null,
        status: WorkshopStatus.PENDING,
      },
    });
  }

  async getWorkshops(status?: WorkshopStatus) {
    return this.prisma.workshop.findMany({
      where: status ? { status } : undefined,
      include: {
        tutor: {
          select: {
            id: true,
            fullName: true,
            email: true,
            avatarUrl: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updateWorkshopStatus(id: string, status: WorkshopStatus) {
    const workshop = await this.prisma.workshop.findUnique({ where: { id } });
    if (!workshop) {
      throw new NotFoundException('Workshop not found');
    }

    const shouldFeatureOnHome = status === WorkshopStatus.APPROVED || status === WorkshopStatus.PUBLISHED;

    const updated = await this.prisma.workshop.update({
      where: { id },
      data: {
        status,
        isFeaturedOnHome: shouldFeatureOnHome ? true : false,
      },
    });

    const isApproved = status === WorkshopStatus.APPROVED || status === WorkshopStatus.PUBLISHED;
    const isRejected = status === WorkshopStatus.REJECTED;

    if (workshop.tutorId && (isApproved || isRejected)) {
      try {
        await this.pushService.sendToUser(workshop.tutorId, {
          title: isApproved ? '🎉 تمت الموافقة على ورشتك!' : '❌ تم رفض الورشة',
          body: isApproved
            ? `تمت الموافقة على ورشة "${workshop.title}" ونشرها للطلاب`
            : `تم رفض طلب ورشة "${workshop.title}" من قبل الإدارة`,
          url: '/dashboard/tutor?tab=workshops',
          tag: `workshop-${id}`,
        });
      } catch {}
    }

    return updated;
  }

  async grantFreeAccess(workshopId: string, studentId: string, adminId: string) {
    const workshop = await this.prisma.workshop.findUnique({ where: { id: workshopId } });
    if (!workshop) {
      throw new NotFoundException('Workshop not found');
    }

    const student = await this.prisma.user.findUnique({ where: { id: studentId } });
    if (!student) {
      throw new NotFoundException('Student not found');
    }

    return this.prisma.workshopFreeAccess.create({
      data: {
        workshopId,
        studentId,
        grantedById: adminId,
      },
    });
  }

  async getPayouts() {
    return this.prisma.payoutRequest.findMany({
      include: {
        tutor: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updatePayoutStatus(id: string, status: PayoutStatus) {
    const payout = await this.prisma.payoutRequest.findUnique({ where: { id } });
    if (!payout) {
      throw new NotFoundException('Payout request not found');
    }

    const updated = await this.prisma.payoutRequest.update({
      where: { id },
      data: { status },
    });

    try {
      const isApproved = status === PayoutStatus.APPROVED || status === PayoutStatus.PAID;
      const isRejected = status === PayoutStatus.REJECTED;
      if (isApproved || isRejected) {
        await this.pushService.sendToUser(payout.tutorId, {
          title: isApproved ? '✅ تم تحويل أرباحك' : '❌ تم رفض طلب السحب',
          body: isApproved
            ? `تمت الموافقة على طلب سحب ${payout.amountEGP} ج.م وتم التحويل بنجاح`
            : `تم رفض طلب سحب ${payout.amountEGP} ج.م — تواصل مع الإدارة للمزيد`,
          url: '/dashboard/tutor?tab=earnings',
          tag: `payout-${id}`,
        });
      }
    } catch {}

    return updated;
  }

  async editUserInfo(userId: string, dto: { fullName?: string; phone?: string }) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const fullName = dto.fullName?.trim();
    const phone = dto.phone?.trim() || null;

    return this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(fullName ? { fullName } : {}),
        ...(dto.phone !== undefined ? { phone } : {}),
      },
    });
  }

  async toggleUserActive(userId: string, isActive: boolean) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { isActive },
    });
  }

  async deleteUser(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { tutorProfile: true },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    await this.prisma.$transaction(async (tx) => {
      // 1. Clean up TutorProfile and its bookings/matches/reviews if exists
      if (user.tutorProfile) {
        await this.cleanupTutorProfileTx(tx, user.tutorProfile.id);
      }

      // 2. Clean up student's requests & their bookings
      const userRequests = await tx.request.findMany({
        where: { studentId: userId },
        select: { id: true },
      });
      const requestIds = userRequests.map((r) => r.id);
      if (requestIds.length > 0) {
        const reqBookings = await tx.booking.findMany({
          where: { requestId: { in: requestIds } },
          select: { id: true },
        });
        await this.cleanupBookingsTx(tx, reqBookings.map((b) => b.id));
        await tx.request.deleteMany({ where: { id: { in: requestIds } } });
      }

      // 3. Clean up remaining non-cascade relations
      await tx.payment.deleteMany({ where: { userId } });
      await tx.review.deleteMany({ where: { authorId: userId } });
      await tx.quizAttempt.deleteMany({ where: { userId } });
      await tx.workshop.updateMany({ where: { tutorId: userId }, data: { tutorId: null } });
      await tx.message.deleteMany({ where: { senderId: userId } });
      await tx.conversation.deleteMany({
        where: { OR: [{ studentId: userId }, { tutorId: userId }] },
      });

      // 4. Delete the user (cascades roles, studentProfile, notifications, pushSubscriptions, etc.)
      await tx.user.delete({ where: { id: userId } });
    });

    return { ok: true, id: userId };
  }

  async grantUserRole(userId: string, role: RoleName) {
    return this.prisma.userRole.upsert({
      where: { userId_role: { userId, role } },
      create: { userId, role },
      update: {},
    });
  }

  async revokeUserRole(userId: string, role: RoleName) {
    return this.prisma.userRole.deleteMany({
      where: { userId, role },
    });
  }

  // ------------------------------------------------------------
  // 5. DISPUTES & RESOLUTION
  // ------------------------------------------------------------
  async getDisputedRequests() {
    return this.prisma.request.findMany({
      where: { status: RequestStatus.DISPUTED },
      include: {
        student: { select: { id: true, fullName: true, email: true } },
        booking: {
          include: {
            tutor: { include: { user: true } },
            payment: true,
          },
        },
        statusHistory: {
          orderBy: { createdAt: 'desc' },
        },
      },
    });
  }

  async resolveDispute(
    requestId: string,
    adminId: string,
    resolution: 'REFUND_STUDENT' | 'PAYOUT_TUTOR' | 'SPLIT',
    adminNotes?: string,
  ) {
    const request = await this.prisma.request.findUnique({
      where: { id: requestId },
      include: {
        booking: {
          include: {
            payment: true,
            tutor: { select: { userId: true } },
          },
        },
      },
    });

    if (!request) throw new NotFoundException('Request not found');

    const res = await this.prisma.$transaction(async (tx) => {
      const nextStatus =
        resolution === 'REFUND_STUDENT'
          ? RequestStatus.CANCELLED
          : RequestStatus.COMPLETED;

      await tx.request.update({
        where: { id: requestId },
        data: { status: nextStatus },
      });

      await tx.requestStatusHistory.create({
        data: {
          requestId,
          fromStatus: RequestStatus.DISPUTED,
          toStatus: nextStatus,
          changedByUserId: adminId,
          reason: `Dispute resolved (${resolution}): ${adminNotes ?? 'No notes'}`,
        },
      });

      return { success: true, resolution, nextStatus };
    });

    try {
      const resolutionText =
        resolution === 'REFUND_STUDENT'
          ? 'تم البت في الشكوى برد المبلغ وإلغاء الجلسة'
          : resolution === 'PAYOUT_TUTOR'
            ? 'تم البت في الشكوى بتحويل المستحقات للمدرس وإغلاق النزاع'
            : 'تم البت في الشكوى بالتسوية 50/50 بين الطرفين';

      await this.pushService.sendToUser(request.studentId, {
        title: '⚖️ تم الرد على شكواك من الإدارة',
        body: resolutionText,
        url: '/dashboard/student?tab=requests',
        tag: `dispute-resolved-${requestId}`,
      });

      if (request.booking?.tutor?.userId) {
        await this.pushService.sendToUser(request.booking.tutor.userId, {
          title: '⚖️ قرار الإدارة بخصوص النزاع',
          body: resolutionText,
          url: '/dashboard/tutor?tab=bookings',
          tag: `dispute-resolved-tutor-${requestId}`,
        });
      }
    } catch {}

    return res;
  }

  // ------------------------------------------------------------
  // INVOICES: All platform payments (sessions + workshops)
  // ------------------------------------------------------------
  async getAllInvoices() {
    const COMMISSION = 0.20;

    // Session invoices: requests with payment submitted or confirmed+
    const sessionRequests = await this.prisma.request.findMany({
      where: {
        status: {
          in: [
            RequestStatus.TUTOR_SELECTED,
            RequestStatus.PAYMENT_PENDING,
            RequestStatus.CONFIRMED,
            RequestStatus.IN_PROGRESS,
            RequestStatus.COMPLETED,
            RequestStatus.STUDENT_RATED,
            RequestStatus.DISPUTED,
          ],
        },
        budgetEGP: { not: null },
      },
      include: {
        student: { select: { id: true, fullName: true, email: true } },
        subject: { select: { name: true } },
        topic: { select: { name: true } },
        negotiations: {
          where: { status: 'ACCEPTED' },
          include: {
            tutor: { select: { id: true, fullName: true, email: true } },
          },
          take: 1,
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    // Workshop enrollment invoices: paid workshops only
    const workshopEnrollments = await this.prisma.workshopEnrollment.findMany({
      where: {
        workshop: { type: 'PAID', priceEGP: { not: null } },
      },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        workshop: {
          select: {
            id: true,
            title: true,
            priceEGP: true,
            startsAt: true,
            tutor: { select: { id: true, fullName: true, email: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const sessionInvoices = sessionRequests.map((r) => {
      const acceptedNeg = (r.negotiations as any[])[0];
      return {
        id: `SES-${r.id.slice(0, 8).toUpperCase()}`,
        type: 'SESSION' as const,
        requestId: r.id,
        student: (r as any).student,
        tutor: acceptedNeg?.tutor ?? null,
        subject: (r as any).subject?.name ?? (r as any).topic?.name ?? 'جلسة خاصة',
        amountEGP: r.budgetEGP ?? 0,
        platformCommissionEGP: Math.round((r.budgetEGP ?? 0) * COMMISSION),
        tutorNetEGP: Math.round((r.budgetEGP ?? 0) * (1 - COMMISSION)),
        status: r.status,
        date: r.updatedAt,
        paymentSenderAccount: (r as any).paymentSenderAccount ?? null,
        paymentMethodUsed: (r as any).paymentMethodUsed ?? null,
        paymentScreenshotUrl: (r as any).paymentScreenshotUrl ?? null,
      };
    });

    const workshopInvoices = workshopEnrollments.map((e) => ({
      id: `WRK-${e.id.slice(0, 8).toUpperCase()}`,
      type: 'WORKSHOP' as const,
      enrollmentId: e.id,
      student: e.user,
      tutor: (e.workshop as any).tutor ?? null,
      subject: e.workshop.title,
      amountEGP: e.workshop.priceEGP ?? 0,
      platformCommissionEGP: Math.round((e.workshop.priceEGP ?? 0) * COMMISSION),
      tutorNetEGP: Math.round((e.workshop.priceEGP ?? 0) * (1 - COMMISSION)),
      status: e.status === 'APPROVED' ? 'PAID' : e.status,
      date: e.createdAt,
      paymentSenderAccount: (e as any).paymentSenderAccount ?? null,
      paymentMethodUsed: (e as any).paymentMethodUsed ?? null,
      paymentScreenshotUrl: (e as any).paymentScreenshotUrl ?? null,
    }));

    const allInvoices = [...sessionInvoices, ...workshopInvoices].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
    );

    const totalRevenue = allInvoices.reduce((s, i) => s + i.amountEGP, 0);
    const totalCommission = allInvoices.reduce((s, i) => s + i.platformCommissionEGP, 0);

    return { invoices: allInvoices, totalRevenue, totalCommission };
  }

  // ------------------------------------------------------------
  // SESSIONS PAYMENT APPROVAL
  // ------------------------------------------------------------
  async approveRequestPayment(requestId: string, adminId: string) {
    const request = await this.prisma.request.findUnique({
      where: { id: requestId },
      include: { booking: true },
    });
    if (!request) throw new NotFoundException('Request not found');

    const fromStatus = request.status;
    await this.prisma.request.update({
      where: { id: requestId },
      data: { status: RequestStatus.CONFIRMED },
    });

    await this.prisma.requestStatusHistory.create({
      data: {
        requestId,
        fromStatus,
        toStatus: RequestStatus.CONFIRMED,
        changedByUserId: adminId,
        reason: 'Admin verified and approved student payment',
      },
    });

    try {
      await this.pushService.sendToUser(request.studentId, {
        title: '✅ تم تأكيد دفعك وتفعيل الجلسة!',
        body: 'الإدارة أكدت استلام التحويل وبإمكانك دخول القاعة المباشرة عند الموعد',
        url: '/dashboard/student?tab=requests',
        tag: `payment-approved-${requestId}`,
      });
    } catch {}

    return this.prisma.request.findUnique({
      where: { id: requestId },
      include: { booking: true, negotiations: true },
    });
  }

  async rejectRequestPayment(requestId: string, adminId: string, reason?: string) {
    const request = await this.prisma.request.findUnique({
      where: { id: requestId },
    });
    if (!request) throw new NotFoundException('Request not found');

    const fromStatus = request.status;
    await this.prisma.request.update({
      where: { id: requestId },
      data: { status: RequestStatus.CANCELLED },
    });

    await this.prisma.requestStatusHistory.create({
      data: {
        requestId,
        fromStatus,
        toStatus: RequestStatus.CANCELLED,
        changedByUserId: adminId,
        reason: reason || 'Admin rejected student payment',
      },
    });

    try {
      await this.pushService.sendToUser(request.studentId, {
        title: '❌ لم يتم تأكيد التحويل',
        body: reason || 'تم رفض إثبات الدفع من الإدارة — يرجى مراجعة التفاصيل أو التواصل معنا',
        url: '/dashboard/student?tab=requests',
        tag: `payment-rejected-${requestId}`,
      });
    } catch {}

    return this.prisma.request.findUnique({
      where: { id: requestId },
    });
  }

  // ------------------------------------------------------------
  // WORKSHOP ENROLLMENTS APPROVAL
  // ------------------------------------------------------------
  async getAllWorkshopEnrollments() {
    return this.prisma.workshopEnrollment.findMany({
      include: {
        workshop: {
          include: {
            tutor: { select: { fullName: true, email: true } },
          },
        },
        user: {
          select: { fullName: true, email: true, phone: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async approveWorkshopEnrollment(enrollmentId: string) {
    const updated = await this.prisma.workshopEnrollment.update({
      where: { id: enrollmentId },
      data: { status: 'APPROVED' },
      include: {
        workshop: { include: { tutor: { select: { fullName: true, email: true } } } },
        user: { select: { fullName: true, email: true } },
      },
    });

    try {
      await this.pushService.sendToUser(updated.userId, {
        title: '🎉 تم تفعيل اشتراكك في الورشة!',
        body: `تمت الموافقة على دفع ورشة "${updated.workshop.title}" ويمكنك مشاهدتها الآن`,
        url: '/workshops',
        tag: `workshop-enroll-ok-${enrollmentId}`,
      });
    } catch {}

    return updated;
  }

  async rejectWorkshopEnrollment(enrollmentId: string) {
    const updated = await this.prisma.workshopEnrollment.update({
      where: { id: enrollmentId },
      data: { status: 'REJECTED' },
      include: {
        workshop: { include: { tutor: { select: { fullName: true, email: true } } } },
        user: { select: { fullName: true, email: true } },
      },
    });

    try {
      await this.pushService.sendToUser(updated.userId, {
        title: '❌ تم رفض اشتراك الورشة',
        body: `لم يتم تأكيد دفع ورشة "${updated.workshop.title}" — تواصل مع الإدارة للمراجعة`,
        url: '/workshops',
        tag: `workshop-enroll-rej-${enrollmentId}`,
      });
    } catch {}

    return updated;
  }
}

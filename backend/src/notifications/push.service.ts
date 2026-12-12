import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { NotificationChannel, NotificationType } from '@prisma/client';
import { PrismaService } from '../config/prisma.service';
import * as webPush from 'web-push';

const VAPID_PUBLIC = process.env.VAPID_PUBLIC_KEY || 'BERcf2QI65PXNLNuY1J0ZhfJl7pXw-YHvKk0U9k9puN1irEH9YXtUJyjqTJk7WFxJmVX1xwoXnoUFpqkEW8HTkM';
const VAPID_PRIVATE = process.env.VAPID_PRIVATE_KEY || '5IA8ooSnWdYnQEtfn2XmsDV5x20guFzclQfIv56fFDg';

webPush.setVapidDetails(
  'mailto:fokzanqa@gmail.com',
  VAPID_PUBLIC,
  VAPID_PRIVATE,
);

export interface PushPayload {
  title: string;
  body: string;
  icon?: string;
  url?: string;
  tag?: string;
  type?: NotificationType;
}

@Injectable()
export class PushService implements OnModuleInit {
  private readonly logger = new Logger(PushService.name);
  private remindedBookings = new Set<string>();
  private lastReminderCheckAt = 0;

  constructor(private prisma: PrismaService) {}

  onModuleInit() {
    // Check for upcoming sessions every 2 minutes
    setInterval(() => {
      this.checkAndSendSessionReminders().catch((err) => {
        this.logger.error('Error in session reminder check:', err?.message);
      });
    }, 2 * 60 * 1000);
  }

  /** Subscribe a user's browser to push notifications */
  async subscribe(userId: string, subscription: { endpoint: string; keys: { p256dh: string; auth: string } }) {
    return this.prisma.pushSubscription.upsert({
      where: { endpoint: subscription.endpoint },
      update: { userId, p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
      create: {
        userId,
        endpoint: subscription.endpoint,
        p256dh: subscription.keys.p256dh,
        auth: subscription.keys.auth,
      },
    });
  }

  /** Unsubscribe */
  async unsubscribe(endpoint: string) {
    await this.prisma.pushSubscription.deleteMany({ where: { endpoint } });
  }

  /** Send push & in-app notification to a specific user (all their devices) */
  async sendToUser(userId: string, payload: PushPayload) {
    // 1. Always persist In-App Notification so the user sees it in the NotificationBell
    try {
      await this.prisma.notification.create({
        data: {
          userId,
          type: payload.type ?? NotificationType.GENERIC,
          channel: NotificationChannel.IN_APP,
          title: payload.title,
          body: payload.body,
          isRead: false,
          metadata: {
            url: payload.url || '/',
            tag: payload.tag || null,
          },
        },
      });
    } catch (err: any) {
      this.logger.warn(`Failed to save in-app notification for user ${userId}: ${err?.message}`);
    }

    // 2. Dispatch Web Push to all subscribed devices
    const subs = await this.prisma.pushSubscription.findMany({ where: { userId } });
    const results = await Promise.allSettled(
      subs.map((sub) => this.sendPush(sub, payload)),
    );
    let pushSentCount = 0;
    const pushErrors: string[] = [];
    // Clean up only permanently expired/gone subscriptions (410 Gone or 404 Not Found)
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      if (r.status === 'fulfilled') {
        pushSentCount++;
      } else {
        const statusCode = (r.reason as any)?.statusCode;
        const msg = (r.reason as any)?.body || (r.reason as any)?.message || String(r.reason);
        pushErrors.push(`${statusCode || 'ERR'}: ${msg}`);
        if (statusCode === 410 || statusCode === 404) {
          await this.prisma.pushSubscription.delete({ where: { id: subs[i].id } }).catch(() => {});
        }
      }
    }

    return { devicesCount: subs.length, pushSentCount, pushErrors };
  }

  async sendTestNotification(userId: string) {
    const result = await this.sendToUser(userId, {
      title: '🔔 اختبار الإشعارات — فك زنقة',
      body: 'ممتاز! الإشعارات تعمل الآن وتصل إلى جهازك وحسابك بنجاح.',
      url: '/',
      tag: `test-${Date.now()}`,
      type: NotificationType.GENERIC,
    });
    return { ok: true, ...result };
  }

  /** Get recent in-app notifications for a user & trigger throttled session reminders */
  async getUserNotifications(userId: string) {
    const now = Date.now();
    if (now - this.lastReminderCheckAt > 3 * 60 * 1000) {
      this.lastReminderCheckAt = now;
      // Run non-blocking so response is instant
      this.checkAndSendSessionReminders().catch(() => {});
    }

    const [items, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      this.prisma.notification.count({
        where: { userId, isRead: false },
      }),
    ]);

    return { items, unreadCount };
  }

  async markAsRead(userId: string, notificationId: string) {
    await this.prisma.notification.updateMany({
      where: { id: notificationId, userId },
      data: { isRead: true },
    });
    return { ok: true };
  }

  async markAllAsRead(userId: string) {
    await this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true },
    });
    return { ok: true };
  }

  /** Send push to all users with a specific role */
  async sendToRole(role: string, payload: PushPayload) {
    const userRoles = await this.prisma.userRole.findMany({
      where: { role: role as any },
      select: { userId: true },
    });
    await Promise.allSettled(
      userRoles.map((u) => this.sendToUser(u.userId, payload)),
    );
  }

  private async sendPush(sub: { endpoint: string; p256dh: string; auth: string }, payload: PushPayload) {
    const pushSub = {
      endpoint: sub.endpoint,
      keys: { p256dh: sub.p256dh, auth: sub.auth },
    };
    try {
      await webPush.sendNotification(pushSub, JSON.stringify(payload));
    } catch (err: any) {
      this.logger.warn(`Push failed for ${sub.endpoint.slice(0, 40)}… — ${err?.statusCode || err?.message}`);
      throw err;
    }
  }

  /** Get VAPID public key for frontend */
  getVapidPublicKey() {
    return VAPID_PUBLIC;
  }

  /** Check and send reminders for sessions starting in the next 30 minutes */
  async checkAndSendSessionReminders() {
    const now = new Date();
    const lookahead = new Date(now.getTime() + 30 * 60 * 1000);

    const upcomingBookings = await this.prisma.booking.findMany({
      where: {
        startsAt: {
          gte: now,
          lte: lookahead,
        },
      },
      include: {
        request: {
          select: {
            id: true,
            description: true,
            studentId: true,
            status: true,
            isGroup: true,
            groupMembers: {
              where: { status: 'ACCEPTED' },
              select: { userId: true },
            },
          },
        },
        tutor: {
          select: {
            id: true,
            userId: true,
          },
        },
      },
    });

    for (const b of upcomingBookings) {
      if (this.remindedBookings.has(b.id)) continue;

      const tag = `reminder-${b.id}`;
      // Check DB in case of serverless cold start
      const alreadySent = await this.prisma.notification.findFirst({
        where: {
          type: NotificationType.SESSION_REMINDER,
          metadata: {
            path: ['tag'],
            equals: tag,
          },
        },
        select: { id: true },
      });

      if (alreadySent) {
        this.remindedBookings.add(b.id);
        continue;
      }

      this.remindedBookings.add(b.id);

      const minsUntil = Math.max(1, Math.round((new Date(b.startsAt).getTime() - now.getTime()) / 60000));
      const title = '⏰ تذكير بميعاد الجلسة';
      const body = `جلستك ستبدأ خلال ${minsUntil} دقيقة! جهّز نفسك للقاعة`;

      // Notify Students (creator + accepted group members)
      const studentIds = new Set<string>();
      if (b.request?.studentId) studentIds.add(b.request.studentId);
      if (b.request?.isGroup && b.request?.groupMembers) {
        for (const m of b.request.groupMembers) {
          studentIds.add(m.userId);
        }
      }

      for (const sId of studentIds) {
        await this.sendToUser(sId, {
          title,
          body,
          url: '/dashboard/student',
          tag,
          type: NotificationType.SESSION_REMINDER,
        }).catch(() => {});
      }

      // Notify Tutor
      if (b.tutor?.userId) {
        await this.sendToUser(b.tutor.userId, {
          title,
          body,
          url: '/dashboard/tutor?tab=bookings',
          tag,
          type: NotificationType.SESSION_REMINDER,
        }).catch(() => {});
      }
    }
  }
}

import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../../config/prisma.service';

interface CachedAuthUser {
  value: { id: string; email: string; roles: string[] } | null;
  expiresAt: number;
}

const AUTH_CACHE_TTL_MS = 5000;

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  private readonly userCache = new Map<string, CachedAuthUser>();

  constructor(private prisma: PrismaService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: process.env.JWT_ACCESS_SECRET || 'fokzanqa-fallback-access-secret-2026',
    });
  }

  // Re-fetches current roles with a tiny 5s per-Lambda micro-cache so
  // concurrent dashboard Promise.all calls don't multiply DB connections
  // while role changes/revocations still take effect almost immediately.
  async validate(payload: { sub: string; email: string }) {
    const now = Date.now();
    const cached = this.userCache.get(payload.sub);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }

    let user: {
      id: string;
      email: string;
      isActive: boolean;
      roles: { role: any }[];
    } | null = null;

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        user = await this.prisma.user.findUnique({
          where: { id: payload.sub },
          select: {
            id: true,
            email: true,
            isActive: true,
            roles: { select: { role: true } },
          },
        });
        break;
      } catch (err) {
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 150));
          continue;
        }
        throw err;
      }
    }

    const result =
      !user || !user.isActive
        ? null
        : {
            id: user.id,
            email: user.email,
            roles: user.roles.map((r) => String(r.role)),
          };

    this.userCache.set(payload.sub, {
      value: result,
      expiresAt: now + AUTH_CACHE_TTL_MS,
    });

    if (this.userCache.size > 500) {
      const firstKey = this.userCache.keys().next().value;
      if (firstKey) this.userCache.delete(firstKey);
    }

    return result;
  }
}

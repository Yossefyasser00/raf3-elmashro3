import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * Ensures the database connection string is safe for Vercel serverless:
 * - Forces connection_limit=1 so each Lambda holds at most 1 connection instead of 5-17.
 * - Forces Supabase pooler to use PgBouncer transaction mode (port 6543 + pgbouncer=true).
 */
function buildServerlessDbUrl(): string | undefined {
  const raw = process.env.DATABASE_URL;
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.hostname.includes('pooler.supabase.com')) {
      if (!url.port || url.port === '5432') {
        url.port = '6543';
      }
      url.searchParams.set('pgbouncer', 'true');
    }
    if (!url.searchParams.has('connection_limit')) {
      url.searchParams.set('connection_limit', '1');
    }
    if (!url.searchParams.has('pool_timeout')) {
      url.searchParams.set('pool_timeout', '20');
    }
    if (!url.searchParams.has('connect_timeout')) {
      url.searchParams.set('connect_timeout', '15');
    }
    return url.toString();
  } catch {
    return raw;
  }
}

// Single shared Prisma client, injected wherever DB access is needed.
// Lazy connection on first query avoids unnecessary DB connections on cold starts.
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    const datasourceUrl = buildServerlessDbUrl();
    super(datasourceUrl ? { datasourceUrl } : undefined);
  }

  async onModuleDestroy() {
    try {
      await this.$disconnect();
    } catch (e) {
      console.error('Prisma disconnect error:', e);
    }
  }
}

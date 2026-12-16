import { PrismaClient } from '@prisma/client';

export class DatabaseUnavailableError extends Error {
  readonly statusCode = 503;

  constructor(
    message = 'Database connection is unavailable. Verify DATABASE_URL for Hostinger MySQL.',
  ) {
    super(message);
    this.name = 'DatabaseUnavailableError';
  }
}

const globalForPrisma = globalThis as unknown as {
  __thinglyPrisma?: PrismaClient;
};

export function isDatabaseConfigured(): boolean {
  const url = process.env.DATABASE_URL?.trim();
  return Boolean(url && url.startsWith('mysql://'));
}

function getHostingerDatabaseUrl(): string {
  const configured = process.env.DATABASE_URL!.trim();
  const databaseUrl = new URL(configured);
  // Hostinger's Node.js database setup returns `localhost`; its MySQL guidance
  // recommends TCP over IPv4 because localhost may resolve to ::1.
  if (databaseUrl.hostname === 'localhost') {
    databaseUrl.hostname = '127.0.0.1';
  }
  // Shared hosting has fewer available connections than the host CPU count suggests.
  if (!databaseUrl.searchParams.has('connection_limit')) databaseUrl.searchParams.set('connection_limit', '4');
  return databaseUrl.toString();
}

export function getPrisma(): PrismaClient {
  if (!isDatabaseConfigured()) {
    throw new DatabaseUnavailableError(
      'Hostinger MySQL is not configured. Set DATABASE_URL (mysql://...) in environment variables.',
    );
  }
  if (!globalForPrisma.__thinglyPrisma) {
    globalForPrisma.__thinglyPrisma = new PrismaClient({
      datasourceUrl: getHostingerDatabaseUrl(),
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  }
  return globalForPrisma.__thinglyPrisma;
}

export async function checkDatabaseHealth(): Promise<{
  ok: boolean;
  configured: boolean;
  latencyMs?: number;
  error?: string;
}> {
  if (!isDatabaseConfigured()) {
    return {
      ok: false,
      configured: false,
      error: 'DATABASE_URL is not configured.',
    };
  }
  const startedAt = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const prisma = getPrisma();
    await Promise.race([
      prisma.$queryRawUnsafe('SELECT 1'),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('MySQL readiness probe timed out after 5 seconds.')), 5000);
      }),
    ]);
    return {
      ok: true,
      configured: true,
      latencyMs: Date.now() - startedAt,
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      latencyMs: Date.now() - startedAt,
      error: err instanceof Error ? err.message : 'MySQL connection check failed.',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function disconnectPrisma(): Promise<void> {
  if (globalForPrisma.__thinglyPrisma) {
    await globalForPrisma.__thinglyPrisma.$disconnect();
    globalForPrisma.__thinglyPrisma = undefined;
  }
}

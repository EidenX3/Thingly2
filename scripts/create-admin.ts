import 'dotenv/config';
import { ALL_ADMIN_PERMISSIONS, hashPassword } from '../server/auth.ts';
import { disconnectPrisma, getPrisma } from '../server/prisma.ts';

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (arg.startsWith(prefix)) {
      return arg.slice(prefix.length).trim();
    }
    if (arg === `--${name}` && process.argv[i + 1]) {
      return process.argv[i + 1].trim();
    }
  }
  return undefined;
}

async function main() {
  const email = (getArg('email') || process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const fullName = (getArg('name') || process.env.ADMIN_NAME || 'Thingly Admin').trim();
  const phone = (getArg('phone') || process.env.ADMIN_PHONE || '').trim() || null;
  const password = getArg('password') || process.env.ADMIN_PASSWORD || '';

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error(
      'Valid admin email is required. Usage: bun scripts/create-admin.ts --email admin@thingly.store --password "YourStrongPassword123!"',
    );
  }

  const prisma = getPrisma();
  const existing = await prisma.user.findUnique({ where: { email } });

  if (!existing && (!password || password.length < 8)) {
    throw new Error(
      `No account exists for ${email}. Provide --password with at least 8 characters to create the admin account.`,
    );
  }

  if (password && password.length < 8) {
    throw new Error('Admin password must be at least 8 characters.');
  }

  const passwordHash = password ? await hashPassword(password) : existing?.passwordHash;
  if (!passwordHash) {
    throw new Error(
      `Existing user ${email} has no password set yet. Pass --password with at least 8 characters.`,
    );
  }

  const user = await prisma.user.upsert({
    where: { email },
    create: {
      email,
      fullName,
      phone,
      passwordHash,
      role: 'ADMIN',
      accountStatus: 'ACTIVE',
    },
    update: {
      fullName,
      phone: phone ?? undefined,
      ...(password ? { passwordHash } : {}),
      role: 'ADMIN',
      accountStatus: 'ACTIVE',
    },
  });

  for (const permission of ALL_ADMIN_PERMISSIONS) {
    await prisma.adminPermission.upsert({
      where: {
        userId_permission: {
          userId: user.id,
          permission,
        },
      },
      create: {
        userId: user.id,
        permission,
      },
      update: {},
    });
  }

  console.log(`Admin access granted in MySQL for ${user.email} (user.id=${user.id}).`);
}

main()
  .catch((err) => {
    console.error('Failed to provision admin user:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });

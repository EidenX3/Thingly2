import 'dotenv/config';
import { ALL_ADMIN_PERMISSIONS, getFirebaseAdminAuth } from '../server/auth.ts';
import { disconnectPrisma, getPrisma } from '../server/prisma.ts';

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (arg.startsWith(prefix)) return arg.slice(prefix.length).trim();
    if (arg === `--${name}` && process.argv[i + 1]) return process.argv[i + 1].trim();
  }
  return undefined;
}

async function main() {
  const firebaseUid = getArg('uid')?.trim();
  const suppliedName = (getArg('name') || process.env.ADMIN_NAME || '').trim();
  if (!firebaseUid) {
    throw new Error('Firebase UID is required. Usage: npm run admin:create -- --uid FIREBASE_UID');
  }

  const firebaseUser = await getFirebaseAdminAuth().getUser(firebaseUid);
  if (!firebaseUser.email || !firebaseUser.emailVerified) {
    throw new Error('The Firebase user must have a verified email before admin access is granted.');
  }
  const email = firebaseUser.email.trim().toLowerCase();
  const fullName = (suppliedName || firebaseUser.displayName || email.split('@')[0]).slice(0, 120);
  const prisma = getPrisma();
  const [byUid, byEmail] = await Promise.all([
    prisma.user.findUnique({ where: { firebaseUid } }),
    prisma.user.findUnique({ where: { email } }),
  ]);
  if (byUid && byEmail && byUid.id !== byEmail.id) {
    throw new Error('Firebase UID and email resolve to different MySQL users; resolve the identity link manually.');
  }

  const user = await prisma.$transaction(async (tx) => {
    const existing = byUid ?? byEmail;
    const account = existing
      ? await tx.user.update({
          where: { id: existing.id },
          data: {
            firebaseUid,
            email,
            fullName,
            phone: firebaseUser.phoneNumber ?? existing.phone,
            photoURL: firebaseUser.photoURL ?? existing.photoURL,
            role: 'ADMIN',
            accountStatus: 'ACTIVE',
          },
        })
      : await tx.user.create({
          data: {
            firebaseUid,
            email,
            fullName,
            phone: firebaseUser.phoneNumber,
            photoURL: firebaseUser.photoURL,
            role: 'ADMIN',
            accountStatus: 'ACTIVE',
          },
        });

    for (const permission of ALL_ADMIN_PERMISSIONS) {
      await tx.adminPermission.upsert({
        where: { userId_permission: { userId: account.id, permission } },
        create: { userId: account.id, permission },
        update: {},
      });
    }
    return account;
  });

  console.log(`Administrator access granted for verified Firebase identity ${email} (MySQL user ${user.id}).`);
}

main()
  .catch((err) => {
    console.error('Failed to provision administrator:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });

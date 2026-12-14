import 'dotenv/config';
import {
  getFirebaseAdminAuth,
  hasFirebaseServiceAccountCredentials,
} from '../server/firebase-admin.ts';
import { disconnectPrisma, getPrisma } from '../server/prisma.ts';

const ADMIN_PERMISSIONS = [
  'manage_products',
  'manage_categories',
  'manage_orders',
  'verify_payments',
  'manage_customers',
  'manage_coupons',
  'manage_reviews',
  'manage_settings',
];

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
  let firebaseUid = (getArg('uid') || process.env.ADMIN_FIREBASE_UID || '').trim();
  const password = getArg('password') || process.env.ADMIN_PASSWORD;

  if (!email) {
    throw new Error(
      'Admin email is required. Usage: npm run admin:create -- --email admin@thingly.store [--uid <firebaseUid>] [--password <min6chars>]',
    );
  }

  if (!firebaseUid) {
    if (!hasFirebaseServiceAccountCredentials()) {
      throw new Error(
        'Provide --uid <firebaseUid> OR configure FIREBASE_SERVICE_ACCOUNT_JSON / FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY so Firebase Admin can resolve or create the user.',
      );
    }
    const auth = getFirebaseAdminAuth();
    try {
      const existing = await auth.getUserByEmail(email);
      firebaseUid = existing.uid;
      console.log(`Found existing Firebase user for ${email} (uid: ${firebaseUid}).`);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/user-not-found') {
        if (!password || password.length < 6) {
          throw new Error(
            `No Firebase user exists for ${email}. Pass --password <min6chars> (or sign up via Firebase Auth first) to create the admin identity.`,
          );
        }
        const created = await auth.createUser({
          email,
          password,
          displayName: fullName,
          emailVerified: true,
        });
        firebaseUid = created.uid;
        console.log(`Created Firebase Auth user for ${email} (uid: ${firebaseUid}).`);
      } else {
        throw err;
      }
    }
  }

  const prisma = getPrisma();
  const user = await prisma.user.upsert({
    where: { email },
    create: {
      firebaseUid,
      email,
      fullName,
      phone,
      role: 'ADMIN',
      accountStatus: 'ACTIVE',
    },
    update: {
      firebaseUid,
      fullName,
      phone: phone ?? undefined,
      role: 'ADMIN',
      accountStatus: 'ACTIVE',
    },
  });

  for (const permission of ADMIN_PERMISSIONS) {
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

  console.log(
    `Admin access granted in MySQL for ${user.email} (user.id=${user.id}, firebaseUid=${user.firebaseUid}).`,
  );
}

main()
  .catch((err) => {
    console.error('Failed to provision admin user:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });

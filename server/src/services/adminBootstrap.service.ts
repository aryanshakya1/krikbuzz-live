import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';

export interface AdminSeedInput {
  name?: string;
  email: string;
  password: string;
}

function validateAdminInput(input: AdminSeedInput): {
  email: string;
  name: string;
  password: string;
} {
  const email = input.email.trim().toLowerCase();
  const name = input.name?.trim() || 'Match Admin';

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Valid ADMIN_EMAIL is required for admin bootstrap');
  }
  if (!input.password || input.password.length < 8) {
    throw new Error('ADMIN_PASSWORD (min 8 chars) is required for admin bootstrap');
  }
  return { email, name, password: input.password };
}

/**
 * Startup-safe, idempotent admin bootstrap:
 * - Never promotes an existing non-admin (e.g. fan) account.
 * - Never overwrites an existing admin's password on restart.
 * - Handles concurrent initialization safely via unique email index fallback.
 */
export async function bootstrapAdminOnStartup(
  input: AdminSeedInput,
): Promise<{ email: string; role: 'admin'; created: boolean }> {
  const { email, name, password } = validateAdminInput(input);

  const existing = await User.findOne({ email }).select('email role').lean();
  if (existing) {
    if (existing.role !== 'admin') {
      throw new Error(
        `Refusing to promote existing non-admin account "${email}" (role=${existing.role})`,
      );
    }
    return { email: existing.email, role: 'admin', created: false };
  }

  const passwordHash = await bcrypt.hash(password, 10);
  try {
    const created = await User.create({
      name,
      email,
      passwordHash,
      role: 'admin',
    });
    return { email: created.email, role: 'admin', created: true };
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: number }).code === 11000
    ) {
      const concurrent = await User.findOne({ email }).select('email role').lean();
      if (concurrent?.role === 'admin') {
        return { email: concurrent.email, role: 'admin', created: false };
      }
      throw new Error(`Refusing to promote existing non-admin account "${email}"`);
    }
    throw error;
  }
}

/**
 * Explicit CLI admin seed (npm run seed:admin):
 * - Creates a new admin or updates an existing admin's credentials.
 * - Refuses to silently promote an existing non-admin (fan) account.
 */
export async function upsertAdminUser(input: AdminSeedInput): Promise<{ email: string; role: 'admin' }> {
  const { email, name, password } = validateAdminInput(input);

  const existing = await User.findOne({ email }).select('email role').lean();
  if (existing && existing.role !== 'admin') {
    throw new Error(
      `Refusing to promote existing non-admin account "${email}" (role=${existing.role})`,
    );
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const admin = await User.findOneAndUpdate(
    { email },
    {
      $set: {
        name,
        email,
        passwordHash,
        role: 'admin',
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  return { email: admin.email, role: 'admin' };
}

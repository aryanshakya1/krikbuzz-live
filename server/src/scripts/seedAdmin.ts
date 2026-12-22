import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { User } from '../models/User.js';

dotenv.config();

async function seedAdmin(): Promise<void> {
  const mongoUri = process.env.MONGODB_URI?.trim();
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME?.trim() || 'Match Admin';

  if (!mongoUri) {
    console.error('MONGODB_URI is required to seed the admin user.');
    process.exit(1);
  }

  if (!email || !password || password.length < 8) {
    console.error('ADMIN_EMAIL and ADMIN_PASSWORD (min 8 chars) must be set in environment.');
    process.exit(1);
  }

  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });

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

  console.log(`Admin user ready: ${admin.email} (role=${admin.role})`);
  await mongoose.disconnect();
}

seedAdmin().catch(async (error) => {
  console.error('Failed to seed admin user:', error);
  await mongoose.disconnect();
  process.exit(1);
});

import bcrypt from 'bcryptjs';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from '../config/env.js';
import { HttpError } from '../middleware/errorHandler.js';
import { User, type IUser, type UserRole } from '../models/User.js';

const BCRYPT_ROUNDS = 10;

export interface SafeUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface AuthResult {
  token: string;
  user: SafeUser;
}

export interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
}

function toSafeUser(user: IUser): SafeUser {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

function signToken(user: IUser): string {
  const payload: JwtPayload = {
    sub: user._id.toString(),
    email: user.email,
    role: user.role,
  };

  const options: SignOptions = {
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  };

  return jwt.sign(payload, env.JWT_SECRET, options);
}

export async function signupUser(input: {
  name: string;
  email: string;
  password: string;
}): Promise<AuthResult> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);

  try {
    // Public signup always assigns 'fan' regardless of any client-supplied fields.
    const user = await User.create({
      name: input.name.trim(),
      email: normalizedEmail,
      passwordHash,
      role: 'fan',
    });

    return {
      token: signToken(user),
      user: toSafeUser(user),
    };
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: number }).code === 11000
    ) {
      throw new HttpError(409, 'An account with this email already exists');
    }
    throw error;
  }
}

export async function loginUser(input: {
  email: string;
  password: string;
}): Promise<AuthResult> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail });

  if (!user) {
    throw new HttpError(401, 'Invalid email or password');
  }

  const matches = await bcrypt.compare(input.password, user.passwordHash);
  if (!matches) {
    throw new HttpError(401, 'Invalid email or password');
  }

  return {
    token: signToken(user),
    user: toSafeUser(user),
  };
}

export async function getUserById(userId: string): Promise<SafeUser> {
  const user = await User.findById(userId);
  if (!user) {
    throw new HttpError(401, 'Authenticated user no longer exists');
  }
  return toSafeUser(user);
}

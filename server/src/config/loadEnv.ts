import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Resolves to server/.env from both server/src/config/loadEnv.ts and server/dist/config/loadEnv.js.
export const SERVER_ENV_PATH = path.resolve(__dirname, '../../.env');

/**
 * Loads server/.env if present without overriding already-set environment variables
 * (such as Render platform variables or CLI overrides). Safe when no .env file exists.
 */
export function loadServerDotenv(envPath = SERVER_ENV_PATH): boolean {
  if (!fs.existsSync(envPath)) {
    return false;
  }
  dotenv.config({ path: envPath, override: false });
  return true;
}

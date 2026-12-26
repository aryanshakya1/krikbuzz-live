import net from 'node:net';

export const MAX_PUSH_ENDPOINT_LENGTH = 512;

const ALLOWED_EXACT_PUSH_HOSTS = new Set(['fcm.googleapis.com']);
const ALLOWED_WNS_HOST_REGEX = /^[a-z0-9-]+\.notify\.windows\.com$/;

export function isAllowedPushHostname(rawHostname: string): boolean {
  const host = rawHostname.trim().toLowerCase().replace(/\.+$/, '');
  if (!host || host.length > 253) return false;
  if (net.isIP(host) !== 0) return false;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return false;
  }
  if (ALLOWED_EXACT_PUSH_HOSTS.has(host)) {
    return true;
  }
  return ALLOWED_WNS_HOST_REGEX.test(host);
}

export function validatePushEndpointUrl(rawEndpoint: string): {
  valid: true;
  normalizedEndpoint: string;
  hostname: string;
} | {
  valid: false;
  reason: string;
} {
  const trimmed = rawEndpoint.trim();
  if (!trimmed || trimmed.length > MAX_PUSH_ENDPOINT_LENGTH) {
    return {
      valid: false,
      reason: `Push endpoint must be between 1 and ${MAX_PUSH_ENDPOINT_LENGTH} characters`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Invalid push endpoint URL' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Push endpoint must use HTTPS' };
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return { valid: false, reason: 'Push endpoint must not include embedded credentials' };
  }
  if (parsed.port !== '') {
    return { valid: false, reason: 'Push endpoint must not specify a custom port' };
  }
  if (!isAllowedPushHostname(parsed.hostname)) {
    return {
      valid: false,
      reason: 'Push endpoint host is not an allowed Chrome/Edge push service',
    };
  }

  return {
    valid: true,
    normalizedEndpoint: parsed.toString(),
    hostname: parsed.hostname.toLowerCase(),
  };
}

export function validatePushKeys(keys: { p256dh: string; auth: string }): boolean {
  const p256dh = keys.p256dh.trim();
  const auth = keys.auth.trim();
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(p256dh) || !/^[A-Za-z0-9_-]+={0,2}$/.test(auth)) {
    return false;
  }
  const p256dhBytes = Buffer.from(p256dh, 'base64url');
  const authBytes = Buffer.from(auth, 'base64url');
  return p256dhBytes.length === 65 && authBytes.length === 16;
}

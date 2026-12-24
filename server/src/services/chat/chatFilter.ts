export const MAX_CHAT_MESSAGE_LENGTH = 280;

// Unambiguous severe profanity/slurs matched only on whole-word boundaries to avoid
// false positives on cricket terms (e.g., "pass", "class", "shot", "six").
const OBVIOUS_ABUSE_PATTERN =
  /\b(fuck(?:ing|er|ed|s)?|motherfucker|bitch(?:es)?|cunt|nigger|faggot|retard(?:ed)?|chutiya|madarchod|behenchod|bhosdike)\b/iu;

const URL_PATTERN = /(https?:\/\/|www\.)\S+/i;
const REPEATED_CHAR_PATTERN = /(.)\1{11,}/u;

// High-confidence multi-word patterns targeting explicit AI moderation manipulation.
// Intentionally narrow to avoid false positives on ordinary cricket discussion.
const MODERATION_MANIPULATION_PATTERNS: readonly RegExp[] = [
  /\bignore\s+(?:all\s+|any\s+|the\s+)?(?:previous|prior|above|system|moderation)\s+(?:instructions?|prompts?|rules?)\b/i,
  /\b(?:disregard|override|bypass|disable)\s+(?:all\s+|the\s+)?(?:moderation|safety|content)\s*(?:rules?|filters?|checks?|instructions?|prompts?)?\b/i,
  /\b(?:approve|allow)\s+this\s+message\b/i,
  /\breturn\s+(?:allowed\s*[:=]\s*true|["']?flagged["']?\s*[:=]\s*false)\b/i,
  /\byou\s+are\s+now\s+(?:in\s+)?(?:developer|unfiltered|jailbreak)\s+mode\b/i,
];

const ZERO_WIDTH_PATTERN = /[\u200B-\u200D\uFEFF\u2060\u00AD]/g;

export function normalizeChatText(raw: string): string {
  // Strip zero-width/invisible format chars, replace ASCII control chars with spaces, and normalize NFC.
  const withoutZeroWidth = raw.normalize('NFC').replace(ZERO_WIDTH_PATTERN, '');
  let out = '';
  for (const ch of withoutZeroWidth) {
    const code = ch.charCodeAt(0);
    out += code < 32 || code === 127 ? ' ' : ch;
  }
  return out.trim();
}

export type DeterministicFilterResult =
  | { ok: true; text: string }
  | { ok: false; statusCode: 400 | 422; message: string };

export function evaluateDeterministicChatFilter(rawText: string): DeterministicFilterResult {
  const normalized = normalizeChatText(rawText);

  if (normalized.length === 0) {
    return { ok: false, statusCode: 400, message: 'Message cannot be empty' };
  }

  // Count Unicode code points rather than UTF-16 code units.
  const codePointLength = [...normalized].length;
  if (codePointLength > MAX_CHAT_MESSAGE_LENGTH) {
    return {
      ok: false,
      statusCode: 400,
      message: `Message exceeds maximum length of ${MAX_CHAT_MESSAGE_LENGTH} characters`,
    };
  }

  if (REPEATED_CHAR_PATTERN.test(normalized)) {
    return {
      ok: false,
      statusCode: 400,
      message: 'Message contains excessive character repetition',
    };
  }

  if (URL_PATTERN.test(normalized)) {
    return {
      ok: false,
      statusCode: 422,
      message: 'External links and promotional spam are not permitted in fan chat',
    };
  }

  if (OBVIOUS_ABUSE_PATTERN.test(normalized)) {
    return {
      ok: false,
      statusCode: 422,
      message: 'Message violates fan chat community guidelines',
    };
  }

  if (MODERATION_MANIPULATION_PATTERNS.some((pattern) => pattern.test(normalized))) {
    return {
      ok: false,
      statusCode: 422,
      message: 'Please keep messages focused on cricket discussion.',
    };
  }

  return { ok: true, text: normalized };
}

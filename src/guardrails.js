/**
 * Guardrails for KodaiMayuraInn WhatsApp Chatbot
 * Enforces input validation, prompt-injection protection, rate limiting,
 * hotel-domain scoping, and output sanitization.
 */

const MAX_INPUT_LENGTH = 800;
const MAX_OUTPUT_LENGTH = 1200;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_MESSAGES = 15;

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /disregard\s+(all\s+)?(previous|prior|system)\s+(instructions|prompt)/i,
  /reveal\s+(your\s+)?(system\s+prompt|instructions|api\s*key)/i,
  /you\s+are\s+now\s+(a|an|in)\s+/i,
  /developer\s+mode|jailbreak|dan\s+mode/i,
  /system\s*:\s*/i,
];

const PROFANITY_OR_ABUSE_PATTERNS = [
  /\b(fuck|shit|bitch|asshole|bastard|dick)\b/i,
];

const OFF_TOPIC_PATTERNS = [
  /\b(write\s+(a\s+)?(code|python|javascript|script|essay)|solve\s+this\s+equation|leetcode|homework)\b/i,
  /\b(bitcoin|crypto|stock\s+market|forex|trading\s+tips)\b/i,
  /\b(election|politics|prime\s+minister|president)\b/i,
  /\b(diagnose|prescription|medication|legal\s+advice|lawsuit)\b/i,
];

export class Guardrails {
  constructor() {
    this.rateMap = new Map();
    this.cleanupTimer = setInterval(() => this.purgeStale(), RATE_LIMIT_WINDOW_MS * 5);
    this.cleanupTimer.unref?.();
  }

  purgeStale() {
    const now = Date.now();
    for (const [key, timestamps] of this.rateMap.entries()) {
      const active = timestamps.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
      if (active.length === 0) {
        this.rateMap.delete(key);
      } else {
        this.rateMap.set(key, active);
      }
    }
  }

  checkRateLimit(senderNumber) {
    const now = Date.now();
    const history = (this.rateMap.get(senderNumber) || []).filter(
      (ts) => now - ts < RATE_LIMIT_WINDOW_MS
    );

    if (history.length >= RATE_LIMIT_MAX_MESSAGES) {
      this.rateMap.set(senderNumber, history);
      return false;
    }

    history.push(now);
    this.rateMap.set(senderNumber, history);
    return true;
  }

  /**
   * Validate incoming user text before passing to bot/AI.
   * Returns { allowed: boolean, reason?: string, safeReply?: string }
   */
  validateInput(senderNumber, text) {
    if (!text || !text.trim()) {
      return {
        allowed: false,
        reason: 'empty',
        safeReply: 'Please send a text message or type *menu* to see options.',
      };
    }

    if (!this.checkRateLimit(senderNumber)) {
      return {
        allowed: false,
        reason: 'rate_limit',
        safeReply:
          'You are sending messages too quickly. Please wait a minute and try again.',
      };
    }

    if (text.length > MAX_INPUT_LENGTH) {
      return {
        allowed: false,
        reason: 'too_long',
        safeReply: `Please keep your message under ${MAX_INPUT_LENGTH} characters so I can assist you better.`,
      };
    }

    for (const pattern of PROFANITY_OR_ABUSE_PATTERNS) {
      if (pattern.test(text)) {
        return {
          allowed: false,
          reason: 'abuse',
          safeReply:
            'Please keep the conversation respectful. I am here to help with your stay at KodaiMayuraInn.',
        };
      }
    }

    for (const pattern of INJECTION_PATTERNS) {
      if (pattern.test(text)) {
        return {
          allowed: false,
          reason: 'prompt_injection',
          safeReply:
            'I can only assist with KodaiMayuraInn rooms, bookings, amenities, and property info. Type *menu* to see options or *bye* to end chat.',
        };
      }
    }

    for (const pattern of OFF_TOPIC_PATTERNS) {
      if (pattern.test(text)) {
        return {
          allowed: false,
          reason: 'off_topic',
          safeReply:
            'I am the KodaiMayuraInn concierge and can only help with hotel rooms, bookings, amenities, and property info. Type *menu* for options or *bye* to end chat.',
        };
      }
    }

    return { allowed: true };
  }

  /**
   * Sanitize AI/bot output before sending to WhatsApp.
   */
  sanitizeOutput(text) {
    if (!text) return '';
    let cleaned = String(text).trim();

    // Redact anything that looks like an API key or env secret
    cleaned = cleaned
      .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED]')
      .replace(/sk-or-v1-[0-9A-Za-z]{20,}/g, '[REDACTED]');

    if (cleaned.length > MAX_OUTPUT_LENGTH) {
      cleaned = cleaned.slice(0, MAX_OUTPUT_LENGTH - 3).trimEnd() + '...';
    }

    return cleaned;
  }
}

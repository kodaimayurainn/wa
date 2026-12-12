import { hotelConfig } from './config/hotel.js';
import { SessionStore } from './sessionStore.js';
import { Guardrails } from './guardrails.js';
import { QueryResponder } from './queryResponder.js';
import { logger } from './logger.js';

/**
 * Safely decode Picky Assist incoming message text.
 * Picky Assist sends `message-in` URL-encoded and `message_in_raw` (or `message-in-raw`) unencoded.
 */
export function extractIncomingText(payload) {
  if (!payload || typeof payload !== 'object') return '';

  const raw =
    payload.message_in_raw ??
    payload['message-in-raw'] ??
    payload.payload ??
    payload['message-in'] ??
    '';

  const text = String(raw).trim();
  if (!text) return '';

  if (raw === payload['message-in']) {
    try {
      return decodeURIComponent(text.replace(/\+/g, ' ')).trim();
    } catch {
      return text;
    }
  }

  return text;
}

export function isHiTrigger(text) {
  return /^hi+\b/i.test(text.trim());
}

export function isByeTrigger(text) {
  return /^(bye+|goodbye)\b/i.test(text.trim());
}

export function buildMainMenu(guestName) {
  const greeting = guestName ? `Hello ${guestName}!` : 'Hello!';
  return [
    `${greeting} Welcome to *${hotelConfig.name}* (${hotelConfig.location}).`,
    '',
    'Reply with a number or ask any question about our hotel:',
    '1️⃣ Rooms & Tariff',
    '2️⃣ Book a Room / Check Availability',
    '3️⃣ Check-in Info & Location',
    '4️⃣ Talk to Front Desk',
    '',
    '_Type *menu* anytime for options, or *bye* to end the chat._',
  ].join('\n');
}

function buildRoomsMessage() {
  const lines = [`*Rooms & Tariff at ${hotelConfig.name}*`, ''];
  for (const room of hotelConfig.rooms) {
    lines.push(`*${room.id}. ${room.name}* — ${room.rate}`);
    lines.push(`   Capacity: ${room.capacity}`);
    lines.push(`   Includes: ${room.amenities}`);
    lines.push('');
  }
  lines.push('Reply *2* to start a booking inquiry, *menu* for the main menu, or *bye* to end chat.');
  return lines.join('\n');
}

function buildLocationMessage() {
  return [
    `*${hotelConfig.name} — Check-in & Location*`,
    `📍 Location: ${hotelConfig.location}`,
    `🗺️ Google Maps: ${hotelConfig.mapsUrl}`,
    `🕛 Check-in: ${hotelConfig.checkInTime}`,
    `🕚 Check-out: ${hotelConfig.checkOutTime}`,
    `📞 Phone: ${hotelConfig.phone} (${hotelConfig.supportHours})`,
    `🌐 Website: ${hotelConfig.website}`,
    '',
    'Reply *2* to book a stay, *menu* to go back, or *bye* to end chat.',
  ].join('\n');
}

function formatChatSummary(askedLog = []) {
  if (!askedLog.length) {
    return '• No prior questions before this inquiry.';
  }

  return askedLog
    .slice(-10)
    .map((entry, idx) => `${idx + 1}. Guest: "${entry.guest}" → Bot: ${entry.bot}`)
    .join('\n');
}

function summarizeLine(text, maxLen = 140) {
  const singleLine = String(text || '').replace(/\s+/g, ' ').trim();
  return singleLine.length > maxLen ? `${singleLine.slice(0, maxLen - 3)}...` : singleLine;
}

export class HotelBot {
  constructor({
    sessionStore = new SessionStore(),
    guardrails = new Guardrails(),
    queryResponder = new QueryResponder(),
  } = {}) {
    this.sessions = sessionStore;
    this.guardrails = guardrails;
    this.queryResponder = queryResponder;
    this.userQueues = new Map();
  }

  /**
   * Process an incoming Picky Assist webhook payload.
   * Different users are handled concurrently; messages from the same user
   * are serialized in arrival order to prevent session race conditions.
   */
  async handleWebhook(payload) {
    const senderNumber = String(payload?.number || '').trim();
    if (!senderNumber) {
      return { replyText: null, staffAlert: null, ignored: true };
    }

    const previous = this.userQueues.get(senderNumber) || Promise.resolve();
    const current = previous
      .catch(() => {})
      .then(() => this.processMessage(senderNumber, payload));

    this.userQueues.set(senderNumber, current);

    try {
      return await current;
    } finally {
      if (this.userQueues.get(senderNumber) === current) {
        this.userQueues.delete(senderNumber);
      }
    }
  }

  /**
   * Internal message processor for a single user turn.
   * Bot ONLY activates on "Hi" and stops interacting after "Bye".
   * Returns { replyText, staffAlert, ignored }
   */
  async processMessage(senderNumber, payload) {
    const guestName = String(payload?.name || '').trim();
    const text = extractIncomingText(payload);
    const lower = text.toLowerCase();

    const session = this.sessions.get(senderNumber);

    // Gate 1: If no active session, ONLY activate when user sends "Hi"
    if (!session?.active) {
      if (isHiTrigger(text)) {
        const guard = this.guardrails.validateInput(senderNumber, text);
        if (!guard.allowed) {
          return { replyText: guard.safeReply, staffAlert: null, ignored: false };
        }
        this.sessions.set(senderNumber, {
          active: true,
          flow: null,
          history: [],
          askedLog: [{ guest: text, bot: 'Sent Main Menu' }],
        });
        return {
          replyText: buildMainMenu(guestName),
          staffAlert: null,
          ignored: false,
        };
      }

      return { replyText: null, staffAlert: null, ignored: true };
    }

    // Gate 2: End conversation on "Bye"
    if (isByeTrigger(text)) {
      this.sessions.clear(senderNumber);
      return {
        replyText: `Thank you for contacting *${hotelConfig.name}*! Have a wonderful day. Type *Hi* anytime if you need help again.`,
        staffAlert: null,
        ignored: false,
      };
    }

    // Gate 3: Enforce input guardrails (rate limit, length, abuse, prompt injection, off-topic)
    const guard = this.guardrails.validateInput(senderNumber, text);
    if (!guard.allowed) {
      logger.warn('Guardrail blocked message', { senderNumber, reason: guard.reason });
      return {
        replyText: guard.safeReply,
        staffAlert: null,
        ignored: false,
      };
    }

    const history = session.history || [];
    const askedLog = session.askedLog || [];

    // Re-trigger menu if user sends "hi" or "menu" mid-session
    if (isHiTrigger(text) || lower === 'menu' || lower === '0') {
      askedLog.push({ guest: text, bot: 'Sent Main Menu' });
      this.sessions.set(senderNumber, {
        active: true,
        flow: null,
        history,
        askedLog: askedLog.slice(-15),
      });
      return {
        replyText: buildMainMenu(guestName),
        staffAlert: null,
        ignored: false,
      };
    }

    if (lower === 'cancel') {
      askedLog.push({ guest: text, bot: 'Cancelled booking inquiry' });
      this.sessions.set(senderNumber, {
        active: true,
        flow: null,
        history,
        askedLog: askedLog.slice(-15),
      });
      return {
        replyText: `Booking inquiry cancelled.\n\n${buildMainMenu(guestName)}`,
        staffAlert: null,
        ignored: false,
      };
    }

    // Single-message booking inquiry submission -> send inquiry + whole chat summary to staff alert number
    if (session.flow === 'booking_details') {
      const chatSummary = formatChatSummary(askedLog);
      askedLog.push({ guest: text, bot: 'Booking inquiry submitted' });

      this.sessions.set(senderNumber, {
        active: true,
        flow: null,
        history,
        askedLog: askedLog.slice(-15),
      });

      return {
        replyText: [
          `✅ *Thank you! Your booking inquiry for ${hotelConfig.name} has been received.*`,
          '',
          `Details: ${text}`,
          '',
          `Our reservations team will check availability and get back to you shortly. For urgent queries, call ${hotelConfig.phone}.`,
          '_Type *menu* for options or *bye* to end the chat._',
        ].join('\n'),
        staffAlert: [
          `🏨 *New Booking Inquiry — ${hotelConfig.name}*`,
          `Guest: ${guestName || 'Guest'}`,
          `WhatsApp: +${senderNumber}`,
          '',
          `*Inquiry Details:*`,
          text,
          '',
          `*Chat Summary (What they asked):*`,
          chatSummary,
        ].join('\n'),
        ignored: false,
      };
    }

    // Main menu selections
    if (lower === '1') {
      askedLog.push({ guest: '1 (Rooms & Tariff)', bot: 'Sent room options & starting tariffs' });
      this.sessions.set(senderNumber, { active: true, flow: null, history, askedLog: askedLog.slice(-15) });
      return { replyText: buildRoomsMessage(), staffAlert: null, ignored: false };
    }

    if (lower === '2') {
      askedLog.push({ guest: '2 (Book a Room)', bot: 'Requested single-message booking details' });
      this.sessions.set(senderNumber, {
        active: true,
        flow: 'booking_details',
        history,
        askedLog: askedLog.slice(-15),
      });
      return {
        replyText: [
          `Great! Please share all your booking details in a *single message*:`,
          `• *Check-in Date*`,
          `• *Check-out Date*`,
          `• *Number of Adults & Children*`,
          `• *Preferred Room Combination* (Single: 2 Adults + 1 Child extra | Double: 4 Adults + 2 Children extra | Triple: 6 Adults + 3 Children extra)`,
          '',
          `_Example: "20 Dec to 22 Dec, 4 Adults and 1 Child, Double Bedroom"_`,
          '_(Type *cancel* to go back, or *bye* to end chat)_',
        ].join('\n'),
        staffAlert: null,
        ignored: false,
      };
    }

    if (lower === '3') {
      askedLog.push({ guest: '3 (Location & Check-in)', bot: 'Sent address, Maps link & check-in/out timings' });
      this.sessions.set(senderNumber, { active: true, flow: null, history, askedLog: askedLog.slice(-15) });
      return { replyText: buildLocationMessage(), staffAlert: null, ignored: false };
    }

    if (lower === '4') {
      const chatSummary = formatChatSummary(askedLog);
      askedLog.push({ guest: '4 (Talk to Front Desk)', bot: 'Escalated to Front Desk' });
      this.sessions.set(senderNumber, { active: true, flow: null, history, askedLog: askedLog.slice(-15) });
      return {
        replyText: [
          `We have notified our Front Desk team at *${hotelConfig.name}*.`,
          `Someone will reach out to you shortly, or you can call us directly at ${hotelConfig.phone} (${hotelConfig.supportHours}).`,
          '_Type *bye* to end the chat._',
        ].join('\n'),
        staffAlert: [
          `🔔 *Front Desk Request — ${hotelConfig.name}*`,
          `Guest: ${guestName || 'Unknown'}`,
          `WhatsApp: +${senderNumber}`,
          `Message: "${text}"`,
          '',
          `*Chat Summary:*`,
          chatSummary,
        ].join('\n'),
        ignored: false,
      };
    }

    // Open-ended query chatbot (OpenRouter if configured, otherwise FAQ responder)
    const rawAnswer = await this.queryResponder.answer(text, history);
    const safeAnswer = this.guardrails.sanitizeOutput(rawAnswer);

    history.push({ role: 'user', text }, { role: 'model', text: safeAnswer });
    askedLog.push({ guest: summarizeLine(text), bot: summarizeLine(safeAnswer) });

    this.sessions.set(senderNumber, {
      active: true,
      flow: null,
      history: history.slice(-10),
      askedLog: askedLog.slice(-15),
    });

    return {
      replyText: safeAnswer,
      staffAlert: null,
      ignored: false,
    };
  }
}

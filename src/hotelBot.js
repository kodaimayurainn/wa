import { hotelConfig } from './config/hotel.js';
import { SessionStore } from './sessionStore.js';
import { Guardrails } from './guardrails.js';
import { QueryResponder } from './queryResponder.js';
import { CrmStore } from './crmStore.js';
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
  return /^(hi|hello)$/i.test(text.trim());
}

export function isByeTrigger(text) {
  return /^(bye+|goodbye)\b/i.test(text.trim());
}

export function isRatesOrAvailabilityQuery(text) {
  if (/\b(parking|wifi|wi-fi|food|breakfast|dining|restaurant|heater)\s+available\b/i.test(text)) {
    return false;
  }
  return /\b(rate|rates|price|prices|pricing|tariff|tariffs|cost|costs|charge|charges|fee|fees|discount|discounts|how\s+much|availability|available|vacant|vacancy)\b/i.test(
    text
  );
}

export function isCallQuery(text) {
  return /\b(call|calling|phone|telephone|ring)\b/i.test(text);
}

export function buildMainMenu(guestName) {
  const greeting = guestName ? `Hello ${guestName}!` : 'Hello!';
  return [
    `${greeting} Welcome to *${hotelConfig.name}* (${hotelConfig.location}).`,
    '',
    'All chats here are for enquiries. Reply with a number or ask any question:',
    '1️⃣ Rooms & Combinations',
    '2️⃣ Submit Stay Enquiry',
    '3️⃣ Check-in Info & Location',
    '4️⃣ Talk / Call Front Desk',
    '',
    '_Type *menu* anytime for options, or *bye* to end the chat._',
  ].join('\n');
}

function buildRoomsMessage() {
  const lines = [`*Rooms & Combinations at ${hotelConfig.name}*`, ''];
  for (const room of hotelConfig.rooms) {
    lines.push(`*${room.id}. ${room.name}*`);
    lines.push(`   Capacity: ${room.capacity}`);
    lines.push(`   Includes: ${room.amenities}`);
    lines.push('');
  }
  lines.push('Reply *2* to submit a stay enquiry, *menu* for the main menu, or *bye* to end chat.');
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
    'Reply *2* to submit a stay enquiry, *menu* to go back, or *bye* to end chat.',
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
    sessionStore = null,
    guardrails = new Guardrails(),
    queryResponder = new QueryResponder(),
    crmStore = new CrmStore(),
    onInactivitySummary = null,
    inactivityTimeoutMs = 30 * 60 * 1000,
    cleanupIntervalMs = 60 * 1000,
  } = {}) {
    this.onInactivitySummary = onInactivitySummary;
    this.crm = crmStore;
    this.sessions =
      sessionStore ||
      new SessionStore(inactivityTimeoutMs, {
        cleanupIntervalMs,
        onExpire: (senderNumber, sessionData) => this.handleSessionExpire(senderNumber, sessionData),
      });
    this.guardrails = guardrails;
    this.queryResponder = queryResponder;
    this.userQueues = new Map();
  }

  handleSessionExpire(senderNumber, sessionData) {
    if (!sessionData?.active || sessionData.summarySent || !this.onInactivitySummary) {
      return;
    }

    const chatSummary = formatChatSummary(sessionData.askedLog || []);
    const summaryAlert = [
      `⏳ *Inactive Enquiry Summary (30+ mins) — ${hotelConfig.name}*`,
      `Guest: ${sessionData.guestName || 'Guest'}`,
      `WhatsApp: +${senderNumber}`,
      '',
      `*Chat Summary (What they asked):*`,
      chatSummary,
    ].join('\n');

    logger.info('Session expired after inactivity, sending summary to admin', {
      senderNumber,
    });

    Promise.resolve(this.onInactivitySummary(summaryAlert)).catch((err) => {
      logger.error('Failed to send inactivity summary', { senderNumber, error: err.message });
    });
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
        const initialLog = [{ guest: text, bot: 'Sent Main Menu' }];
        this.sessions.set(senderNumber, {
          active: true,
          guestName: guestName || 'Guest',
          flow: null,
          summarySent: false,
          history: [],
          askedLog: initialLog,
        });
        this.crm.upsertLead({
          number: senderNumber,
          name: guestName || 'Guest',
          stage: 'New Enquiry',
          lastMessage: text,
          chatSummary: initialLog,
        });
        return {
          replyText: buildMainMenu(guestName),
          staffAlert: null,
          ignored: false,
        };
      }

      return { replyText: null, staffAlert: null, ignored: true };
    }

    const resolvedName = guestName || session.guestName || 'Guest';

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
        guestName: resolvedName,
        flow: null,
        summarySent: false,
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
      askedLog.push({ guest: text, bot: 'Cancelled enquiry form' });
      this.sessions.set(senderNumber, {
        active: true,
        guestName: resolvedName,
        flow: null,
        summarySent: session.summarySent || false,
        history,
        askedLog: askedLog.slice(-15),
      });
      return {
        replyText: `Enquiry cancelled.\n\n${buildMainMenu(guestName)}`,
        staffAlert: null,
        ignored: false,
      };
    }

    // Single-message booking enquiry submission (accepts all kinds of date & room inputs)
    if (session.flow === 'booking_details') {
      const chatSummary = formatChatSummary(askedLog);
      askedLog.push({ guest: text, bot: 'Enquiry submitted' });

      this.sessions.set(senderNumber, {
        active: true,
        guestName: resolvedName,
        flow: null,
        summarySent: true,
        history,
        askedLog: askedLog.slice(-15),
      });
      this.crm.upsertLead({
        number: senderNumber,
        name: resolvedName,
        stage: 'New Enquiry',
        lastMessage: text,
        inquiryDetails: text,
        chatSummary: askedLog.slice(-15),
      });

      return {
        replyText: [
          `✅ *Thank you! Your booking inquiry for ${hotelConfig.name} has been received.*`,
          '',
          `Details: ${text}`,
          '',
          `Our team will check and get back to you shortly. Feel free to call us at ${hotelConfig.phone}.`,
          '_Type *menu* for options or *bye* to end the chat._',
        ].join('\n'),
        staffAlert: [
          `🏨 *New Booking Inquiry — ${hotelConfig.name}*`,
          `Guest: ${resolvedName}`,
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

    // Rates & Availability Rule:
    // Do NOT discuss rates or availability. Say "I'll check and get back to you.",
    // end convo immediately WITHOUT the ending note, send summary to admin,
    // and clear session so the 30-min inactivity rule is NOT triggered.
    if (isRatesOrAvailabilityQuery(text)) {
      const chatSummary = formatChatSummary(askedLog);
      const updatedLog = [...askedLog, { guest: text, bot: "I'll check and get back to you." }];
      this.crm.upsertLead({
        number: senderNumber,
        name: resolvedName,
        stage: 'Checking Rates/Availability',
        lastMessage: text,
        inquiryDetails: text,
        chatSummary: updatedLog.slice(-15),
      });
      this.sessions.clear(senderNumber);

      return {
        replyText: "I'll check and get back to you.",
        staffAlert: [
          `📋 *Rates / Availability Enquiry — ${hotelConfig.name}*`,
          `Guest: ${resolvedName}`,
          `WhatsApp: +${senderNumber}`,
          '',
          `*Latest Request:*`,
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
      askedLog.push({ guest: '1 (Rooms & Combinations)', bot: 'Sent room combinations & amenities' });
      this.sessions.set(senderNumber, {
        active: true,
        guestName: resolvedName,
        flow: null,
        summarySent: false,
        history,
        askedLog: askedLog.slice(-15),
      });
      return { replyText: buildRoomsMessage(), staffAlert: null, ignored: false };
    }

    if (lower === '2') {
      askedLog.push({ guest: '2 (Submit Stay Enquiry)', bot: 'Requested single-message enquiry details' });
      this.sessions.set(senderNumber, {
        active: true,
        guestName: resolvedName,
        flow: 'booking_details',
        summarySent: false,
        history,
        askedLog: askedLog.slice(-15),
      });
      return {
        replyText: [
          `Great! Please share your enquiry details in a *single message* (any format for dates & rooms is welcome):`,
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
      this.sessions.set(senderNumber, {
        active: true,
        guestName: resolvedName,
        flow: null,
        summarySent: false,
        history,
        askedLog: askedLog.slice(-15),
      });
      return { replyText: buildLocationMessage(), staffAlert: null, ignored: false };
    }

    if (lower === '4' || isCallQuery(text)) {
      const chatSummary = formatChatSummary(askedLog);
      askedLog.push({ guest: text, bot: 'Shared phone number & notified Front Desk' });
      this.sessions.set(senderNumber, {
        active: true,
        guestName: resolvedName,
        flow: null,
        summarySent: false,
        history,
        askedLog: askedLog.slice(-15),
      });
      return {
        replyText: [
          `Feel free to call us at ${hotelConfig.phone} (${hotelConfig.supportHours}).`,
          `We have also notified our Front Desk team at *${hotelConfig.name}* to reach out to you.`,
          '_Type *bye* to end the chat._',
        ].join('\n'),
        staffAlert: [
          `🔔 *Front Desk / Call Request — ${hotelConfig.name}*`,
          `Guest: ${resolvedName}`,
          `WhatsApp: +${senderNumber}`,
          `Message: "${text}"`,
          '',
          `*Chat Summary:*`,
          chatSummary,
        ].join('\n'),
        ignored: false,
      };
    }

    // Open-ended enquiry chatbot (OpenRouter if configured, otherwise FAQ responder)
    const rawAnswer = await this.queryResponder.answer(text, history);
    const safeAnswer = this.guardrails.sanitizeOutput(rawAnswer);

    history.push({ role: 'user', text }, { role: 'model', text: safeAnswer });
    askedLog.push({ guest: summarizeLine(text), bot: summarizeLine(safeAnswer) });

    this.sessions.set(senderNumber, {
      active: true,
      guestName: resolvedName,
      flow: null,
      summarySent: false,
      history: history.slice(-10),
      askedLog: askedLog.slice(-15),
    });
    this.crm.upsertLead({
      number: senderNumber,
      name: resolvedName,
      lastMessage: text,
      chatSummary: askedLog.slice(-15),
    });

    return {
      replyText: safeAnswer,
      staffAlert: null,
      ignored: false,
    };
  }
}

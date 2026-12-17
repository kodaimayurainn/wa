import { OpenRouter } from '@openrouter/sdk';
import { hotelConfig } from './config/hotel.js';
import { logger } from './logger.js';

const AI_TIMEOUT_MS = 4000; // Stay under Picky Assist's 5s webhook reply window

function buildSystemPrompt() {
  return [
    `You are the official WhatsApp enquiry concierge chatbot for ${hotelConfig.name} (${hotelConfig.website}) in ${hotelConfig.location}.`,
    'All conversations are for enquiry only. Answer guest questions concisely and politely using ONLY the hotel facts below.',
    '',
    'STRICT GUARDRAILS:',
    '1. ONLY answer questions about KodaiMayuraInn (room combinations, capacities, amenities, check-in/out, policies, location, enquiry).',
    '2. If asked anything off-topic (coding, politics, finance, medical, general trivia, other hotels), politely refuse and redirect to KodaiMayuraInn.',
    '3. ENQUIRY-ONLY RULE: Never confirm a booking or promise availability. Accept all kinds of date and room inputs from guests without rejecting formats.',
    '4. RATES & AVAILABILITY RULE: NEVER discuss, quote, or estimate room rates, prices, tariffs, discounts, or availability.',
    `5. CALLING RULE: If the guest asks about calling or phone contact, tell them: "Feel free to call us at ${hotelConfig.phone} (${hotelConfig.supportHours})."`,
    '6. Keep replies concise (under 600 characters) and WhatsApp-friendly.',
    '',
    'HOTEL FACTS:',
    `- Name: ${hotelConfig.name} (${hotelConfig.website})`,
    `- Address: ${hotelConfig.location} (Maps: ${hotelConfig.mapsUrl})`,
    `- Check-in: ${hotelConfig.checkInTime} | Check-out: ${hotelConfig.checkOutTime}`,
    `- Phone: ${hotelConfig.phone} (${hotelConfig.supportHours})`,
    `- Inventory Model: ${hotelConfig.inventoryNote}`,
    `- Rooms:\n${hotelConfig.rooms.map((r) => `  * ${r.name} (max ${r.maxUnits} units): ${r.capacity} - ${r.amenities}`).join('\n')}`,
    `- Policies:\n${Object.entries(hotelConfig.policies).filter(([k]) => k !== 'pricing').map(([k, v]) => `  * ${k}: ${v}`).join('\n')}`,
  ].join('\n');
}

/**
 * Deterministic FAQ fallback when OPENROUTER_API_KEY is not configured or unavailable.
 */
export function answerWithFaq(text) {
  const q = text.toLowerCase();

  if (q.includes('call') || q.includes('phone') || q.includes('contact') || q.includes('number') || q.includes('speak') || q.includes('talk')) {
    return `Feel free to call us at ${hotelConfig.phone} (${hotelConfig.supportHours}).`;
  }
  if (q.includes('restaurant') || q.includes('dining') || q.includes('breakfast') || q.includes('food') || q.includes('meal')) {
    return `${hotelConfig.policies.dining}\n\nType *menu* for more options or *bye* to end chat.`;
  }
  if (q.includes('park')) {
    return `${hotelConfig.policies.parking}\n\nType *menu* for more options or *bye* to end chat.`;
  }
  if (q.includes('combine') || q.includes('overlap') || q.includes('how many room') || q.includes('total room') || q.includes('double') || q.includes('triple') || q.includes('single')) {
    return `${hotelConfig.inventoryNote}\n\nReply *1* for room details, *2* to submit an enquiry, or *bye* to end chat.`;
  }
  if (q.includes('check-in') || q.includes('checkin') || q.includes('check-out') || q.includes('checkout') || q.includes('early') || q.includes('late')) {
    return `${hotelConfig.policies.earlyCheckIn}`;
  }
  if (q.includes('id') || q.includes('aadhaar') || q.includes('passport') || q.includes('document')) {
    return `${hotelConfig.policies.idProof}`;
  }

  return [
    `I can help with *${hotelConfig.name}* room combinations (Single, Double & Triple suites), check-in/out, parking, and location enquiries.`,
    `Reply *menu* to see all options, *4* to talk to Front Desk (feel free to call ${hotelConfig.phone}), or *bye* to end this chat.`,
  ].join('\n');
}

export class QueryResponder {
  constructor({
    apiKey = process.env.OPENROUTER_API_KEY,
    model = process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.1-8b-instruct',
    provider = process.env.OPENROUTER_PROVIDER || 'deepinfra/fp8',
    openrouterClient = null,
  } = {}) {
    this.apiKey = apiKey;
    this.model = model;
    this.provider = provider;
    this.client = openrouterClient || (apiKey ? new OpenRouter({ apiKey }) : null);
  }

  async answer(text, history = []) {
    if (!this.client) {
      return answerWithFaq(text);
    }

    const messages = [
      { role: 'system', content: buildSystemPrompt() },
      ...history.slice(-6).map((turn) => ({
        role: turn.role === 'model' ? 'assistant' : turn.role,
        content: turn.text,
      })),
      { role: 'user', content: text },
    ];

    try {
      const response = await Promise.race([
        this.client.chat.send({
          chatRequest: {
            model: this.model,
            messages,
            provider: {
              only: [this.provider],
              allowFallbacks: false,
            },
            temperature: 0.3,
            maxCompletionTokens: 300,
          },
        }),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('OpenRouter request timed out')), AI_TIMEOUT_MS).unref?.()
        ),
      ]);

      const content = response?.choices?.[0]?.message?.content;
      return content ? String(content).trim() : answerWithFaq(text);
    } catch (err) {
      logger.warn('OpenRouter fallback to FAQ', { error: err.message });
      return answerWithFaq(text);
    }
  }
}

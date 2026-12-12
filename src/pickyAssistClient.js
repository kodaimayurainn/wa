/**
 * Picky Assist API v2 Client
 * Docs: https://help.pickyassist.com/api-documentation-v2/introduction
 *
 * Authentication is passed in the JSON body via `token` (not headers).
 * Rate limit: 90 requests/minute per project.
 */

const DEFAULT_PUSH_URL = 'https://app.pickyassist.com/api/v2/push';

/**
 * Normalize phone number to Picky Assist format:
 * country code + number, without leading '+' or '0'.
 */
export function normalizePhoneNumber(rawNumber) {
  if (!rawNumber) return '';
  const digitsOnly = String(rawNumber).replace(/\D/g, '');
  return digitsOnly.replace(/^0+/, '');
}

export class PickyAssistClient {
  constructor({
    token = process.env.PICKY_ASSIST_TOKEN,
    application = process.env.PICKY_ASSIST_APPLICATION || '101',
    pushUrl = process.env.PICKY_ASSIST_PUSH_URL || DEFAULT_PUSH_URL,
    fetchImpl = fetch,
  } = {}) {
    this.token = token;
    this.application = String(application);
    this.pushUrl = pushUrl;
    this.fetchImpl = fetchImpl;
  }

  /**
   * Low-level Push API call.
   * @param {object} payload
   */
  async push(payload) {
    if (!this.token || this.token === 'your_picky_assist_api_token_here') {
      throw new Error('PICKY_ASSIST_TOKEN is not configured.');
    }

    const body = {
      token: this.token,
      application: this.application,
      ...payload,
    };

    const response = await this.fetchImpl(this.pushUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }

    if (!response.ok) {
      const err = new Error(`Picky Assist Push API error (${response.status}): ${text}`);
      err.status = response.status;
      err.data = data;
      throw err;
    }

    return data;
  }

  /**
   * Send a single personalized or static WhatsApp text message.
   */
  async sendTextMessage(number, message) {
    const normalized = normalizePhoneNumber(number);
    if (!normalized) {
      throw new Error('Recipient phone number is required.');
    }

    return this.push({
      globalmessage: '',
      data: [
        {
          number: normalized,
          message,
        },
      ],
    });
  }

  /**
   * Send a media message (image, PDF, video) with optional caption.
   */
  async sendMediaMessage(number, mediaUrl, caption = '') {
    const normalized = normalizePhoneNumber(number);
    if (!normalized) {
      throw new Error('Recipient phone number is required.');
    }

    return this.push({
      globalmessage: caption,
      globalmedia: mediaUrl,
      data: [
        {
          number: normalized,
        },
      ],
    });
  }

  /**
   * Send the same static message to multiple numbers in one API call.
   */
  async sendBulkMessage(numbers, globalmessage) {
    const data = numbers
      .map((num) => normalizePhoneNumber(num))
      .filter(Boolean)
      .map((number) => ({ number }));

    if (data.length === 0) {
      throw new Error('At least one valid recipient number is required.');
    }

    return this.push({
      globalmessage,
      data,
    });
  }
}

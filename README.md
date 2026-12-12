# KodaiMayuraInn — WhatsApp Automation (Picky Assist API v2)

Automated WhatsApp concierge, booking inquiry flow, and staff notifications for **KodaiMayuraInn** powered by [Picky Assist API v2](https://help.pickyassist.com/api-documentation-v2/introduction).

## Features
- **Global / Smart Reply Webhook (`POST /webhook/pickyassist`)**:
  - Handles incoming WhatsApp messages in real time.
  - Decodes URL-encoded `message-in` and `message_in_raw` fields.
  - Responds with `200 OK` immediately so Picky Assist does not retry.
  - Interactive hotel menu:
    1. Rooms & Tariff
    2. Step-by-step Room Booking Inquiry (Check-in, Check-out, Guests, Room Type) + instant Front Desk alert
    3. Check-in Info & Google Maps Location
    4. Kodaikanal Sightseeing Guide
    5. Talk to Front Desk (forwards guest message to staff WhatsApp)
- **Event Webhook (`POST /webhook/pickyassist/events`)**:
  - Receives delivery reports, WhatsApp filter reports, and new subscriber alerts.
- **Push API v2 Client (`src/pickyAssistClient.js`)**:
  - Sends text, media, and bulk messages via `https://app.pickyassist.com/api/v2/push` with token authentication in the JSON body.
- **Automated Notifications (`POST /api/send-notification`)**:
  - Trigger `booking_confirmed`, `checkin_reminder`, or `checkout_feedback` messages from your PMS or front desk.

## Setup

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables**:
   Copy `.env.example` to `.env` and fill in your values:
   ```bash
   cp .env.example .env
   ```
   - `PICKY_ASSIST_TOKEN`: Found in Picky Assist under **Settings -> Developers -> API**.
   - `PICKY_ASSIST_APPLICATION`: `101` for WhatsApp Cloud API, `121` for WhatsApp Business API, or `8` for WhatsApp Official.
   - `HOTEL_FRONTDESK_NUMBER`: Staff WhatsApp number with country code (no `+` or leading `0`, e.g., `919876543210`).
   - `WEBHOOK_SECRET` *(optional)*: Shared secret to protect your webhook URL.

3. **Customize hotel details**:
   Edit `src/config/hotel.js` with your exact room rates, amenities, Google Maps link, and contact info.

4. **Run the server**:
   ```bash
   npm start
   ```

5. **Configure Picky Assist Webhooks**:
   Expose your server over HTTPS (e.g., via your cloud host or `ngrok http 3000` for local testing) and set:
   - **Global Webhook** (`Settings -> Developers -> Webhook -> Global Webhook`):
     `https://your-domain.com/webhook/pickyassist` (or `?secret=YOUR_SECRET`)
   - **Event Webhook** (`Settings -> Developers -> Webhook -> Event Webhook`):
     `https://your-domain.com/webhook/pickyassist/events`
   - Ensure `POST` requests are allowed through your firewall.

## Run Tests
```bash
npm test
```

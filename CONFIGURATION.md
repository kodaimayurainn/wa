# KodaiMayuraInn WhatsApp Automation — Current Configurations

This file lists all current settings across the project so you can review and tell me what to change.

---

## 1. Environment Variables (`.env`)

| Variable | Current Default / Purpose | Source |
| :--- | :--- | :--- |
| `PORT` | `3000` — Port the Express server listens on | [server.js](src/server.js) |
| `PICKY_ASSIST_TOKEN` | *(Required)* API token from Picky Assist (`Settings -> Developers -> API`) | [pickyAssistClient.js](src/pickyAssistClient.js) |
| `PICKY_ASSIST_PUSH_URL` | `https://app.pickyassist.com/api/v2/push` | [pickyAssistClient.js](src/pickyAssistClient.js) |
| `PICKY_ASSIST_APPLICATION` | `101` (`101` = WhatsApp Cloud API, `121` = Business API, `8` = Official) | [pickyAssistClient.js](src/pickyAssistClient.js) |
| `HOTEL_FRONTDESK_NUMBER` | Comma-separated admin WhatsApp numbers (`919442325891,916383744523`) for inquiry, rates/availability, and 30-min inactivity summaries | [server.js](src/server.js) |
| `WEBHOOK_SECRET` | *(Optional)* Shared secret checked via `?secret=` query param or `x-webhook-secret` header | [server.js](src/server.js) |
| `OPENROUTER_API_KEY` | *(Optional)* Enables OpenRouter AI query responses; falls back to built-in FAQ if unset | [queryResponder.js](src/queryResponder.js) |
| `OPENROUTER_MODEL` | `meta-llama/llama-3.1-8b-instruct` | [queryResponder.js](src/queryResponder.js) |
| `OPENROUTER_PROVIDER` | `deepinfra/fp8` (`allow_fallbacks: false`) | [queryResponder.js](src/queryResponder.js) |

---

## 2. Guardrails Settings ([src/guardrails.js](src/guardrails.js))

| Setting | Current Value | Behavior |
| :--- | :--- | :--- |
| `MAX_INPUT_LENGTH` | `800` characters | Rejects longer guest messages with a polite length warning |
| `MAX_OUTPUT_LENGTH` | `1200` characters | Truncates bot/AI replies above 1,200 chars |
| `RATE_LIMIT_WINDOW_MS` | `60000` ms (1 minute) | Sliding window for per-user rate limiting |
| `RATE_LIMIT_MAX_MESSAGES` | `15` messages / minute | Blocks spam bursts with a cooldown message |
| **Prompt Injection Guard** | Enabled | Blocks phrases like `ignore previous instructions`, `reveal system prompt`, `jailbreak`, `developer mode`, `system:` |
| **Profanity / Abuse Guard** | Enabled | Blocks abusive language and asks the guest to keep the chat respectful |
| **Off-Topic Scope Guard** | Enabled | Blocks coding/homework, crypto/stocks, politics, and medical/legal advice queries |
| **Output Secret Redaction** | Enabled | Redacts `AIza...` API key patterns from outgoing replies |

---

## 3. Session & Trigger Rules ([src/hotelBot.js](src/hotelBot.js) & [src/sessionStore.js](src/sessionStore.js))

| Setting | Current Value | Behavior |
| :--- | :--- | :--- |
| **Start Trigger** | Exact `Hi` or `Hello` (`/^(hi|hello)$/i`) | Bot **only activates** when the entire message is `Hi`/`hi` or `Hello`/`hello` (nothing else; e.g. `"Hi mam"` is ignored). |
| **End Trigger** | `Bye` / `Goodbye` (`/^(bye+|goodbye)\b/i`) | Sends closing message, clears session, and stops replying until the guest sends `Hi` again. |
| **Session Timeout (TTL)** | `30` minutes (`30 * 60 * 1000` ms) | If guest is inactive for 30+ mins, sends chat summary to admins (`919442325891`, `916383744523`) and closes session (except when already ended by rates/availability or `Bye`) |
| **Menu / Reset Commands** | `menu`, `0`, `hi` | Returns to the main menu during an active session |
| **Cancel Enquiry Flow** | `cancel` | Exits the single-message enquiry form and returns to the main menu |
| **Main Menu Options** | `1`–`4` | `1` Rooms & Combinations (no rates), `2` Submit Stay Enquiry (accepts all date/room formats), `3` Check-in & Location, `4` Talk / Call Front Desk |
| **Calling Rule** | `call`, `calling`, `phone`, `4` | Replies `"Feel free to call us at +91 93857 93701 (8:00 AM – 9:00 PM IST)."` and notifies admins |
| **Rates & Availability Rule** | Any rates/price/availability query | Does NOT discuss rates or availability; replies `"I'll check and get back to you."` (no ending note), ends session immediately (skips 30-min timer), and sends summary to admins |

---

## 4. AI & FAQ Query Settings ([src/queryResponder.js](src/queryResponder.js))

| Setting | Current Value | Behavior |
| :--- | :--- | :--- |
| **AI Mode** | OpenRouter (`@openrouter/sdk`) when `OPENROUTER_API_KEY` is set; FAQ fallback otherwise | Answers open-ended hotel queries |
| **Model & Provider** | `meta-llama/llama-3.1-8b-instruct` via `deepinfra/fp8` (`allow_fallbacks: false`) | Fast, consistent inference |
| **Temperature** | `0.3` | Low creativity to stick strictly to hotel facts |
| **Max Output Tokens** | `300` | Keeps replies concise for WhatsApp |
| **Conversation Context** | Last `6` turns sent to OpenRouter (up to `10` stored in session) | Maintains short-term context within a `Hi`–`Bye` session |
| **AI System Rules** | Enquiry-only scope | Only answers KodaiMayuraInn enquiries; never discusses rates/availability; never confirms bookings; says "Feel free to call..." when asked about calling |

---

## 5. Hotel Details, Rooms & Policies ([src/config/hotel.js](src/config/hotel.js))

### Property Info
- **Name:** `KodaiMayuraInn` ([kodaimayurainn.com](https://kodaimayurainn.com))
- **Address:** `Malli Rd, Naidupuram, Kodaikanal, Tamil Nadu 624101`
- **Google Maps URL:** `https://maps.google.com/?q=10.2446242,77.49171`
- **Check-in Time:** `12:00 PM (Noon)`
- **Check-out Time:** `10:00 AM`
- **Phone:** `+91 93857 93701` (`8:00 AM – 9:00 PM IST`)
- **Email:** `reservations@kodaimayurainn.com`

### Inventory & Overlapping Room Combinations
- **Total Physical Rooms:** `5` single rooms in total.
- **Overlapping Combinations:** `5` Single Bedroom Suites, `2` Double Bedroom Suites (`2 Bedroom with Hall Suite`), `1` Triple Bedroom Residence (`3 Bedroom with Hall Residence`). All 3 share the same 5 rooms and will be integrated with a channel manager later.

| ID | Room Name | Max Units | Starting Rate | Capacity | Amenities |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `1` | Single Bedroom Suite | `5` | `Starting at ₹3,000 / night` | `2 Adults + 1 Child extra` | King-size bed, luxury en-suite, private panoramic mountain-view veranda/balcony, timber furnishings |
| `2` | 2 Bedroom with Hall Suite (Double) | `2` | `Starting at ₹6,000 / night` | `4 Adults + 2 Children extra` | 2 bedrooms, sunlit central living hall, private panoramic mountain-view veranda |
| `3` | 3 Bedroom with Hall Residence (Triple) | `1` | `Starting at ₹9,000 / night` | `6 Adults + 3 Children extra` | 3 independent en-suite bedrooms, large sunlit living hall, private panoramic mountain-view veranda |

### Policies (Used by FAQ & AI)
- **Dining:** No on-site commercial restaurant, dining room, or banquet hall (quiet/peaceful stay).
- **Parking:** On-site car parking is available for guests.
- **Pricing:** Listed tariffs are base starting prices and vary by season, weekends, and holidays.
- **Inventory:** All 3 room combinations (5 Single, 2 Double, 1 Triple) overlap across the 5 physical rooms.
- **Early Check-in / Late Check-out:** Standard check-in 12:00 PM (Noon), check-out 10:00 AM; early/late subject to availability.
- **ID Proof:** Valid government photo ID is mandatory at check-in.

---

## 6. Webhook & API Endpoints ([src/server.js](src/server.js))

| Method & Path | Purpose |
| :--- | :--- |
| `GET /health` | Health check (`{"status": "ok", "hotel": "KodaiMayuraInn"}`) |
| `POST /webhook/pickyassist` (and `POST /`) | Picky Assist Global / Smart Reply Webhook; returns `{"message-out": "...", "delay": 0}` |
| `POST /webhook/pickyassist/events` | Picky Assist Event Webhook (delivery reports, subscriber alerts) |
| `POST /api/send-notification` | Sends `booking_confirmed`, `checkin_reminder`, `checkout_feedback`, or `custom` messages via Push API |

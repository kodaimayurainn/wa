# Deployment & Post-Deployment Picky Assist Configuration Guide

This guide explains how to deploy the **KodaiMayuraInn** WhatsApp automation server and configure **Picky Assist** after deployment.

---

## 1. Pre-Deployment Checklist

Ensure you have the following values ready for your hosting environment's **Environment Variables** (do **not** commit `.env` to Git):

| Variable | Value / Notes |
| :--- | :--- |
| `PORT` | `3000` (or leave unset if your host injects `PORT` automatically, e.g., Render/Railway) |
| `PICKY_ASSIST_TOKEN` | Your API token from Picky Assist (`Settings -> Developers -> API`) |
| `PICKY_ASSIST_PUSH_URL` | `https://app.pickyassist.com/api/v2/push` |
| `PICKY_ASSIST_APPLICATION` | `121` (WhatsApp Official Managed / Business API) or `101` (Cloud API) |
| `HOTEL_FRONTDESK_NUMBER` | `919442325891,916383744523` (comma-separated admin numbers for enquiries, rates/availability handoffs & 30-min inactivity summaries) |
| `WEBHOOK_SECRET` | *(Recommended)* A strong random string (e.g., `kmi_wh_9x8y7z`) to protect your webhook URL |
| `OPENROUTER_API_KEY` | Your OpenRouter API key (`sk-or-v1-...`) |
| `OPENROUTER_MODEL` | `meta-llama/llama-3.1-8b-instruct` |
| `OPENROUTER_PROVIDER` | `deepinfra/fp8` |

---

## 2. Option A: Deploy to Render (Recommended over Cloudflare Workers)

> **Why Render instead of Cloudflare Workers?**
> This project runs a stateful Express server with `@openrouter/sdk`, in-memory `Hi`–`Bye` sessions, and a `10-minute` keep-awake pinger (`src/keepAwake.js`). **Render** runs Node.js 22 natively and automatically provides `RENDER_EXTERNAL_URL`, which our keep-awake bot uses to ping `/health` every 10 minutes. (Cloudflare Workers uses stateless V8 isolates and would require rewriting Express + in-memory sessions to Durable Objects/KV.)

1. Push this repository to a **private** GitHub repository (`.gitignore` already excludes `.env` and `node_modules/`).
2. Create a new **Web Service** on [Render](https://render.com) (or [Railway](https://railway.app)):
   - **Runtime:** Node 22 (or Docker using the included `Dockerfile`)
   - **Build Command:** `npm ci --omit=dev`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/health`
3. Add all environment variables from Section 1 in the dashboard.
   - *Keep-Awake Bot:* Render automatically sets `RENDER_EXTERNAL_URL`, so the keep-awake bot will automatically ping `https://your-app.onrender.com/health` every 10 minutes and log it in the Render console. You can also explicitly set `KEEP_AWAKE_URL=https://your-app.onrender.com/health`.
4. Deploy and copy your live HTTPS URL (e.g., `https://kodaimayurainn-whatsapp.onrender.com`).
5. Verify it is live by visiting:
   - Health check: `https://your-domain.com/health`
     ```json
     {"status":"ok","hotel":"KodaiMayuraInn","uptimeSeconds":12}
     ```
   - Studio CRM & Raw Console Logs Dashboard: `https://your-domain.com/dashboard` (or `https://your-domain.com/`)

---

## 3. Option B: Deploy to a Linux VPS (Ubuntu + PM2 + Nginx + SSL)

1. **Install Node.js 22 & PM2:**
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt-get install -y nodejs
   sudo npm install -g pm2
   ```
2. **Clone & install dependencies:**
   ```bash
   git clone <your-private-repo-url> /var/www/kodaimayurainn-whatsapp
   cd /var/www/kodaimayurainn-whatsapp
   npm ci --omit=dev
   ```
3. **Create `.env`** with your production variables from Section 1.
4. **Start with PM2:**
   ```bash
   pm2 start src/server.js --name kodaimayurainn-bot
   pm2 save
   pm2 startup
   ```
5. **Configure Nginx reverse proxy + HTTPS (Certbot):**
   ```nginx
   server {
       server_name bot.kodaimayurainn.com;
       location / {
           proxy_pass http://127.0.0.1:3000;
           proxy_http_version 1.1;
           proxy_set_header Host $host;
           proxy_set_header X-Real-IP $remote_addr;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto $scheme;
       }
   }
   ```
   Then run `sudo certbot --nginx -d bot.kodaimayurainn.com`.

---

## 4. Post-Deployment Picky Assist Configuration

Once your HTTPS server is live:

### Step 1: Configure Global Webhook
1. Log into [Picky Assist](https://app.pickyassist.com).
2. Go to **Settings -> Developers -> Webhook -> Global Webhook**.
3. Enter your webhook URL:
   - Without secret: `https://your-domain.com/webhook/pickyassist`
   - With `WEBHOOK_SECRET` set: `https://your-domain.com/webhook/pickyassist?secret=YOUR_WEBHOOK_SECRET`
4. Click **Save**.
5. Click **Test** — Picky Assist will send a dummy `POST` request and verify that your server returns `200 OK` with `{"message-out":"...","delay":0}`.
6. **Important:**
   - Ensure **Smart Replies Webhook** is **disabled** if you are using the Global Webhook (Picky Assist skips Global Webhook when Smart Replies Webhook is enabled).
   - Ensure your server firewall allows incoming `POST` requests from Picky Assist.
   - Leave *"Enable auto retry if the webhook fails to trigger"* checked if you want Picky Assist's retry protection on temporary outages.

### Step 2: Configure Event Webhook (Optional)
1. On the same page (**Settings -> Developers -> Webhook -> Event Webhook**), set:
   `https://your-domain.com/webhook/pickyassist/events?secret=YOUR_WEBHOOK_SECRET`
2. Click **Save** to receive delivery reports and subscriber events in your server logs.

### Step 3: Verify End-to-End on WhatsApp & Dashboard
1. Send a message without an exact `Hi` or `Hello` (e.g. `"Hi mam"`) from a test WhatsApp number → **Bot should NOT reply**.
2. Send exact `Hi` or `Hello` → **Bot replies with the KodaiMayuraInn Main Menu** and creates a lead in `/dashboard`.
3. Ask a question (e.g., *"Is parking available?"*) → **Bot answers using OpenRouter / FAQ**.
4. Ask about rates or availability → **Bot replies `"I'll check and get back to you."` (no ending note)**, closes the session immediately (skipping the 30-min timer), and alerts `919442325891` & `916383744523`.
5. Reply `2` and submit dates/guests/rooms in any format → Guest receives `✅ Thank you! Your booking inquiry for KodaiMayuraInn has been received.` AND both admin numbers receive the inquiry + chat summary.
6. If a guest stops replying for 30+ minutes (without triggering `Bye` or rates/availability), the session expires and sends the chat summary to both admin numbers.
7. Send `Bye` → **Bot closes the session** and stops replying until exact `Hi` or `Hello` is sent again.
8. Open `https://your-domain.com/dashboard` to manage CRM leads/stages/notes, view live raw console logs, and send WhatsApp templates.

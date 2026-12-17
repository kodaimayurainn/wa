import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { PickyAssistClient } from './pickyAssistClient.js';
import { HotelBot, extractIncomingText } from './hotelBot.js';
import { CrmStore, LEAD_STAGES } from './crmStore.js';
import { hotelConfig } from './config/hotel.js';
import { logger, getLogs, subscribeLogs } from './logger.js';
import { startKeepAwake, resolveKeepAwakeUrl } from './keepAwake.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CRM_PATH = path.resolve(__dirname, '../data/crm.json');

export function parseAdminNumbers(raw) {
  return String(raw || '')
    .split(',')
    .map((num) => num.trim())
    .filter(Boolean);
}

export function createApp({
  client = new PickyAssistClient(),
  bot = null,
  crmStore = null,
  frontDeskNumber = process.env.HOTEL_FRONTDESK_NUMBER,
  webhookSecret = process.env.WEBHOOK_SECRET,
} = {}) {
  const adminNumbers = parseAdminNumbers(frontDeskNumber);
  const activeCrm = crmStore || bot?.crm || new CrmStore({ persistPath: DEFAULT_CRM_PATH });

  function notifyAdmins(message) {
    if (!message || adminNumbers.length === 0) return Promise.resolve();
    return Promise.allSettled(
      adminNumbers.map((adminNum) =>
        client
          .sendTextMessage(adminNum, message)
          .then(() => {
            logger.info('Admin alert sent', { to: adminNum });
          })
          .catch((err) => {
            logger.error('Admin alert failed', { to: adminNum, error: err.message });
          })
      )
    );
  }

  const activeBot =
    bot || new HotelBot({ crmStore: activeCrm, onInactivitySummary: notifyAdmins });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Optional shared-secret verification for webhook endpoints
  function verifyWebhookSecret(req, res, next) {
    if (!webhookSecret) return next();
    const provided = req.query.secret || req.headers['x-webhook-secret'];
    if (provided !== webhookSecret) {
      logger.warn('Unauthorized webhook attempt', { ip: req.ip, path: req.path });
      return res.status(401).json({ error: 'Unauthorized webhook request' });
    }
    return next();
  }

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      hotel: hotelConfig.name,
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  // Dashboard UI routes
  const dashboardPath = path.join(__dirname, 'public', 'dashboard.html');
  app.get('/', (_req, res) => res.redirect('/dashboard'));
  app.get('/dashboard', (_req, res) => res.sendFile(dashboardPath));

  // Dashboard Data APIs (Leads, CRM, Sessions, Raw Logs)
  app.get('/api/dashboard/overview', (_req, res) => {
    res.json({
      hotel: {
        name: hotelConfig.name,
        phone: hotelConfig.phone,
        location: hotelConfig.location,
        adminNumbers,
      },
      uptimeSeconds: Math.floor(process.uptime()),
      activeSessions: activeBot.sessions.sessions.size,
      stages: LEAD_STAGES,
      stats: activeCrm.getStats(),
      leads: activeCrm.listLeads(),
    });
  });

  app.patch('/api/dashboard/leads/:number', (req, res) => {
    const { number } = req.params;
    const { stage, notes, name } = req.body || {};
    const updated = activeCrm.updateLead(number, { stage, notes, name });
    if (!updated) {
      return res.status(404).json({ error: 'Lead not found' });
    }
    logger.info('CRM lead updated', { number, stage: updated.stage });
    return res.json({ lead: updated, stats: activeCrm.getStats() });
  });

  app.get('/api/dashboard/logs', (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 200, 500);
    res.json({ logs: getLogs(limit) });
  });

  app.get('/api/dashboard/logs/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const unsubscribe = subscribeLogs((entry) => {
      res.write(`data: ${JSON.stringify(entry)}\n\n`);
    });

    req.on('close', () => {
      unsubscribe();
      res.end();
    });
  });

  /**
   * Global Webhook / Smart Reply Webhook handler
   * Configure in Picky Assist: Settings -> Developers -> Webhook -> Global Webhook
   * Must use POST and return {"message-out": "...", "delay": 0} within 5s.
   */
  async function handleIncomingWebhook(req, res) {
    const payload = req.body;
    const senderNumber = String(payload?.number || '').trim();
    const incomingText = extractIncomingText(payload);

    logger.info('Incoming webhook', {
      senderNumber: senderNumber || 'unknown',
      guestName: payload?.name || '',
      textPreview: incomingText.slice(0, 80),
    });

    try {
      const { replyText, staffAlert, ignored } = await activeBot.handleWebhook(payload);

      // When ignored (e.g., not started with Hi or already ended with Bye),
      // return empty message-out so Picky Assist does not send a reply.
      const messageOut = ignored ? '' : (replyText || '');

      logger.info('Webhook processed', {
        senderNumber: senderNumber || 'unknown',
        ignored,
        replied: Boolean(messageOut),
        hasStaffAlert: Boolean(staffAlert),
      });

      res.status(200).json({
        'message-out': messageOut,
        delay: 0,
      });

      // Notify admins asynchronously via Push API without delaying the webhook response
      if (staffAlert && adminNumbers.length > 0) {
        notifyAdmins(staffAlert);
      }
    } catch (err) {
      logger.error('Webhook processing error', { senderNumber, error: err.message });
      res.status(200).json({ 'message-out': '', delay: 0 });
    }
  }

  app.post('/webhook/pickyassist', verifyWebhookSecret, handleIncomingWebhook);
  app.post('/', verifyWebhookSecret, handleIncomingWebhook);

  /**
   * Event Webhook endpoint (delivery reports, new subscriber alerts, etc.)
   * Configure in Picky Assist: Settings -> Developers -> Webhook -> Event Webhook
   */
  app.post('/webhook/pickyassist/events', verifyWebhookSecret, (req, res) => {
    logger.info('Picky Assist event received', { event: req.body });
    res.status(200).json({ status: 'received' });
  });

  /**
   * Internal endpoint for PMS / front desk scripts to send automated messages:
   * type: 'booking_confirmed' | 'checkin_reminder' | 'checkout_feedback' | 'custom'
   */
  app.post('/api/send-notification', async (req, res) => {
    const { number, type, guestName = 'Guest', checkInDate, bookingRef, message } = req.body || {};
    if (!number) {
      return res.status(400).json({ error: 'number is required' });
    }

    let text = message;
    if (type === 'booking_confirmed') {
      text = [
        `✅ *Booking Confirmed — ${hotelConfig.name}*`,
        `Dear ${guestName}, your stay is confirmed!`,
        bookingRef ? `Booking Ref: *${bookingRef}*` : null,
        checkInDate ? `Check-in: *${checkInDate}* (${hotelConfig.checkInTime})` : null,
        `Location: ${hotelConfig.mapsUrl}`,
        `We look forward to hosting you in Kodaikanal!`,
      ]
        .filter(Boolean)
        .join('\n');
    } else if (type === 'checkin_reminder') {
      text = [
        `🌄 *See you soon at ${hotelConfig.name}!*`,
        `Hi ${guestName}, this is a gentle reminder for your check-in ${checkInDate || 'tomorrow'} from ${hotelConfig.checkInTime}.`,
        `Google Maps: ${hotelConfig.mapsUrl}`,
        `Need pickup or early check-in? Call us at ${hotelConfig.phone}.`,
      ].join('\n');
    } else if (type === 'checkout_feedback') {
      text = [
        `🙏 *Thank you for staying at ${hotelConfig.name}!*`,
        `Dear ${guestName}, we hope you had a wonderful time in Kodaikanal.`,
        `Reply with a rating from *1 to 5* or share any feedback — we'd love to hear from you!`,
      ].join('\n');
    }

    if (!text) {
      return res.status(400).json({ error: 'Provide either a valid type or a custom message' });
    }

    try {
      const result = await client.sendTextMessage(number, text);
      logger.info('Notification sent', { to: number, type: type || 'custom' });
      return res.status(200).json({ status: 'sent', result });
    } catch (err) {
      logger.error('Notification send failed', { to: number, error: err.message });
      return res.status(502).json({ error: err.message });
    }
  });

  return app;
}

const isMain = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isMain) {
  const port = process.env.PORT || 3000;
  const app = createApp();
  let keepAwake = null;

  const server = app.listen(port, () => {
    logger.info(`${hotelConfig.name} Picky Assist webhook server listening`, { port });
    keepAwake = startKeepAwake({ url: resolveKeepAwakeUrl(port) });
  });

  const shutdown = (signal) => {
    logger.info('Shutting down gracefully', { signal });
    keepAwake?.stop();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

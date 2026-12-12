import { logger } from './logger.js';

const TEN_MINUTES_MS = 10 * 60 * 1000;

export function resolveKeepAwakeUrl(port) {
  if (process.env.KEEP_AWAKE_URL) {
    return process.env.KEEP_AWAKE_URL;
  }
  if (process.env.RENDER_EXTERNAL_URL) {
    return `${process.env.RENDER_EXTERNAL_URL.replace(/\/+$/, '')}/health`;
  }
  if (process.env.KEEP_AWAKE_ENABLED === 'true') {
    return `http://127.0.0.1:${port}/health`;
  }
  return '';
}

export function startKeepAwake({
  url,
  intervalMs = TEN_MINUTES_MS,
  fetchImpl = fetch,
} = {}) {
  if (!url) {
    logger.info('Keep-awake bot disabled (set KEEP_AWAKE_URL or RENDER_EXTERNAL_URL to enable)');
    return null;
  }

  const ping = async () => {
    const started = Date.now();
    try {
      const res = await fetchImpl(url, { method: 'GET' });
      const durationMs = Date.now() - started;
      if (res.ok) {
        logger.info('Keep-awake ping OK', { url, status: res.status, durationMs });
      } else {
        logger.warn('Keep-awake ping non-200', { url, status: res.status, durationMs });
      }
    } catch (err) {
      logger.error('Keep-awake ping failed', { url, error: err.message });
    }
  };

  logger.info('Keep-awake bot started', { url, intervalMinutes: intervalMs / 60000 });
  const timer = setInterval(ping, intervalMs);
  timer.unref?.();

  return {
    ping,
    stop: () => {
      clearInterval(timer);
      logger.info('Keep-awake bot stopped');
    },
  };
}

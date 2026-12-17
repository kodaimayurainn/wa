const MAX_LOG_BUFFER = 500;
const logBuffer = [];
const logListeners = new Set();

function formatMeta(meta) {
  if (!meta || (typeof meta === 'object' && Object.keys(meta).length === 0)) {
    return '';
  }
  try {
    return ` ${JSON.stringify(meta)}`;
  } catch {
    return '';
  }
}

function writeLog(level, message, meta) {
  const timestamp = new Date().toISOString();
  const line = `[${timestamp}] [${level}] ${message}${formatMeta(meta)}`;

  const entry = { timestamp, level, message, meta: meta || null, raw: line };
  logBuffer.push(entry);
  if (logBuffer.length > MAX_LOG_BUFFER) {
    logBuffer.shift();
  }

  for (const listener of logListeners) {
    try {
      listener(entry);
    } catch {
      // Ignore broken SSE listeners
    }
  }

  if (level === 'ERROR') {
    console.error(line);
  } else if (level === 'WARN') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export function getLogs(limit = 200) {
  return logBuffer.slice(-limit);
}

export function subscribeLogs(listener) {
  logListeners.add(listener);
  return () => logListeners.delete(listener);
}

export const logger = {
  info: (message, meta) => writeLog('INFO', message, meta),
  warn: (message, meta) => writeLog('WARN', message, meta),
  error: (message, meta) => writeLog('ERROR', message, meta),
};

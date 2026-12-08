import winston from 'winston';

/**
 * Structured application logger configured with Winston.
 * Logs INFO, WARN, and ERROR levels without using console.log.
 */
export const logger = winston.createLogger({
  level: process.env.LOG_LEVEL ?? 'info',
  silent: process.env.NODE_ENV === 'test' && process.env.ENABLE_TEST_LOGS !== 'true',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.printf(({ timestamp, level, message, ...meta }) => {
      const metaText = Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : '';
      return `${String(timestamp)} [${level.toUpperCase()}] ${String(message)}${metaText}`;
    })
  ),
  transports: [new winston.transports.Console()],
});

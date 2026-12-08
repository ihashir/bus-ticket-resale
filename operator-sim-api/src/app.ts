import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import { PrismaClient } from '@prisma/client';
import { createOperatorRouter } from './routes/operatorRoutes';
import { OperatorBaseException } from './exceptions/OperatorExceptions';
import { logger } from './utils/logger';

/**
 * Creates the configured Express application for the Operator Simulator API.
 */
export function createOperatorApp(prisma: PrismaClient): express.Express {
  const app = express();

  const configuredOrigins = process.env.CORS_ORIGINS
    ? process.env.CORS_ORIGINS.split(',').map((item) => item.trim())
    : [];

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        try {
          const parsed = new URL(origin);
          const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
          callback(null, isLocal || configuredOrigins.includes(origin));
        } catch {
          callback(null, false);
        }
      },
    })
  );
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({ service: 'operator-sim-api', status: 'ok' });
  });

  app.use('/api', createOperatorRouter(prisma));

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof OperatorBaseException) {
      logger.warn('Handled operator domain exception', {
        errorCode: err.errorCode,
        statusCode: err.statusCode,
        message: err.message,
      });
      res.status(err.statusCode).json({
        error: err.errorCode,
        message: err.message,
      });
      return;
    }

    const message = err instanceof Error ? err.message : 'Unexpected server error';
    logger.error('Unhandled operator simulator error', { message });
    res.status(500).json({
      error: 'InternalServerError',
      message: 'Internal operator simulator error',
    });
  });

  return app;
}

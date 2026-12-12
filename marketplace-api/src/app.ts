import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import { PrismaClient } from '@prisma/client';
import { ListingController } from './controllers/ListingController';
import { NotificationService } from './controllers/NotificationService';
import { PurchaseController } from './controllers/PurchaseController';
import { MarketplaceBaseException } from './exceptions/MarketplaceExceptions';
import { createDemoRouter } from './routes/demoRoutes';
import { createListingRouter } from './routes/listingRoutes';
import { createNotificationRouter } from './routes/notificationRoutes';
import { createPurchaseRouter } from './routes/purchaseRoutes';
import { logger } from './utils/logger';

/**
 * Optional controller dependencies injected into createMarketplaceApp (useful for tests).
 */
export interface MarketplaceAppDeps {
  notificationService?: NotificationService;
  listingController?: ListingController;
  purchaseController?: PurchaseController;
}

/**
 * Express error-handling middleware mapping domain exceptions to JSON HTTP responses.
 */
export function marketplaceErrorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof MarketplaceBaseException) {
    logger.warn('Handled marketplace domain exception', {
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
  logger.error('Unhandled marketplace error', { message });
  res.status(500).json({
    error: 'InternalServerError',
    message: 'Internal marketplace server error',
  });
}

/**
 * Creates the configured Express application for the Marketplace API.
 */
export function createMarketplaceApp(
  prisma: PrismaClient,
  deps: MarketplaceAppDeps = {}
): express.Express {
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
    res.json({ service: 'marketplace-api', status: 'ok' });
  });

  const notificationService = deps.notificationService ?? new NotificationService(prisma);
  const listingController =
    deps.listingController ?? new ListingController(prisma, notificationService);
  const purchaseController =
    deps.purchaseController ?? new PurchaseController(prisma, notificationService);

  app.use('/api', createDemoRouter(prisma));
  app.use('/api', createNotificationRouter(prisma, notificationService));
  app.use('/api', createListingRouter(prisma, listingController));
  app.use('/api', createPurchaseRouter(prisma, purchaseController));
  app.use(marketplaceErrorHandler);

  return app;
}

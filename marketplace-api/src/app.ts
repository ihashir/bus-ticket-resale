import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import { PrismaClient } from '@prisma/client';
import { Mutex } from 'async-mutex';
import { ExpiryReconciliationWorker } from './controllers/ExpiryReconciliationWorker';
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
  expiryWorker?: ExpiryReconciliationWorker;
  sharedMutex?: Mutex;
}

/**
 * Express app paired with its configured controllers and background reconciliation worker.
 */
export interface MarketplaceRuntime {
  app: express.Express;
  notificationService: NotificationService;
  listingController: ListingController;
  purchaseController: PurchaseController;
  expiryWorker: ExpiryReconciliationWorker;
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
 * Builds the Marketplace Express application along with its shared-mutex controllers and worker.
 */
export function createMarketplaceRuntime(
  prisma: PrismaClient,
  deps: MarketplaceAppDeps = {}
): MarketplaceRuntime {
  const app = express();
  app.disable('x-powered-by');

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

  const sharedMutex = deps.sharedMutex ?? new Mutex();
  const notificationService = deps.notificationService ?? new NotificationService(prisma);
  const listingController =
    deps.listingController ??
    new ListingController(prisma, notificationService, undefined, sharedMutex);
  const purchaseController =
    deps.purchaseController ??
    new PurchaseController(prisma, notificationService, undefined, undefined, sharedMutex);
  const expiryWorker =
    deps.expiryWorker ??
    new ExpiryReconciliationWorker(
      prisma,
      notificationService,
      listingController,
      purchaseController,
      undefined,
      sharedMutex
    );

  app.use('/api', createDemoRouter(prisma, expiryWorker));
  app.use('/api', createNotificationRouter(prisma, notificationService));
  app.use('/api', createListingRouter(prisma, listingController));
  app.use('/api', createPurchaseRouter(prisma, purchaseController));
  app.use(marketplaceErrorHandler);

  return {
    app,
    notificationService,
    listingController,
    purchaseController,
    expiryWorker,
  };
}

/**
 * Creates the configured Express application for the Marketplace API.
 */
export function createMarketplaceApp(
  prisma: PrismaClient,
  deps: MarketplaceAppDeps = {}
): express.Express {
  return createMarketplaceRuntime(prisma, deps).app;
}

import { ensureMarketplaceSeeded } from '../prisma/seedData';
import { createMarketplaceRuntime, MarketplaceRuntime } from './app';
import { prisma as defaultPrisma } from './db/prisma';
import { logger } from './utils/logger';

export {
  createMarketplaceApp,
  createMarketplaceRuntime,
  MarketplaceAppDeps,
  MarketplaceRuntime,
} from './app';
export {
  ExpiryReconciliationWorker,
  ReconciliationCycleResult,
} from './controllers/ExpiryReconciliationWorker';
export {
  GatewayResolver,
  ListingController,
  VerificationQuoteResult,
} from './controllers/ListingController';
export {
  PurchaseController,
  PurchaseResult,
  SearchListingsFilters,
} from './controllers/PurchaseController';
export { ListingView } from './utils/listingMapper';
export { Passenger } from './entities/Passenger';
export { Listing, ListingProps } from './entities/Listing';
export { ListingStatus, ListingState, stateFromStatus } from './entities/ListingStates';
export {
  INotificationService,
  ListingEvent,
  ListingEventType,
  ListingObserver,
  NotificationService,
} from './controllers/NotificationService';
export { InputValidators, ValidatedTravelerDetails } from './validators/InputValidators';
export { createDemoSessionMiddleware, DemoSessionRequest } from './middleware/DemoSessionMiddleware';
export { OperatorGateway } from './gateways/OperatorGateway';
export { SimulatedOperatorGateway } from './gateways/SimulatedOperatorGateway';
export {
  PaymentGateway,
  PaymentStrategy,
  JazzCashStrategy,
  EasyPaisaStrategy,
} from './gateways/PaymentGateway';
export { OperatorGatewayFactory } from './factories/OperatorGatewayFactory';
export { PaymentStrategyFactory } from './factories/PaymentStrategyFactory';
export { PricingCalculator, PricingBreakdown } from './utils/pricing';
export * from './exceptions/MarketplaceExceptions';

/**
 * Starts the Marketplace HTTP server and background ExpiryReconciliationWorker
 * (worker is skipped automatically when NODE_ENV === 'test').
 */
export async function startMarketplaceServer(
  port: number = Number(process.env.PORT ?? 4000)
): Promise<MarketplaceRuntime> {
  await ensureMarketplaceSeeded(defaultPrisma);
  const runtime = createMarketplaceRuntime(defaultPrisma);

  if (process.env.NODE_ENV !== 'test') {
    runtime.expiryWorker.start(10_000);
  }

  const server = runtime.app.listen(port, () => {
    logger.info('Marketplace API listening', { port });
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info('Shutting down Marketplace API', { signal });
    runtime.expiryWorker.stop();
    server.close();
    await defaultPrisma.$disconnect();
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  return runtime;
}

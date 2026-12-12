import { prisma } from './db/prisma';
import { startMarketplaceServer } from './index';
import { logger } from './utils/logger';

const PORT = Number(process.env.PORT ?? 4000);

startMarketplaceServer(PORT).catch(async (error: unknown) => {
  logger.error('Marketplace API failed to start', {
    error: error instanceof Error ? error.message : String(error),
  });
  await prisma.$disconnect();
  process.exit(1);
});

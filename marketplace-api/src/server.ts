import { prisma } from './db/prisma';
import { createMarketplaceApp } from './app';
import { ensureMarketplaceSeeded } from '../prisma/seedData';
import { logger } from './utils/logger';

const PORT = Number(process.env.PORT ?? 4000);

async function start(): Promise<void> {
  await ensureMarketplaceSeeded(prisma);
  const app = createMarketplaceApp(prisma);

  app.listen(PORT, () => {
    logger.info('Marketplace API listening', { port: PORT });
  });
}

start().catch(async (error: unknown) => {
  logger.error('Marketplace API failed to start', {
    error: error instanceof Error ? error.message : String(error),
  });
  await prisma.$disconnect();
  process.exit(1);
});

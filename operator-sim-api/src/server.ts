import { prisma } from './db/prisma';
import { createOperatorApp } from './app';
import { ensureOperatorSeeded } from '../prisma/seedData';
import { logger } from './utils/logger';

const PORT = Number(process.env.PORT ?? 4001);

async function start(): Promise<void> {
  await ensureOperatorSeeded(prisma);
  const app = createOperatorApp(prisma);

  app.listen(PORT, () => {
    logger.info('Operator Simulator API listening', { port: PORT });
  });
}

start().catch(async (error: unknown) => {
  logger.error('Operator Simulator API failed to start', {
    error: error instanceof Error ? error.message : String(error),
  });
  await prisma.$disconnect();
  process.exit(1);
});

import { prisma } from '../src/db/prisma';
import { resetAndSeedOperatorDatabase } from './seedData';
import { logger } from '../src/utils/logger';

async function main(): Promise<void> {
  await resetAndSeedOperatorDatabase(prisma);
  await prisma.$disconnect();
}

main().catch(async (error: unknown) => {
  logger.error('Failed to seed operator database', {
    error: error instanceof Error ? error.message : String(error),
  });
  await prisma.$disconnect();
  process.exit(1);
});

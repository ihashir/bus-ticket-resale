import { prisma } from '../src/db/prisma';
import { seedDemoPassengers } from './seedData';
import { logger } from '../src/utils/logger';

async function main(): Promise<void> {
  await seedDemoPassengers(prisma);
  await prisma.$disconnect();
}

main().catch(async (error: unknown) => {
  logger.error('Failed to seed marketplace database', {
    error: error instanceof Error ? error.message : String(error),
  });
  await prisma.$disconnect();
  process.exit(1);
});

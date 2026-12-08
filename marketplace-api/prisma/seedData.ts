import { PrismaClient } from '@prisma/client';
import { logger } from '../src/utils/logger';

export const DEMO_PASSENGERS = [
  {
    passengerId: 'P-001',
    name: 'Ali Hassan',
    mobile: '0300-1112233',
    cnic: '61101-1111111-1',
  },
  {
    passengerId: 'P-002',
    name: 'Bilal Ahmed',
    mobile: '0321-4445566',
    cnic: '61101-2222222-2',
  },
  {
    passengerId: 'P-003',
    name: 'Ayesha Khan',
    mobile: '0333-7778899',
    cnic: '61101-3333333-3',
  },
];

/**
 * Upserts the 3 pre-seeded demo Passenger accounts into marketplace.db.
 */
export async function seedDemoPassengers(prisma: PrismaClient): Promise<void> {
  for (const passenger of DEMO_PASSENGERS) {
    await prisma.passenger.upsert({
      where: { passengerId: passenger.passengerId },
      update: {
        name: passenger.name,
        mobile: passenger.mobile,
        cnic: passenger.cnic,
      },
      create: passenger,
    });
  }
  logger.info('Seeded 3 demo passenger accounts in marketplace.db');
}

/**
 * Clears all marketplace tables and re-seeds the 3 demo Passenger accounts.
 */
export async function resetAndSeedMarketplaceDatabase(prisma: PrismaClient): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.notification.deleteMany();
    await tx.payment.deleteMany();
    await tx.resaleOrder.deleteMany();
    await tx.listing.deleteMany();
    await tx.passenger.deleteMany();

    for (const passenger of DEMO_PASSENGERS) {
      await tx.passenger.create({ data: passenger });
    }
  });
  logger.info('Reset and seeded marketplace database');
}

/**
 * Seeds demo passengers only if the Passenger table is empty.
 */
export async function ensureMarketplaceSeeded(prisma: PrismaClient): Promise<void> {
  const count = await prisma.passenger.count();
  if (count === 0) {
    await seedDemoPassengers(prisma);
  }
}

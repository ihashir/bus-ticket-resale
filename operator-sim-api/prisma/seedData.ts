import { PrismaClient } from '@prisma/client';
import { logger } from '../src/utils/logger';

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

interface SeedBooking {
  tripId: string;
  operatorId: string;
  origin: string;
  destination: string;
  departureOffsetMs: number;
  ticketId: string;
  bookingRef: string;
  seatNo: string;
  paidAmount: number;
  boardingToken: string;
  isResaleEligible: boolean;
  simBehavior: 'NORMAL' | 'REJECT_TRANSFER' | 'TIMEOUT_ONCE';
  purpose: string;
}

const OPERATORS = [
  { operatorId: 'OP-DW', name: 'Daewoo Express', cutoffMinutes: 15 },
  { operatorId: 'OP-FM', name: 'Faisal Movers', cutoffMinutes: 15 },
  { operatorId: 'OP-SW', name: 'Skyways', cutoffMinutes: 15 },
];

const SEED_BOOKINGS: SeedBooking[] = [
  {
    tripId: 'TRP-DW-1001',
    operatorId: 'OP-DW',
    origin: 'ISB',
    destination: 'LHR',
    departureOffsetMs: 6 * HOUR_MS,
    ticketId: 'TKT-DW-1001',
    bookingRef: 'DW-1001',
    seatNo: '12A',
    paidAmount: 2000,
    boardingToken: 'QR-ORIG-DW-1001',
    isResaleEligible: true,
    simBehavior: 'NORMAL',
    purpose: 'Full happy path resale',
  },
  {
    tripId: 'TRP-FM-2002',
    operatorId: 'OP-FM',
    origin: 'RWP',
    destination: 'MUX',
    departureOffsetMs: 8 * HOUR_MS,
    ticketId: 'TKT-FM-2002',
    bookingRef: 'FM-2002',
    seatNo: '07B',
    paidAmount: 2500,
    boardingToken: 'QR-ORIG-FM-2002',
    isResaleEligible: true,
    simBehavior: 'NORMAL',
    purpose: 'Withdraw, re-list, and EasyPaisa decline demo',
  },
  {
    tripId: 'TRP-SW-3003',
    operatorId: 'OP-SW',
    origin: 'ISB',
    destination: 'PEW',
    departureOffsetMs: 10 * MINUTE_MS,
    ticketId: 'TKT-SW-3003',
    bookingRef: 'SW-3003',
    seatNo: '04C',
    paidAmount: 1200,
    boardingToken: 'QR-ORIG-SW-3003',
    isResaleEligible: true,
    simBehavior: 'NORMAL',
    purpose: 'Automatic 15-minute cutoff rejection demo',
  },
  {
    tripId: 'TRP-DW-4004',
    operatorId: 'OP-DW',
    origin: 'LHR',
    destination: 'ISB',
    departureOffsetMs: 5 * HOUR_MS,
    ticketId: 'TKT-DW-4004',
    bookingRef: 'DW-4004',
    seatNo: '19D',
    paidAmount: 2000,
    boardingToken: 'QR-ORIG-DW-4004',
    isResaleEligible: false,
    simBehavior: 'NORMAL',
    purpose: 'Non-resellable / already-resold ticket rejection',
  },
  {
    tripId: 'TRP-FM-5005',
    operatorId: 'OP-FM',
    origin: 'ISB',
    destination: 'KHI',
    departureOffsetMs: 12 * HOUR_MS,
    ticketId: 'TKT-FM-5005',
    bookingRef: 'FM-5005',
    seatNo: '03A',
    paidAmount: 6000,
    boardingToken: 'QR-ORIG-FM-5005',
    isResaleEligible: true,
    simBehavior: 'REJECT_TRANSFER',
    purpose: 'Operator rejects transfer triggering refund',
  },
  {
    tripId: 'TRP-DW-6006',
    operatorId: 'OP-DW',
    origin: 'ISB',
    destination: 'FSD',
    departureOffsetMs: 5 * HOUR_MS,
    ticketId: 'TKT-DW-6006',
    bookingRef: 'DW-6006',
    seatNo: '15B',
    paidAmount: 1800,
    boardingToken: 'QR-ORIG-DW-6006',
    isResaleEligible: true,
    simBehavior: 'TIMEOUT_ONCE',
    purpose: 'Simulated 504 timeout after swap with idempotent recovery',
  },
];

/**
 * Clears existing simulator records and seeds the 3 operators, 6 trips, and 6 test bookings.
 *
 * @param prisma - Connected PrismaClient instance
 * @param now - Reference timestamp for relative departure offsets
 */
export async function resetAndSeedOperatorDatabase(
  prisma: PrismaClient,
  now: Date = new Date()
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.oTPChallenge.deleteMany();
    await tx.ticket.deleteMany();
    await tx.trip.deleteMany();
    await tx.operator.deleteMany();

    for (const op of OPERATORS) {
      await tx.operator.create({ data: op });
    }

    for (const booking of SEED_BOOKINGS) {
      await tx.trip.create({
        data: {
          tripId: booking.tripId,
          operatorId: booking.operatorId,
          origin: booking.origin,
          destination: booking.destination,
          departureAt: new Date(now.getTime() + booking.departureOffsetMs),
        },
      });

      await tx.ticket.create({
        data: {
          ticketId: booking.ticketId,
          tripId: booking.tripId,
          bookingRef: booking.bookingRef,
          passengerName: 'Ali Hassan',
          registeredMobile: '0300-1112233',
          cnic: '61101-1111111-1',
          seatNo: booking.seatNo,
          paidAmount: booking.paidAmount,
          boardingToken: booking.boardingToken,
          status: 'CONFIRMED',
          lockId: null,
          isResaleEligible: booking.isResaleEligible,
          sourceOrderId: null,
          simBehavior: booking.simBehavior,
          timeoutTriggered: false,
        },
      });
    }
  });

  logger.info('Seeded operator database with 6 demo bookings');
}

/**
 * Seeds the operator database only if no tickets currently exist.
 */
export async function ensureOperatorSeeded(prisma: PrismaClient): Promise<void> {
  const ticketCount = await prisma.ticket.count();
  if (ticketCount === 0) {
    await resetAndSeedOperatorDatabase(prisma);
  }
}

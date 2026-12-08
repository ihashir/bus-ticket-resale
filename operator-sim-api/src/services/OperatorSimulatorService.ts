import crypto from 'node:crypto';
import { PrismaClient, Ticket as PrismaTicket, Trip as PrismaTrip, Operator as PrismaOperator } from '@prisma/client';
import { Mutex } from 'async-mutex';
import {
  Operator,
  OTPChallenge,
  SimBehavior,
  Ticket,
  TicketStatus,
  hashOtpCode,
} from '../entities/OperatorEntities';
import {
  CutoffPassedException,
  InvalidOtpException,
  InvalidResaleStateException,
  ListingUnavailableException,
  NotFoundException,
  OperatorTransferException,
} from '../exceptions/OperatorExceptions';
import { logger } from '../utils/logger';

type TicketWithTrip = PrismaTicket & {
  trip: PrismaTrip & {
    operator: PrismaOperator;
  };
};

export interface TicketView {
  ticketId: string;
  bookingRef: string;
  operatorId: string;
  operatorName: string;
  cutoffMinutes: number;
  tripId: string;
  origin: string;
  destination: string;
  departureAt: string;
  cutoffAt: string;
  passengerName: string;
  registeredMobile: string;
  cnic: string;
  seatNo: string;
  paidAmount: number;
  boardingToken: string;
  status: string;
  lockId: string | null;
  isResaleEligible: boolean;
  isResellable: boolean;
  sourceOrderId: string | null;
  simBehavior: string;
}

export interface BuyerDetailsInput {
  name: string;
  mobile: string;
  cnic: string;
}

export interface OtpRequestResult {
  challengeId: string;
  ticketId: string;
  bookingRef: string;
  registeredMobile: string;
  maskedMobile: string;
  simulatedSmsOtp: string;
  expiresAt: string;
}

const OTP_TTL_MS = 5 * 60 * 1000;

function maskMobile(mobile: string): string {
  if (mobile.length <= 4) {
    return '****';
  }
  return `${mobile.slice(0, 4)}-***${mobile.slice(-4)}`;
}

/**
 * Core service implementing simulated bus operator verification, locking, and atomic transfers.
 */
export class OperatorSimulatorService {
  private readonly prisma: PrismaClient;
  private readonly mutationMutex = new Mutex();

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  /**
   * Lists the seeded/available original bookings for the mobile Sample Ticket Picker.
   */
  public async listSampleBookings(now: Date = new Date()): Promise<TicketView[]> {
    const tickets = await this.prisma.ticket.findMany({
      where: { sourceOrderId: null },
      include: { trip: { include: { operator: true } } },
      orderBy: { bookingRef: 'asc' },
    });
    return tickets.map((record) => this.toTicketView(record, now));
  }

  /**
   * Retrieves a ticket by ticketId along with trip, operator, and cutoff eligibility details.
   */
  public async getTicket(ticketId: string, now: Date = new Date()): Promise<TicketView> {
    const record = await this.prisma.ticket.findUnique({
      where: { ticketId },
      include: { trip: { include: { operator: true } } },
    });
    if (!record) {
      throw new NotFoundException(`Ticket ${ticketId} not found`);
    }
    return this.toTicketView(record, now);
  }

  /**
   * Retrieves a ticket by bookingRef (optionally scoped to a specific operatorId).
   */
  public async getTicketByReference(
    bookingRef: string,
    operatorId?: string,
    now: Date = new Date()
  ): Promise<TicketView> {
    const record = await this.findByReference(bookingRef, operatorId);
    return this.toTicketView(record, now);
  }

  /**
   * Generates a 6-digit OTP challenge for ticket ownership verification.
   */
  public async requestOTP(
    reference: string,
    operatorId?: string,
    now: Date = new Date()
  ): Promise<OtpRequestResult> {
    const ticket = await this.findByReference(reference, operatorId);
    const otpCode = String(crypto.randomInt(100000, 1000000));
    const challengeId = `OTP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const expiresAt = new Date(now.getTime() + OTP_TTL_MS);

    await this.prisma.oTPChallenge.create({
      data: {
        challengeId,
        ticketId: ticket.ticketId,
        codeHash: hashOtpCode(otpCode),
        expiresAt,
        attemptsLeft: 3,
        verified: false,
      },
    });

    logger.info('Generated OTP challenge for ticket', {
      challengeId,
      ticketId: ticket.ticketId,
      bookingRef: ticket.bookingRef,
    });

    return {
      challengeId,
      ticketId: ticket.ticketId,
      bookingRef: ticket.bookingRef,
      registeredMobile: ticket.registeredMobile,
      maskedMobile: maskMobile(ticket.registeredMobile),
      simulatedSmsOtp: otpCode,
      expiresAt: expiresAt.toISOString(),
    };
  }

  /**
   * Verifies a user-supplied 6-digit OTP against an active OTPChallenge.
   */
  public async verifyOTP(
    challengeId: string,
    code: string,
    now: Date = new Date()
  ): Promise<{ verified: boolean; ticket: TicketView }> {
    const challenge = await this.prisma.oTPChallenge.findUnique({
      where: { challengeId },
      include: { ticket: { include: { trip: { include: { operator: true } } } } },
    });

    if (!challenge) {
      throw new NotFoundException(`OTP challenge ${challengeId} not found`);
    }
    if (challenge.verified) {
      throw new InvalidOtpException('OTP challenge has already been verified', 400);
    }
    if (now.getTime() > challenge.expiresAt.getTime()) {
      throw new InvalidOtpException('OTP challenge has expired', 410);
    }
    if (challenge.attemptsLeft <= 0) {
      throw new InvalidOtpException('Maximum OTP verification attempts exceeded', 429);
    }

    const entity = new OTPChallenge({
      challengeId: challenge.challengeId,
      ticketId: challenge.ticketId,
      codeHash: challenge.codeHash,
      expiresAt: challenge.expiresAt,
      attemptsLeft: challenge.attemptsLeft,
      verified: challenge.verified,
    });

    const isValid = entity.check(code, now);
    if (!isValid) {
      await this.prisma.oTPChallenge.update({
        where: { challengeId },
        data: { attemptsLeft: entity.attemptsLeft },
      });
      logger.warn('Failed OTP verification attempt', {
        challengeId,
        attemptsLeft: entity.attemptsLeft,
      });
      throw new InvalidOtpException(
        `Invalid OTP code. ${entity.attemptsLeft} attempt(s) remaining`,
        401
      );
    }

    await this.prisma.oTPChallenge.update({
      where: { challengeId },
      data: { verified: true },
    });

    logger.info('OTP challenge verified', {
      challengeId,
      ticketId: challenge.ticketId,
    });

    return {
      verified: true,
      ticket: this.toTicketView(challenge.ticket, now),
    };
  }

  /**
   * Atomically places an exclusive resale lock on a confirmed, eligible ticket before cutoff.
   */
  public async lockTicket(
    ticketId: string,
    now: Date = new Date()
  ): Promise<{ lockId: string; ticketId: string; status: string }> {
    return this.mutationMutex.runExclusive(async () => {
      return this.prisma.$transaction(async (tx) => {
        const record = await tx.ticket.findUnique({
          where: { ticketId },
          include: { trip: { include: { operator: true } } },
        });

        if (!record) {
          throw new NotFoundException(`Ticket ${ticketId} not found`);
        }

        const operator = new Operator(
          record.trip.operator.operatorId,
          record.trip.operator.name,
          record.trip.operator.cutoffMinutes
        );
        const cutoffAt = operator.getCutoff(record.trip.departureAt);

        if (now.getTime() >= cutoffAt.getTime()) {
          throw new CutoffPassedException(
            `Departure cutoff (${operator.cutoffMinutes}m prior) has passed for ${record.bookingRef}`
          );
        }

        if (!record.isResaleEligible) {
          throw new ListingUnavailableException(
            `Ticket ${record.bookingRef} is not eligible for resale`
          );
        }

        if (record.status !== 'CONFIRMED') {
          throw new ListingUnavailableException(
            `Ticket ${record.bookingRef} cannot be locked in status ${record.status}`
          );
        }

        const lockId = `LOCK-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
        await tx.ticket.update({
          where: { ticketId },
          data: { status: 'LOCKED', lockId },
        });

        logger.info('Placed resale lock on ticket', {
          ticketId,
          bookingRef: record.bookingRef,
          lockId,
        });

        return { lockId, ticketId, status: 'LOCKED' };
      });
    });
  }

  /**
   * Atomically releases an active resale lock and restores the original ticket to CONFIRMED.
   */
  public async releaseLock(
    lockId: string
  ): Promise<{ released: boolean; ticketId: string; status: string }> {
    return this.mutationMutex.runExclusive(async () => {
      return this.prisma.$transaction(async (tx) => {
        const record = await tx.ticket.findUnique({ where: { lockId } });
        if (!record) {
          throw new NotFoundException(`Lock ${lockId} not found`);
        }
        if (record.status !== 'LOCKED') {
          throw new InvalidResaleStateException(
            `Cannot release lock ${lockId} when ticket status is ${record.status}`
          );
        }

        await tx.ticket.update({
          where: { ticketId: record.ticketId },
          data: { status: 'CONFIRMED', lockId: null },
        });

        logger.info('Released resale lock on ticket', {
          ticketId: record.ticketId,
          lockId,
        });

        return { released: true, ticketId: record.ticketId, status: 'CONFIRMED' };
      });
    });
  }

  /**
   * Atomically transfers a locked ticket to a buyer, issuing a non-resellable replacement ticket.
   * Supports idempotency via sourceOrderId and simulated operator fault behaviors.
   */
  public async transfer(
    lockId: string,
    buyerDetails: BuyerDetailsInput,
    orderId: string,
    now: Date = new Date()
  ): Promise<{
    status: 'CONFIRMED';
    idempotent: boolean;
    originalTicketId: string;
    replacementTicket: TicketView;
  }> {
    return this.mutationMutex.runExclusive(async () => {
      // Idempotency check: if this order already created a replacement ticket, return it cleanly.
      const existingReplacement = await this.prisma.ticket.findUnique({
        where: { sourceOrderId: orderId },
        include: { trip: { include: { operator: true } } },
      });
      if (existingReplacement) {
        logger.info('Returning idempotent transfer result', {
          orderId,
          replacementTicketId: existingReplacement.ticketId,
        });
        return {
          status: 'CONFIRMED',
          idempotent: true,
          originalTicketId: '',
          replacementTicket: this.toTicketView(existingReplacement, now),
        };
      }

      const txResult = await this.prisma.$transaction(async (tx) => {
        const record = await tx.ticket.findUnique({
          where: { lockId },
          include: { trip: { include: { operator: true } } },
        });

        if (!record) {
          throw new NotFoundException(`Active lock ${lockId} not found`);
        }
        if (record.status !== 'LOCKED') {
          throw new InvalidResaleStateException(
            `Ticket ${record.bookingRef} must be LOCKED to transfer (found ${record.status})`
          );
        }

        const operator = new Operator(
          record.trip.operator.operatorId,
          record.trip.operator.name,
          record.trip.operator.cutoffMinutes
        );
        if (now.getTime() >= operator.getCutoff(record.trip.departureAt).getTime()) {
          throw new CutoffPassedException(
            `Departure cutoff has passed for ticket ${record.bookingRef}`
          );
        }

        if (record.simBehavior === 'REJECT_TRANSFER') {
          logger.warn('Simulated operator rejected transfer', {
            ticketId: record.ticketId,
            bookingRef: record.bookingRef,
            orderId,
          });
          throw new OperatorTransferException(
            `Operator ${operator.name} rejected transfer for ${record.bookingRef}`,
            422
          );
        }

        // Perform the atomic passenger swap and issue replacement ticket
        const ticketEntity = this.toTicketEntity(record);
        ticketEntity.markTransferred();

        const shouldSimulateTimeout =
          record.simBehavior === 'TIMEOUT_ONCE' && !record.timeoutTriggered;

        await tx.ticket.update({
          where: { ticketId: record.ticketId },
          data: {
            status: ticketEntity.status,
            lockId: ticketEntity.lockId,
            timeoutTriggered: shouldSimulateTimeout ? true : record.timeoutTriggered,
          },
        });

        const replacementId = `TKT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
        const replacementRef = `${record.bookingRef}-R${crypto.randomInt(10, 99)}`;
        const replacementToken = `QR-${crypto.randomUUID().toUpperCase()}`;

        const createdReplacement = await tx.ticket.create({
          data: {
            ticketId: replacementId,
            tripId: record.tripId,
            bookingRef: replacementRef,
            passengerName: buyerDetails.name.trim(),
            registeredMobile: buyerDetails.mobile.trim(),
            cnic: buyerDetails.cnic.trim(),
            seatNo: record.seatNo,
            paidAmount: record.paidAmount,
            boardingToken: replacementToken,
            status: 'CONFIRMED',
            lockId: null,
            isResaleEligible: false,
            sourceOrderId: orderId,
            simBehavior: 'NORMAL',
            timeoutTriggered: false,
          },
          include: { trip: { include: { operator: true } } },
        });

        return {
          shouldSimulateTimeout,
          originalTicketId: record.ticketId,
          createdReplacement,
        };
      });

      if (txResult.shouldSimulateTimeout) {
        logger.warn('Simulated 504 gateway timeout after completing atomic swap', {
          orderId,
          originalTicketId: txResult.originalTicketId,
          replacementTicketId: txResult.createdReplacement.ticketId,
        });
        throw new OperatorTransferException(
          'Simulated operator gateway timeout after transfer swap',
          504
        );
      }

      logger.info('Completed atomic ticket transfer', {
        orderId,
        originalTicketId: txResult.originalTicketId,
        replacementTicketId: txResult.createdReplacement.ticketId,
      });

      return {
        status: 'CONFIRMED',
        idempotent: false,
        originalTicketId: txResult.originalTicketId,
        replacementTicket: this.toTicketView(txResult.createdReplacement, now),
      };
    });
  }

  /**
   * Looks up a completed transfer by marketplace orderId for idempotent recovery.
   */
  public async getTransfer(
    orderId: string,
    now: Date = new Date()
  ): Promise<{ status: 'CONFIRMED'; replacementTicket: TicketView }> {
    const replacement = await this.prisma.ticket.findUnique({
      where: { sourceOrderId: orderId },
      include: { trip: { include: { operator: true } } },
    });
    if (!replacement) {
      throw new NotFoundException(`No transfer found for order ${orderId}`);
    }
    return {
      status: 'CONFIRMED',
      replacementTicket: this.toTicketView(replacement, now),
    };
  }

  private async findByReference(reference: string, operatorId?: string): Promise<TicketWithTrip> {
    const normalized = reference.trim();
    const record = await this.prisma.ticket.findFirst({
      where: {
        OR: [{ bookingRef: normalized }, { ticketId: normalized }],
        ...(operatorId ? { trip: { operatorId } } : {}),
      },
      include: { trip: { include: { operator: true } } },
    });

    if (!record) {
      throw new NotFoundException(`Booking reference ${normalized} not found`);
    }
    return record;
  }

  private toTicketEntity(record: TicketWithTrip): Ticket {
    const operator = new Operator(
      record.trip.operator.operatorId,
      record.trip.operator.name,
      record.trip.operator.cutoffMinutes
    );
    return new Ticket({
      ticketId: record.ticketId,
      tripId: record.tripId,
      bookingRef: record.bookingRef,
      passengerName: record.passengerName,
      registeredMobile: record.registeredMobile,
      cnic: record.cnic,
      seatNo: record.seatNo,
      paidAmount: record.paidAmount,
      boardingToken: record.boardingToken,
      status: record.status as TicketStatus,
      lockId: record.lockId,
      isResaleEligible: record.isResaleEligible,
      sourceOrderId: record.sourceOrderId,
      simBehavior: record.simBehavior as SimBehavior,
      timeoutTriggered: record.timeoutTriggered,
      cutoffAt: operator.getCutoff(record.trip.departureAt),
    });
  }

  private toTicketView(record: TicketWithTrip, now: Date): TicketView {
    const operator = new Operator(
      record.trip.operator.operatorId,
      record.trip.operator.name,
      record.trip.operator.cutoffMinutes
    );
    const cutoffAt = operator.getCutoff(record.trip.departureAt);
    const entity = this.toTicketEntity(record);

    return {
      ticketId: record.ticketId,
      bookingRef: record.bookingRef,
      operatorId: operator.operatorId,
      operatorName: operator.name,
      cutoffMinutes: operator.cutoffMinutes,
      tripId: record.tripId,
      origin: record.trip.origin,
      destination: record.trip.destination,
      departureAt: record.trip.departureAt.toISOString(),
      cutoffAt: cutoffAt.toISOString(),
      passengerName: record.passengerName,
      registeredMobile: record.registeredMobile,
      cnic: record.cnic,
      seatNo: record.seatNo,
      paidAmount: record.paidAmount,
      boardingToken: record.boardingToken,
      status: record.status,
      lockId: record.lockId,
      isResaleEligible: record.isResaleEligible,
      isResellable: entity.isResellable(now),
      sourceOrderId: record.sourceOrderId,
      simBehavior: record.simBehavior,
    };
  }
}

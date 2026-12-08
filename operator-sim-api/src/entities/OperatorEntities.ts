import crypto from 'node:crypto';

export type TicketStatus = 'CONFIRMED' | 'LOCKED' | 'TRANSFERRED' | 'USED' | 'CANCELLED';
export type SimBehavior = 'NORMAL' | 'REJECT_TRANSFER' | 'TIMEOUT_ONCE';

/**
 * Represents a bus operator in the simulator (e.g., Daewoo Express, Faisal Movers, Skyways).
 */
export class Operator {
  public readonly operatorId: string;
  public readonly name: string;
  public readonly cutoffMinutes: number;

  constructor(operatorId: string, name: string, cutoffMinutes = 15) {
    this.operatorId = operatorId;
    this.name = name;
    this.cutoffMinutes = cutoffMinutes;
  }

  /**
   * Computes the latest timestamp before departure when resale actions are permitted.
   *
   * @param departureAt - Scheduled bus departure timestamp
   * @returns Cutoff deadline timestamp
   */
  public getCutoff(departureAt: Date): Date {
    return new Date(departureAt.getTime() - this.cutoffMinutes * 60_000);
  }
}

/**
 * Represents a scheduled bus trip operated by an Operator.
 */
export class Trip {
  public readonly tripId: string;
  public readonly operatorId: string;
  public readonly origin: string;
  public readonly destination: string;
  public readonly departureAt: Date;

  constructor(
    tripId: string,
    operatorId: string,
    origin: string,
    destination: string,
    departureAt: Date
  ) {
    this.tripId = tripId;
    this.operatorId = operatorId;
    this.origin = origin;
    this.destination = destination;
    this.departureAt = departureAt;
  }

  /**
   * Returns the scheduled departure date/time for this trip.
   */
  public getDeparture(): Date {
    return this.departureAt;
  }
}

/**
 * Authoritative operator ticket record with resale eligibility and transfer state.
 */
export class Ticket {
  public readonly ticketId: string;
  public readonly tripId: string;
  public readonly bookingRef: string;
  public readonly passengerName: string;
  public readonly registeredMobile: string;
  public readonly cnic: string;
  public readonly seatNo: string;
  public readonly paidAmount: number;
  public readonly boardingToken: string;
  public status: TicketStatus;
  public lockId: string | null;
  public readonly isResaleEligible: boolean;
  public readonly sourceOrderId: string | null;
  public readonly simBehavior: SimBehavior;
  public timeoutTriggered: boolean;
  private readonly cutoffAt: Date | null;

  constructor(params: {
    ticketId: string;
    tripId: string;
    bookingRef: string;
    passengerName: string;
    registeredMobile: string;
    cnic: string;
    seatNo: string;
    paidAmount: number;
    boardingToken: string;
    status: TicketStatus;
    lockId: string | null;
    isResaleEligible: boolean;
    sourceOrderId: string | null;
    simBehavior: SimBehavior;
    timeoutTriggered: boolean;
    cutoffAt?: Date | null;
  }) {
    this.ticketId = params.ticketId;
    this.tripId = params.tripId;
    this.bookingRef = params.bookingRef;
    this.passengerName = params.passengerName;
    this.registeredMobile = params.registeredMobile;
    this.cnic = params.cnic;
    this.seatNo = params.seatNo;
    this.paidAmount = params.paidAmount;
    this.boardingToken = params.boardingToken;
    this.status = params.status;
    this.lockId = params.lockId;
    this.isResaleEligible = params.isResaleEligible;
    this.sourceOrderId = params.sourceOrderId;
    this.simBehavior = params.simBehavior;
    this.timeoutTriggered = params.timeoutTriggered;
    this.cutoffAt = params.cutoffAt ?? null;
  }

  /**
   * Checks whether this ticket satisfies all operator rules for resale at the given time.
   *
   * @param now - Current server timestamp
   */
  public isResellable(now: Date): boolean {
    if (this.status !== 'CONFIRMED') {
      return false;
    }
    if (!this.isResaleEligible) {
      return false;
    }
    if (this.cutoffAt && now.getTime() >= this.cutoffAt.getTime()) {
      return false;
    }
    return true;
  }

  /**
   * Transitions the original ticket to TRANSFERRED and clears any active resale lock.
   */
  public markTransferred(): void {
    this.status = 'TRANSFERRED';
    this.lockId = null;
  }
}

/**
 * Hashes a 6-digit OTP code using SHA-256 for storage and comparison.
 *
 * @param code - Plaintext 6-digit OTP code
 */
export function hashOtpCode(code: string): string {
  return crypto.createHash('sha256').update(code.trim()).digest('hex');
}

/**
 * Represents an expiring 6-digit OTP ownership challenge with a 3-attempt limit.
 */
export class OTPChallenge {
  public readonly challengeId: string;
  public readonly ticketId: string;
  public readonly codeHash: string;
  public readonly expiresAt: Date;
  public attemptsLeft: number;
  public verified: boolean;

  constructor(params: {
    challengeId: string;
    ticketId: string;
    codeHash: string;
    expiresAt: Date;
    attemptsLeft: number;
    verified: boolean;
  }) {
    this.challengeId = params.challengeId;
    this.ticketId = params.ticketId;
    this.codeHash = params.codeHash;
    this.expiresAt = params.expiresAt;
    this.attemptsLeft = params.attemptsLeft;
    this.verified = params.verified;
  }

  /**
   * Validates the supplied OTP code against expiry, remaining attempts, and stored hash.
   *
   * @param code - User-entered OTP code
   * @param now - Current server timestamp
   * @returns true when the code is valid and challenge is verified
   */
  public check(code: string, now: Date): boolean {
    if (this.verified || this.attemptsLeft <= 0 || now.getTime() > this.expiresAt.getTime()) {
      return false;
    }
    const candidateHash = hashOtpCode(code);
    const isMatch = candidateHash === this.codeHash;
    if (isMatch) {
      this.verified = true;
      return true;
    }
    this.attemptsLeft -= 1;
    return false;
  }
}

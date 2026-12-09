/**
 * Ticket payload returned by an external bus operator gateway.
 */
export interface OperatorTicketInfo {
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
}

/**
 * Response returned when an operator generates an OTP ownership challenge.
 */
export interface OtpChallengeResponse {
  challengeId: string;
  ticketId: string;
  bookingRef: string;
  registeredMobile: string;
  maskedMobile: string;
  simulatedSmsOtp: string;
  expiresAt: string;
}

/**
 * Replacement traveler identity details submitted during seat transfer.
 */
export interface BuyerTransferDetails {
  name: string;
  mobile: string;
  cnic: string;
}

/**
 * Result returned when an operator completes or confirms a passenger transfer.
 */
export interface TransferResult {
  status: 'CONFIRMED';
  idempotent?: boolean;
  replacementTicket: OperatorTicketInfo;
}

/**
 * Abstract Adapter boundary isolating marketplace controllers from bus operator APIs.
 */
export abstract class OperatorGateway {
  /**
   * Requests an expiring 6-digit OTP sent to the ticket's registered mobile.
   */
  public abstract requestOTP(reference: string, operatorId?: string): Promise<OtpChallengeResponse>;

  /**
   * Verifies a user-supplied OTP against an active challenge.
   */
  public abstract verifyOTP(
    challengeId: string,
    code: string
  ): Promise<{ verified: boolean; ticket: OperatorTicketInfo }>;

  /**
   * Retrieves ticket details, cutoff deadline, and resale eligibility from the operator.
   */
  public abstract getTicket(ticketId: string): Promise<OperatorTicketInfo>;

  /**
   * Places an exclusive resale lock on an eligible confirmed ticket.
   */
  public abstract lockTicket(
    ticketId: string
  ): Promise<{ lockId: string; ticketId: string; status: string }>;

  /**
   * Releases an existing resale lock without cancelling the original booking.
   */
  public abstract releaseLock(
    lockId: string
  ): Promise<{ released: boolean; ticketId: string; status: string }>;

  /**
   * Atomically transfers the locked ticket to the replacement buyer details.
   */
  public abstract transfer(
    lockId: string,
    buyerDetails: BuyerTransferDetails,
    orderId: string
  ): Promise<TransferResult>;

  /**
   * Queries transfer confirmation status by marketplace orderId for idempotent recovery.
   */
  public abstract getTransfer(orderId: string): Promise<TransferResult>;
}

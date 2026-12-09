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

export interface OtpChallengeResponse {
  challengeId: string;
  ticketId: string;
  bookingRef: string;
  registeredMobile: string;
  maskedMobile: string;
  simulatedSmsOtp: string;
  expiresAt: string;
}

export interface BuyerTransferDetails {
  name: string;
  mobile: string;
  cnic: string;
}

export interface TransferResult {
  status: 'CONFIRMED';
  idempotent?: boolean;
  replacementTicket: OperatorTicketInfo;
}

/**
 * Abstract Adapter boundary isolating marketplace controllers from bus operator APIs.
 */
export abstract class OperatorGateway {
  public abstract requestOTP(reference: string, operatorId?: string): Promise<OtpChallengeResponse>;
  public abstract verifyOTP(
    challengeId: string,
    code: string
  ): Promise<{ verified: boolean; ticket: OperatorTicketInfo }>;
  public abstract getTicket(ticketId: string): Promise<OperatorTicketInfo>;
  public abstract lockTicket(
    ticketId: string
  ): Promise<{ lockId: string; ticketId: string; status: string }>;
  public abstract releaseLock(
    lockId: string
  ): Promise<{ released: boolean; ticketId: string; status: string }>;
  public abstract transfer(
    lockId: string,
    buyerDetails: BuyerTransferDetails,
    orderId: string
  ): Promise<TransferResult>;
  public abstract getTransfer(orderId: string): Promise<TransferResult>;
}

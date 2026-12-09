import {
  BuyerTransferDetails,
  OperatorGateway,
  OperatorTicketInfo,
  OtpChallengeResponse,
  TransferResult,
} from './OperatorGateway';

export type HttpFetch = typeof fetch;

/**
 * Concrete Adapter communicating with the isolated operator-sim-api REST service.
 */
export class SimulatedOperatorGateway extends OperatorGateway {
  public readonly baseUrl: string;
  protected readonly httpFetch: HttpFetch;

  constructor(baseUrl = 'http://localhost:4001', httpFetch: HttpFetch = fetch) {
    super();
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.httpFetch = httpFetch;
  }

  public async requestOTP(
    _reference: string,
    _operatorId?: string
  ): Promise<OtpChallengeResponse> {
    throw new Error('Not implemented');
  }

  public async verifyOTP(
    _challengeId: string,
    _code: string
  ): Promise<{ verified: boolean; ticket: OperatorTicketInfo }> {
    throw new Error('Not implemented');
  }

  public async getTicket(_ticketId: string): Promise<OperatorTicketInfo> {
    throw new Error('Not implemented');
  }

  public async lockTicket(
    _ticketId: string
  ): Promise<{ lockId: string; ticketId: string; status: string }> {
    throw new Error('Not implemented');
  }

  public async releaseLock(
    _lockId: string
  ): Promise<{ released: boolean; ticketId: string; status: string }> {
    throw new Error('Not implemented');
  }

  public async transfer(
    _lockId: string,
    _buyerDetails: BuyerTransferDetails,
    _orderId: string
  ): Promise<TransferResult> {
    throw new Error('Not implemented');
  }

  public async getTransfer(_orderId: string): Promise<TransferResult> {
    throw new Error('Not implemented');
  }
}

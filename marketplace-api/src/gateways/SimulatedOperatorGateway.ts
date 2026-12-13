import {
  CutoffPassedException,
  InvalidResaleStateException,
  ListingUnavailableException,
  NotFoundException,
  OperatorTransferException,
  ValidationException,
} from '../exceptions/MarketplaceExceptions';
import { logger } from '../utils/logger';
import {
  BuyerTransferDetails,
  OperatorGateway,
  OperatorTicketInfo,
  OtpChallengeResponse,
  TransferResult,
} from './OperatorGateway';

/**
 * Fetch function type injected into SimulatedOperatorGateway for testability.
 */
export type HttpFetch = typeof fetch;

interface OperatorErrorBody {
  error?: string;
  message?: string;
}

const DEFAULT_OPERATOR_URL =
  process.env.OPERATOR_SIM_URL ?? 'https://bus-operator-sim-api.onrender.com';
const DEFAULT_OPERATOR_TIMEOUT_MS = 15_000;

/**
 * Concrete Adapter communicating with the isolated operator-sim-api REST service.
 */
export class SimulatedOperatorGateway extends OperatorGateway {
  public readonly baseUrl: string;
  protected readonly httpFetch: HttpFetch;

  /**
   * @param baseUrl - Base URL of the operator simulator service
   * @param httpFetch - Optional fetch implementation for unit testing
   */
  constructor(baseUrl: string = DEFAULT_OPERATOR_URL, httpFetch: HttpFetch = fetch) {
    super();
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.httpFetch = httpFetch;
  }

  /**
   * Requests an OTP challenge for the given booking reference and optional operatorId.
   */
  public async requestOTP(
    reference: string,
    operatorId?: string
  ): Promise<OtpChallengeResponse> {
    return this.requestJson<OtpChallengeResponse>('/api/otp/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference, operatorId }),
    });
  }

  /**
   * Verifies an OTP code against an operator challengeId.
   */
  public async verifyOTP(
    challengeId: string,
    code: string
  ): Promise<{ verified: boolean; ticket: OperatorTicketInfo }> {
    return this.requestJson<{ verified: boolean; ticket: OperatorTicketInfo }>('/api/otp/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeId, code }),
    });
  }

  /**
   * Fetches authoritative ticket details by ticketId.
   */
  public async getTicket(ticketId: string): Promise<OperatorTicketInfo> {
    const data = await this.requestJson<{ ticket: OperatorTicketInfo }>(
      `/api/tickets/${encodeURIComponent(ticketId)}`
    );
    return data.ticket;
  }

  /**
   * Places an exclusive resale lock on the ticket.
   */
  public async lockTicket(
    ticketId: string
  ): Promise<{ lockId: string; ticketId: string; status: string }> {
    return this.requestJson<{ lockId: string; ticketId: string; status: string }>(
      `/api/tickets/${encodeURIComponent(ticketId)}/lock`,
      { method: 'POST' }
    );
  }

  /**
   * Releases an active resale lock via the operator API.
   */
  public async releaseLock(
    lockId: string
  ): Promise<{ released: boolean; ticketId: string; status: string }> {
    return this.requestJson<{ released: boolean; ticketId: string; status: string }>(
      `/api/locks/${encodeURIComponent(lockId)}/release`,
      { method: 'POST' }
    );
  }

  /**
   * Executes an atomic seat transfer for a locked ticket.
   */
  public async transfer(
    lockId: string,
    buyerDetails: BuyerTransferDetails,
    orderId: string
  ): Promise<TransferResult> {
    // precondition: lockId, orderId, and buyer identity fields must be non-empty
    if (!lockId || !orderId || !buyerDetails.name || !buyerDetails.cnic) {
      throw new ValidationException('lockId, orderId, and buyerDetails are required for transfer');
    }

    return this.requestJson<TransferResult>('/api/transfers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lockId, buyerDetails, orderId }),
    });
  }

  /**
   * Retrieves transfer confirmation by marketplace orderId for reconciliation.
   */
  public async getTransfer(orderId: string): Promise<TransferResult> {
    return this.requestJson<TransferResult>(`/api/transfers/${encodeURIComponent(orderId)}`);
  }

  private async requestJson<T>(path: string, init?: RequestInit): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DEFAULT_OPERATOR_TIMEOUT_MS);
    let response: Response;
    try {
      response = await this.httpFetch(url, {
        ...init,
        signal: init?.signal ?? controller.signal,
      });
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      logger.error('Operator gateway network request failed', { url, detail });
      throw new OperatorTransferException(`Operator service unreachable: ${detail}`, 504);
    } finally {
      clearTimeout(timer);
    }

    const payload = (await response.json()) as T & OperatorErrorBody;
    if (!response.ok) {
      throw this.mapOperatorError(response.status, payload);
    }
    return payload;
  }

  private mapOperatorError(status: number, payload: OperatorErrorBody): Error {
    const message = payload.message ?? `Operator returned HTTP ${status}`;
    const code = payload.error ?? '';

    logger.warn('Mapped operator error response', { status, code, message });

    if (code === 'CutoffPassedException') {
      return new CutoffPassedException(message);
    }
    if (code === 'ListingUnavailableException') {
      return new ListingUnavailableException(message);
    }
    if (code === 'InvalidResaleStateException') {
      return new InvalidResaleStateException(message);
    }
    if (code === 'OperatorTransferException' || status === 422 || status === 504) {
      return new OperatorTransferException(message, status);
    }
    if (status === 404) {
      return new NotFoundException(message);
    }
    if (status === 400 || status === 401 || status === 410 || status === 429) {
      return new ValidationException(message);
    }
    return new OperatorTransferException(message, status);
  }
}

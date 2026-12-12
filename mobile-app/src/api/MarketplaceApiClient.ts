import {
  DemoPassenger,
  ListingView,
  NotificationItem,
  OtpChallengeResponse,
  PaymentMethod,
  PurchaseResult,
  ReconciliationCycleResult,
  ReplacementTicketResponse,
  ResaleOrder,
  VerifyOwnerResponse,
} from '../types/marketplace';

export const DEFAULT_API_BASE_URL = ['http', '://localhost:4000'].join('');

/**
 * Typed error raised when the Marketplace API returns a non-OK status or network error.
 */
export class ApiClientError extends Error {
  public readonly status: number;
  public readonly errorCode: string;
  public readonly payload?: unknown;

  constructor(message: string, status: number, errorCode = 'ApiError', payload?: unknown) {
    super(message);
    this.name = errorCode;
    this.status = status;
    this.errorCode = errorCode;
    this.payload = payload;
  }
}

/**
 * Typed REST client communicating with marketplace-api using the x-user-id demo session header.
 */
export class MarketplaceApiClient {
  private readonly baseUrl: string;
  private readonly userId: string;

  constructor(baseUrl: string, userId: string) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.userId = userId;
  }

  public async checkHealth(): Promise<{ service: string; status: string }> {
    return this.request<{ service: string; status: string }>('/health');
  }

  public async getDemoUsers(): Promise<DemoPassenger[]> {
    const res = await this.request<{ users: DemoPassenger[] }>('/api/demo-users');
    return res.users;
  }

  public async reconcileWorker(): Promise<ReconciliationCycleResult> {
    return this.request<ReconciliationCycleResult>('/api/demo/reconcile', {
      method: 'POST',
    });
  }

  public async startListing(
    referenceOrQr: string,
    operatorId?: string
  ): Promise<OtpChallengeResponse> {
    return this.request<OtpChallengeResponse>('/api/listings/start', {
      method: 'POST',
      body: JSON.stringify({ referenceOrQr, operatorId }),
    });
  }

  public async verifyOwner(
    challengeId: string,
    code: string,
    operatorId?: string
  ): Promise<VerifyOwnerResponse> {
    return this.request<VerifyOwnerResponse>('/api/listings/verify-owner', {
      method: 'POST',
      body: JSON.stringify({ challengeId, code, operatorId }),
    });
  }

  public async publishListing(
    ticketId: string,
    resalePrice: number,
    operatorId?: string
  ): Promise<ListingView> {
    const res = await this.request<{ listing: ListingView }>('/api/listings', {
      method: 'POST',
      body: JSON.stringify({ ticketId, resalePrice, operatorId }),
    });
    return res.listing;
  }

  public async getMyListings(): Promise<ListingView[]> {
    const res = await this.request<{ listings: ListingView[] }>('/api/listings/mine');
    return res.listings;
  }

  public async withdrawListing(listingId: string): Promise<ListingView> {
    const res = await this.request<{ listing: ListingView }>(
      `/api/listings/${encodeURIComponent(listingId)}/withdraw`,
      { method: 'POST' }
    );
    return res.listing;
  }

  public async searchListings(filters: {
    origin?: string;
    destination?: string;
    date?: string;
  }): Promise<ListingView[]> {
    const params = new URLSearchParams();
    if (filters.origin?.trim()) {
      params.set('origin', filters.origin.trim());
    }
    if (filters.destination?.trim()) {
      params.set('destination', filters.destination.trim());
    }
    if (filters.date?.trim()) {
      params.set('date', filters.date.trim());
    }
    const qs = params.toString();
    const path = qs ? `/api/listings/search?${qs}` : '/api/listings/search';
    const res = await this.request<{ listings: ListingView[] }>(path);
    return res.listings;
  }

  public async checkoutOrder(
    listingId: string,
    travelerDetails: { name: string; mobile: string; cnic: string },
    paymentMethod: PaymentMethod
  ): Promise<PurchaseResult> {
    return this.request<PurchaseResult>('/api/orders/checkout', {
      method: 'POST',
      body: JSON.stringify({ listingId, travelerDetails, paymentMethod }),
    });
  }

  public async completeOrder(orderId: string): Promise<PurchaseResult> {
    return this.requestAllowingFailedPurchase(
      `/api/orders/${encodeURIComponent(orderId)}/complete`,
      { method: 'POST' }
    );
  }

  public async recoverOrder(orderId: string): Promise<PurchaseResult> {
    return this.requestAllowingFailedPurchase(
      `/api/orders/${encodeURIComponent(orderId)}/recover`,
      { method: 'POST' }
    );
  }

  public async getMyOrders(): Promise<ResaleOrder[]> {
    const res = await this.request<{ orders: ResaleOrder[] }>('/api/orders/mine');
    return res.orders;
  }

  public async getOrderTicket(orderId: string): Promise<ReplacementTicketResponse> {
    return this.request<ReplacementTicketResponse>(
      `/api/orders/${encodeURIComponent(orderId)}/ticket`
    );
  }

  public async getNotifications(): Promise<NotificationItem[]> {
    const res = await this.request<{ notifications: NotificationItem[] }>('/api/notifications');
    return res.notifications;
  }

  public async markNotificationRead(notificationId: string): Promise<NotificationItem> {
    const res = await this.request<{ notification: NotificationItem }>(
      `/api/notifications/${encodeURIComponent(notificationId)}/read`,
      { method: 'PATCH' }
    );
    return res.notification;
  }

  private async requestAllowingFailedPurchase(
    path: string,
    init?: RequestInit
  ): Promise<PurchaseResult> {
    try {
      return await this.request<PurchaseResult>(path, init);
    } catch (error: unknown) {
      if (
        error instanceof ApiClientError &&
        (error.status === 402 || error.status === 422) &&
        error.payload &&
        typeof error.payload === 'object' &&
        'status' in error.payload
      ) {
        return error.payload as PurchaseResult;
      }
      throw error;
    }
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': this.userId,
          ...(init?.headers ?? {}),
        },
      });
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new ApiClientError(`Network error connecting to ${this.baseUrl}: ${detail}`, 0);
    }

    const payload = (await response.json()) as T & {
      error?: string;
      message?: string;
    };

    if (!response.ok) {
      throw new ApiClientError(
        payload.message ?? `Request failed with HTTP ${response.status}`,
        response.status,
        payload.error ?? 'ApiError',
        payload
      );
    }

    return payload;
  }
}

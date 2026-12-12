export type ListingStatus =
  | 'DRAFT'
  | 'ACTIVE'
  | 'HELD'
  | 'TRANSFER_PENDING'
  | 'SOLD'
  | 'WITHDRAWN'
  | 'EXPIRED';

export type PaymentMethod = 'JAZZCASH' | 'EASYPAISA';

export interface DemoPassenger {
  passengerId: string;
  name: string;
  mobile: string;
  cnic: string;
}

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

export interface PricingQuote {
  originalPrice: number;
  defaultResalePrice: number;
  minResalePrice: number;
  resalePrice: number;
  platformFee: number;
  sellerAmount: number;
  stepSize: number;
}

export interface VerifyOwnerResponse {
  verified: boolean;
  ticket: OperatorTicketInfo;
  quote: PricingQuote;
}

export interface ListingView {
  listingId: string;
  sellerId: string;
  ticketId: string;
  operatorId: string;
  origin: string;
  destination: string;
  departureAt: string;
  seatNo: string;
  originalPrice: number;
  resalePrice: number;
  platformFee: number;
  sellerAmount: number;
  expiresAt: string;
  status: ListingStatus;
  lockId: string | null;
  withdrawing: boolean;
  heldByBuyerId: string | null;
  holdExpiresAt: string | null;
  payoutCredited: boolean;
  remainingSeconds: number;
  holdRemainingSeconds: number;
}

export interface PaymentRecord {
  paymentId: string;
  orderId: string;
  method: PaymentMethod;
  amount: number;
  status: 'INITIATED' | 'PAID' | 'FAILED' | 'REVERSED';
}

export interface ResaleOrder {
  orderId: string;
  listingId: string;
  buyerId: string;
  travelerName: string;
  travelerMobile: string;
  travelerCnic: string;
  total: number;
  sellerPayout: number;
  status: 'CREATED' | 'PENDING' | 'CONFIRMED' | 'FAILED';
  replacementTicketId: string | null;
  replacementBoardingToken: string | null;
  failureReason: string | null;
  createdAt: string;
  listing?: ListingView;
  payment?: PaymentRecord | null;
}

export interface PurchaseResult {
  status: 'CREATED' | 'CONFIRMED' | 'FAILED' | 'PENDING';
  order: ResaleOrder;
  listing: ListingView;
  payment?: PaymentRecord | null;
  replacementTicket?: OperatorTicketInfo;
  message?: string;
}

export interface ReplacementTicketResponse {
  orderId: string;
  replacementTicketId: string;
  replacementBoardingToken: string;
  ticket: OperatorTicketInfo;
}

export interface NotificationItem {
  notificationId: string;
  passengerId: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface ReconciliationCycleResult {
  skipped: boolean;
  releasedHolds: number;
  expiredListings: number;
  reconciledTransfers: number;
}

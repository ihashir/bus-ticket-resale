/**
 * Base class for all domain and HTTP exceptions in the Marketplace API.
 */
export class MarketplaceBaseException extends Error {
  public readonly statusCode: number;
  public readonly errorCode: string;

  /**
   * @param message - Human-readable error message
   * @param statusCode - HTTP status code
   * @param errorCode - Machine-readable exception identifier
   */
  constructor(message: string, statusCode: number, errorCode: string) {
    super(message);
    this.name = errorCode;
    this.statusCode = statusCode;
    this.errorCode = errorCode;
  }
}

/**
 * Thrown when a listing is already held, withdrawn, sold, or otherwise unavailable.
 */
export class ListingUnavailableException extends MarketplaceBaseException {
  constructor(message: string) {
    super(message, 409, 'ListingUnavailableException');
  }
}

/**
 * Thrown when a listing or purchase action occurs after the operator departure cutoff.
 */
export class CutoffPassedException extends MarketplaceBaseException {
  constructor(message: string) {
    super(message, 409, 'CutoffPassedException');
  }
}

/**
 * Thrown when an invalid state transition is attempted on a Listing or ResaleOrder.
 */
export class InvalidResaleStateException extends MarketplaceBaseException {
  constructor(message: string) {
    super(message, 409, 'InvalidResaleStateException');
  }
}

/**
 * Thrown when the external bus operator rejects a transfer or times out.
 */
export class OperatorTransferException extends MarketplaceBaseException {
  constructor(message: string, statusCode = 502) {
    super(message, statusCode, 'OperatorTransferException');
  }
}

/**
 * Thrown when a seller's resale price violates the 50% floor, 90% ceiling, or Rs 50 step rule.
 */
export class InvalidPriceException extends MarketplaceBaseException {
  constructor(message: string) {
    super(message, 400, 'InvalidPriceException');
  }
}

/**
 * Thrown when the x-user-id demo session header is missing or references an unknown passenger.
 */
export class UnauthorizedException extends MarketplaceBaseException {
  constructor(message = 'Missing or invalid x-user-id session header') {
    super(message, 401, 'UnauthorizedException');
  }
}

/**
 * Thrown when request input fails validation preconditions.
 */
export class ValidationException extends MarketplaceBaseException {
  constructor(message: string) {
    super(message, 400, 'ValidationException');
  }
}

/**
 * Thrown when a requested marketplace resource cannot be found.
 */
export class NotFoundException extends MarketplaceBaseException {
  constructor(message: string) {
    super(message, 404, 'NotFoundException');
  }
}

/**
 * Base class for all domain and gateway exceptions in the Operator Simulator API.
 */
export class OperatorBaseException extends Error {
  public readonly statusCode: number;
  public readonly errorCode: string;

  /**
   * @param message - Human-readable error description
   * @param statusCode - HTTP status code to return
   * @param errorCode - Machine-readable exception class name
   */
  constructor(message: string, statusCode: number, errorCode: string) {
    super(message);
    this.name = errorCode;
    this.statusCode = statusCode;
    this.errorCode = errorCode;
  }
}

/**
 * Thrown when a ticket cannot be locked or listed (already locked, transferred, or ineligible).
 */
export class ListingUnavailableException extends OperatorBaseException {
  constructor(message: string) {
    super(message, 409, 'ListingUnavailableException');
  }
}

/**
 * Thrown when an operation is attempted after the operator's departure cutoff window.
 */
export class CutoffPassedException extends OperatorBaseException {
  constructor(message: string) {
    super(message, 409, 'CutoffPassedException');
  }
}

/**
 * Thrown when a ticket or lock is in an invalid state for the requested transition.
 */
export class InvalidResaleStateException extends OperatorBaseException {
  constructor(message: string) {
    super(message, 409, 'InvalidResaleStateException');
  }
}

/**
 * Thrown when an operator transfer is rejected (422) or experiences a simulated gateway timeout (504).
 */
export class OperatorTransferException extends OperatorBaseException {
  constructor(message: string, statusCode = 422) {
    super(message, statusCode, 'OperatorTransferException');
  }
}

/**
 * Thrown when an OTP challenge is invalid, expired, or out of attempts.
 */
export class InvalidOtpException extends OperatorBaseException {
  constructor(message: string, statusCode = 400) {
    super(message, statusCode, 'InvalidOtpException');
  }
}

/**
 * Thrown when a requested booking, ticket, lock, or transfer record does not exist.
 */
export class NotFoundException extends OperatorBaseException {
  constructor(message: string) {
    super(message, 404, 'NotFoundException');
  }
}

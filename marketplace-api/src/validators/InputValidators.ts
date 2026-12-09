import { ValidationException } from '../exceptions/MarketplaceExceptions';

const CNIC_REGEX = /^\d{5}-\d{7}-\d$/;
const MOBILE_REGEX = /^03\d{2}-\d{7}$/;
const NAME_REGEX = /^[A-Za-z][A-Za-z\s'.-]{1,79}$/;

/**
 * Validated replacement traveler identity payload.
 */
export interface ValidatedTravelerDetails {
  name: string;
  mobile: string;
  cnic: string;
}

/**
 * Shared input validators for Pakistani CNIC, Pakistani mobile numbers, and passenger names.
 */
export class InputValidators {
  /**
   * Validates a Pakistani CNIC formatted as XXXXX-XXXXXXX-X (13 digits with dashes).
   *
   * @param cnic - Raw CNIC string
   * @returns Trimmed, validated CNIC string
   */
  public static validateCnic(cnic: string): string {
    // precondition: cnic must be a non-empty string matching XXXXX-XXXXXXX-X
    if (typeof cnic !== 'string' || cnic.trim().length === 0) {
      throw new ValidationException('CNIC is required');
    }
    const normalized = cnic.trim();
    if (!CNIC_REGEX.test(normalized)) {
      throw new ValidationException('CNIC must match Pakistani format XXXXX-XXXXXXX-X');
    }
    return normalized;
  }

  /**
   * Validates a Pakistani mobile number formatted as 03XX-XXXXXXX.
   *
   * @param mobile - Raw mobile string
   * @returns Trimmed, validated mobile number
   */
  public static validateMobile(mobile: string): string {
    // precondition: mobile must be a non-empty string matching 03XX-XXXXXXX
    if (typeof mobile !== 'string' || mobile.trim().length === 0) {
      throw new ValidationException('Mobile number is required');
    }
    const normalized = mobile.trim();
    if (!MOBILE_REGEX.test(normalized)) {
      throw new ValidationException('Mobile number must match Pakistani format 03XX-XXXXXXX');
    }
    return normalized;
  }

  /**
   * Validates a passenger full name (2 to 80 alphabetic/punctuation characters).
   *
   * @param name - Raw passenger name
   * @returns Trimmed, validated passenger name
   */
  public static validatePassengerName(name: string): string {
    // precondition: name must be a non-empty string between 2 and 80 characters
    if (typeof name !== 'string' || name.trim().length === 0) {
      throw new ValidationException('Passenger name is required');
    }
    const normalized = name.trim();
    if (normalized.length < 2 || normalized.length > 80) {
      throw new ValidationException('Passenger name must be between 2 and 80 characters');
    }
    if (!NAME_REGEX.test(normalized)) {
      throw new ValidationException(
        'Passenger name must start with a letter and contain only valid name characters'
      );
    }
    return normalized;
  }

  /**
   * Validates all traveler identity fields required for resale checkout and operator transfer.
   *
   * @param details - Traveler name, mobile, and CNIC
   * @returns Normalized ValidatedTravelerDetails
   */
  public static validateTravelerDetails(details: {
    name: string;
    mobile: string;
    cnic: string;
  }): ValidatedTravelerDetails {
    // precondition: details object must be provided
    if (!details) {
      throw new ValidationException('Traveler details are required');
    }
    return {
      name: InputValidators.validatePassengerName(details.name),
      mobile: InputValidators.validateMobile(details.mobile),
      cnic: InputValidators.validateCnic(details.cnic),
    };
  }
}

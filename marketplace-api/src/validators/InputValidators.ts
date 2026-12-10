import { ValidationException } from '../exceptions/MarketplaceExceptions';

const CNIC_REGEX = /^\d{5}-\d{7}-\d$/;
const MOBILE_REGEX = /^03\d{2}-\d{7}$/;
const NAME_REGEX = /^[A-Za-z][A-Za-z\s'.-]{1,79}$/;
const MIN_PASSENGER_NAME_LENGTH = 2;
const MAX_PASSENGER_NAME_LENGTH = 80;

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
  private static validateFormattedField(
    value: string,
    pattern: RegExp,
    requiredMessage: string,
    formatMessage: string
  ): string {
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new ValidationException(requiredMessage);
    }
    const normalized = value.trim();
    if (!pattern.test(normalized)) {
      throw new ValidationException(formatMessage);
    }
    return normalized;
  }

  /**
   * Validates a Pakistani CNIC formatted as XXXXX-XXXXXXX-X (13 digits with dashes).
   *
   * @param cnic - Raw CNIC string
   * @returns Trimmed, validated CNIC string
   */
  public static validateCnic(cnic: string): string {
    // precondition: cnic must be a non-empty string matching XXXXX-XXXXXXX-X
    return InputValidators.validateFormattedField(
      cnic,
      CNIC_REGEX,
      'CNIC is required',
      'CNIC must match Pakistani format XXXXX-XXXXXXX-X'
    );
  }

  /**
   * Validates a Pakistani mobile number formatted as 03XX-XXXXXXX.
   *
   * @param mobile - Raw mobile string
   * @returns Trimmed, validated mobile number
   */
  public static validateMobile(mobile: string): string {
    // precondition: mobile must be a non-empty string matching 03XX-XXXXXXX
    return InputValidators.validateFormattedField(
      mobile,
      MOBILE_REGEX,
      'Mobile number is required',
      'Mobile number must match Pakistani format 03XX-XXXXXXX'
    );
  }

  /**
   * Validates a passenger full name (2 to 80 alphabetic/punctuation characters).
   *
   * @param name - Raw passenger name
   * @returns Trimmed, validated passenger name
   */
  public static validatePassengerName(name: string): string {
    // precondition: name must be a non-empty string within [MIN_PASSENGER_NAME_LENGTH, MAX_PASSENGER_NAME_LENGTH]
    if (typeof name !== 'string' || name.trim().length === 0) {
      throw new ValidationException('Passenger name is required');
    }
    const normalized = name.trim();
    if (
      normalized.length < MIN_PASSENGER_NAME_LENGTH ||
      normalized.length > MAX_PASSENGER_NAME_LENGTH
    ) {
      throw new ValidationException(
        `Passenger name must be between ${MIN_PASSENGER_NAME_LENGTH} and ${MAX_PASSENGER_NAME_LENGTH} characters`
      );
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

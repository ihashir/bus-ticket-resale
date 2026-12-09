import { ValidationException } from '../src/exceptions/MarketplaceExceptions';
import { InputValidators } from '../src/validators/InputValidators';

describe('InputValidators', () => {
  // CNIC: valid, invalid, and boundary cases
  it('validateCnic_validFormattedPakistaniCnic_returnsTrimmedCnic', () => {
    expect(InputValidators.validateCnic(' 61101-1111111-1 ')).toBe('61101-1111111-1');
  });

  it('validateCnic_missingDashesOrEmpty_throwsValidationException', () => {
    expect(() => InputValidators.validateCnic('')).toThrow(ValidationException);
    expect(() => InputValidators.validateCnic('6110111111111')).toThrow(ValidationException);
    expect(() => InputValidators.validateCnic('61101-1111111-A')).toThrow(ValidationException);
  });

  it('validateCnic_twelveOrFourteenDigitsBoundary_throwsValidationException', () => {
    expect(() => InputValidators.validateCnic('61101-111111-1')).toThrow(ValidationException);
    expect(() => InputValidators.validateCnic('61101-11111111-1')).toThrow(ValidationException);
  });

  // Mobile: valid, invalid, and boundary cases
  it('validateMobile_validPakistani03xxFormat_returnsTrimmedMobile', () => {
    expect(InputValidators.validateMobile(' 0300-1112233 ')).toBe('0300-1112233');
    expect(InputValidators.validateMobile('0333-7778899')).toBe('0333-7778899');
  });

  it('validateMobile_non03PrefixOrMissingDash_throwsValidationException', () => {
    expect(() => InputValidators.validateMobile('')).toThrow(ValidationException);
    expect(() => InputValidators.validateMobile('0400-1112233')).toThrow(ValidationException);
    expect(() => InputValidators.validateMobile('03001112233')).toThrow(ValidationException);
  });

  it('validateMobile_sixOrEightSubscriberDigitsBoundary_throwsValidationException', () => {
    expect(() => InputValidators.validateMobile('0300-111223')).toThrow(ValidationException);
    expect(() => InputValidators.validateMobile('0300-11122334')).toThrow(ValidationException);
  });

  // Passenger Name: valid, invalid, and boundary cases (2..80 chars)
  it('validatePassengerName_validNameBoundaries_returnsTrimmedName', () => {
    expect(InputValidators.validatePassengerName(' Ali Hassan ')).toBe('Ali Hassan');
    expect(InputValidators.validatePassengerName('Al')).toBe('Al');
    const max80 = 'A'.repeat(80);
    expect(InputValidators.validatePassengerName(max80)).toBe(max80);
  });

  it('validatePassengerName_tooShortOrTooLongBoundary_throwsValidationException', () => {
    expect(() => InputValidators.validatePassengerName('')).toThrow(ValidationException);
    expect(() => InputValidators.validatePassengerName('A')).toThrow(ValidationException);
    expect(() => InputValidators.validatePassengerName('A'.repeat(81))).toThrow(
      ValidationException
    );
  });

  it('validatePassengerName_digitsOrLeadingPunctuation_throwsValidationException', () => {
    expect(() => InputValidators.validatePassengerName('Ali 123')).toThrow(ValidationException);
    expect(() => InputValidators.validatePassengerName('-Ali')).toThrow(ValidationException);
  });

  // Combined traveler details
  it('validateTravelerDetails_allValidFields_returnsNormalizedDetails', () => {
    expect(
      InputValidators.validateTravelerDetails({
        name: ' Bilal Ahmed ',
        mobile: ' 0321-4445566 ',
        cnic: ' 61101-2222222-2 ',
      })
    ).toEqual({
      name: 'Bilal Ahmed',
      mobile: '0321-4445566',
      cnic: '61101-2222222-2',
    });
  });
});

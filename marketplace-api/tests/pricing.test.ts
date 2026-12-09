import { InvalidPriceException } from '../src/exceptions/MarketplaceExceptions';
import { PricingCalculator } from '../src/utils/pricing';

describe('PricingCalculator', () => {
  // Valid partition
  it('calculate_defaultResalePrice90Percent_returnsValidBreakdown', () => {
    const result = PricingCalculator.calculate(2000);

    expect(result).toEqual({
      originalPrice: 2000,
      defaultResalePrice: 1800,
      minResalePrice: 1000,
      resalePrice: 1800,
      platformFee: 200,
      sellerAmount: 1600,
    });
  });

  // Valid partition: Rs 50 downward steps
  it('calculate_validStepDownBy50_returnsReducedSellerPayout', () => {
    const result = PricingCalculator.calculate(2000, 1750);

    expect(result.resalePrice).toBe(1750);
    expect(result.platformFee).toBe(200);
    expect(result.sellerAmount).toBe(1550);
  });

  // Valid partition: non-50-multiple default (Rs 1,200 -> Rs 1,080 default -> Rs 1,030 step)
  it('calculate_skyways1200StepDownBy50_returnsValidBreakdown', () => {
    const result = PricingCalculator.calculate(1200, 1030);

    expect(result.defaultResalePrice).toBe(1080);
    expect(result.platformFee).toBe(120);
    expect(result.sellerAmount).toBe(910);
  });

  // Boundary value: exact 50% floor
  it('calculate_exactFiftyPercentFloorBoundary_returnsValidBreakdown', () => {
    const result = PricingCalculator.calculate(2000, 1000);

    expect(result.resalePrice).toBe(1000);
    expect(result.platformFee).toBe(200);
    expect(result.sellerAmount).toBe(800);
  });

  // Boundary value: exact 90% default cap
  it('calculate_exactNinetyPercentCapBoundary_returnsValidBreakdown', () => {
    const result = PricingCalculator.calculate(2000, 1800);

    expect(result.resalePrice).toBe(1800);
    expect(result.sellerAmount).toBe(1600);
  });

  // Boundary value: 49% (just below 50% floor)
  it('calculate_belowFiftyPercentFloor49Percent_throwsInvalidPriceException', () => {
    expect(() => PricingCalculator.calculate(2000, 980)).toThrow(InvalidPriceException);
  });

  // Boundary value: 100% face value (exceeds 90% resale cap)
  it('calculate_hundredPercentFaceValueExceededCap_throwsInvalidPriceException', () => {
    expect(() => PricingCalculator.calculate(2000, 2000)).toThrow(InvalidPriceException);
  });

  // Boundary value: 101% above face value
  it('calculate_aboveFaceValue101Percent_throwsInvalidPriceException', () => {
    expect(() => PricingCalculator.calculate(2000, 2020)).toThrow(InvalidPriceException);
  });

  // Invalid partition: non-Rs-50 step
  it('calculate_nonMultipleOf50Step_throwsInvalidPriceException', () => {
    expect(() => PricingCalculator.calculate(2000, 1725)).toThrow(InvalidPriceException);
    expect(() => PricingCalculator.calculate(1200, 1050)).toThrow(InvalidPriceException);
  });

  // Invalid partition: zero or negative original price
  it('calculate_nonPositiveOriginalPrice_throwsInvalidPriceException', () => {
    expect(() => PricingCalculator.calculate(0)).toThrow(InvalidPriceException);
    expect(() => PricingCalculator.calculate(-500)).toThrow(InvalidPriceException);
  });
});

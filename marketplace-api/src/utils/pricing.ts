import { InvalidPriceException } from '../exceptions/MarketplaceExceptions';

/**
 * Breakdown of resale pricing, platform fee, and seller payout in PKR.
 */
export interface PricingBreakdown {
  originalPrice: number;
  defaultResalePrice: number;
  minResalePrice: number;
  resalePrice: number;
  platformFee: number;
  sellerAmount: number;
}

const DEFAULT_RESALE_RATIO = 0.9;
const MIN_RESALE_RATIO = 0.5;
const PLATFORM_FEE_RATIO = 0.1;
const STEP_SIZE_PKR = 50;

/**
 * Validates and calculates P2P bus ticket resale pricing and seller payout.
 */
export class PricingCalculator {
  private static assertPositiveOriginalPrice(
    originalPrice: number,
    message = 'Original ticket price must be a positive number'
  ): void {
    // precondition: originalPrice must be a positive finite number
    if (!Number.isFinite(originalPrice) || originalPrice <= 0) {
      throw new InvalidPriceException(message);
    }
  }

  private static assertValidResalePrice(
    originalPrice: number,
    defaultResalePrice: number,
    minResalePrice: number,
    effectiveResalePrice: number
  ): void {
    // precondition: resalePrice must be a finite integer within [50% floor, 90% default cap]
    if (!Number.isFinite(effectiveResalePrice) || !Number.isInteger(effectiveResalePrice)) {
      throw new InvalidPriceException('Resale price must be a whole number in PKR');
    }
    if (effectiveResalePrice > originalPrice) {
      throw new InvalidPriceException(
        `Resale price (${effectiveResalePrice}) cannot exceed face value (${originalPrice})`
      );
    }
    if (effectiveResalePrice > defaultResalePrice) {
      throw new InvalidPriceException(
        `Resale price (${effectiveResalePrice}) cannot exceed default 90% cap (${defaultResalePrice})`
      );
    }
    if (effectiveResalePrice < minResalePrice) {
      throw new InvalidPriceException(
        `Resale price (${effectiveResalePrice}) cannot be below 50% floor (${minResalePrice})`
      );
    }
    if ((defaultResalePrice - effectiveResalePrice) % STEP_SIZE_PKR !== 0) {
      throw new InvalidPriceException(
        `Resale price must step down from ${defaultResalePrice} in Rs ${STEP_SIZE_PKR} increments`
      );
    }
  }

  /**
   * Computes the default 90% resale price cap from the original ticket face value.
   *
   * @param originalPrice - Original ticket paidAmount in PKR
   * @returns Default maximum resale price (90% of originalPrice)
   */
  public static computeDefaultPrice(originalPrice: number): number {
    PricingCalculator.assertPositiveOriginalPrice(originalPrice);
    return Math.round(originalPrice * DEFAULT_RESALE_RATIO);
  }

  /**
   * Computes the 50% minimum resale floor price.
   *
   * @param originalPrice - Original ticket paidAmount in PKR
   * @returns Minimum permitted resale price (50% of originalPrice)
   */
  public static computeFloorPrice(originalPrice: number): number {
    PricingCalculator.assertPositiveOriginalPrice(originalPrice);
    return Math.ceil(originalPrice * MIN_RESALE_RATIO);
  }

  /**
   * Computes the fixed 10% platform fee based on original ticket price.
   *
   * @param originalPrice - Original ticket paidAmount in PKR
   * @returns Platform service fee in PKR
   */
  public static computePlatformFee(originalPrice: number): number {
    PricingCalculator.assertPositiveOriginalPrice(originalPrice);
    const fee = Math.round(originalPrice * PLATFORM_FEE_RATIO);
    // postcondition: platform fee must be positive for any positive ticket price
    if (fee <= 0) {
      throw new InvalidPriceException('Computed platform fee must be positive');
    }
    return fee;
  }

  /**
   * Validates resale price bounds/steps and calculates seller payout breakdown.
   *
   * @param originalPrice - Original ticket face value in PKR
   * @param resalePrice - Optional seller-selected resale price (defaults to 90% cap)
   * @returns Verified PricingBreakdown with fee and seller payout
   */
  public static calculate(originalPrice: number, resalePrice?: number): PricingBreakdown {
    PricingCalculator.assertPositiveOriginalPrice(
      originalPrice,
      'Original ticket price must be greater than zero'
    );

    const defaultResalePrice = PricingCalculator.computeDefaultPrice(originalPrice);
    const minResalePrice = PricingCalculator.computeFloorPrice(originalPrice);
    const platformFee = PricingCalculator.computePlatformFee(originalPrice);
    const effectiveResalePrice = resalePrice ?? defaultResalePrice;

    PricingCalculator.assertValidResalePrice(
      originalPrice,
      defaultResalePrice,
      minResalePrice,
      effectiveResalePrice
    );

    const sellerAmount = effectiveResalePrice - platformFee;

    // postcondition: sellerAmount equals resalePrice minus platformFee
    if (sellerAmount !== effectiveResalePrice - platformFee) {
      throw new InvalidPriceException('Seller payout postcondition failed');
    }
    // invariant: seller payout and platform fee remain strictly positive
    if (sellerAmount <= 0 || platformFee <= 0) {
      throw new InvalidPriceException('Seller payout must remain strictly positive');
    }

    return {
      originalPrice,
      defaultResalePrice,
      minResalePrice,
      resalePrice: effectiveResalePrice,
      platformFee,
      sellerAmount,
    };
  }
}

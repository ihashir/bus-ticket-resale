/**
 * Represents a passenger account in the Marketplace domain.
 * Can act as both Seller and Buyer via the mobile role switcher.
 */
export class Passenger {
  public readonly passengerId: string;
  public readonly name: string;
  public readonly mobile: string;
  public readonly cnic: string;

  constructor(passengerId: string, name: string, mobile: string, cnic: string) {
    this.passengerId = passengerId;
    this.name = name;
    this.mobile = mobile;
    this.cnic = cnic;
  }

  /**
   * Returns the passenger's registered mobile number.
   */
  public getMobile(): string {
    return this.mobile;
  }
}

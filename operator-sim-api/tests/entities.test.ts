import {
  Operator,
  OTPChallenge,
  Ticket,
  Trip,
  hashOtpCode,
} from '../src/entities/OperatorEntities';

describe('Operator Simulator domain entities', () => {
  it('computes operator cutoff window accurately', () => {
    const operator = new Operator('OP-DW', 'Daewoo Express', 15);
    const departure = new Date('2026-12-09T18:00:00.000Z');
    const cutoff = operator.getCutoff(departure);

    expect(cutoff.toISOString()).toBe('2026-12-09T17:45:00.000Z');
  });

  it('returns scheduled departure from Trip.getDeparture()', () => {
    const departure = new Date('2026-12-09T18:00:00.000Z');
    const trip = new Trip('TRP-1', 'OP-DW', 'ISB', 'LHR', departure);
    expect(trip.getDeparture()).toEqual(departure);
  });

  it('enforces Ticket.isResellable and markTransferred', () => {
    const now = new Date('2026-12-09T12:00:00.000Z');
    const ticket = new Ticket({
      ticketId: 'TKT-1',
      tripId: 'TRP-1',
      bookingRef: 'DW-1001',
      passengerName: 'Ali Hassan',
      registeredMobile: '0300-1112233',
      cnic: '61101-1111111-1',
      seatNo: '12A',
      paidAmount: 2000,
      boardingToken: 'QR-1',
      status: 'CONFIRMED',
      lockId: null,
      isResaleEligible: true,
      sourceOrderId: null,
      simBehavior: 'NORMAL',
      timeoutTriggered: false,
      cutoffAt: new Date('2026-12-09T17:45:00.000Z'),
    });

    expect(ticket.isResellable(now)).toBe(true);
    expect(ticket.isResellable(new Date('2026-12-09T17:45:00.000Z'))).toBe(false);

    ticket.markTransferred();
    expect(ticket.status).toBe('TRANSFERRED');
    expect(ticket.lockId).toBeNull();
    expect(ticket.isResellable(now)).toBe(false);
  });

  it('validates OTPChallenge attempts and expiry', () => {
    const now = new Date('2026-12-09T12:00:00.000Z');
    const challenge = new OTPChallenge({
      challengeId: 'OTP-1',
      ticketId: 'TKT-1',
      codeHash: hashOtpCode('123456'),
      expiresAt: new Date('2026-12-09T12:05:00.000Z'),
      attemptsLeft: 3,
      verified: false,
    });

    expect(challenge.check('000000', now)).toBe(false);
    expect(challenge.attemptsLeft).toBe(2);
    expect(challenge.check('123456', new Date('2026-12-09T12:06:00.000Z'))).toBe(false);
    expect(challenge.check('123456', now)).toBe(true);
    expect(challenge.verified).toBe(true);
  });
});

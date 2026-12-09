import {
  CutoffPassedException,
  InvalidPriceException,
  ListingUnavailableException,
  OperatorTransferException,
  ValidationException,
} from '../src/exceptions/MarketplaceExceptions';
import { OperatorGatewayFactory } from '../src/factories/OperatorGatewayFactory';
import { PaymentStrategyFactory } from '../src/factories/PaymentStrategyFactory';
import {
  EasyPaisaStrategy,
  JazzCashStrategy,
  PaymentGateway,
} from '../src/gateways/PaymentGateway';
import { HttpFetch, SimulatedOperatorGateway } from '../src/gateways/SimulatedOperatorGateway';

function makeMockResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

describe('Design Patterns: Factory, Strategy, and Adapter', () => {
  // Factory: OperatorGatewayFactory
  it('OperatorGatewayFactory_supportedOperatorIds_returnsSimulatedOperatorGateway', () => {
    for (const opId of ['OP-DW', 'OP-FM', 'OP-SW']) {
      const gateway = OperatorGatewayFactory.create(opId, 'https://operator.test');
      expect(gateway).toBeInstanceOf(SimulatedOperatorGateway);
    }
  });

  it('OperatorGatewayFactory_unknownOperatorId_throwsValidationException', () => {
    expect(() => OperatorGatewayFactory.create('OP-UNKNOWN')).toThrow(ValidationException);
  });

  // Factory: PaymentStrategyFactory
  it('PaymentStrategyFactory_validMethods_returnsMatchingStrategy', () => {
    expect(PaymentStrategyFactory.create('JAZZCASH')).toBeInstanceOf(JazzCashStrategy);
    expect(PaymentStrategyFactory.create('EASYPAISA')).toBeInstanceOf(EasyPaisaStrategy);
  });

  it('PaymentStrategyFactory_unsupportedMethod_throwsValidationException', () => {
    expect(() => PaymentStrategyFactory.create('BITCOIN')).toThrow(ValidationException);
  });

  // Strategy: PaymentGateway with JazzCash & EasyPaisa
  it('PaymentGateway_jazzCashValidAmount_returnsPaidStatus', async () => {
    const gateway = new PaymentGateway();
    const result = await gateway.charge('ORD-1001', 1800, 'JAZZCASH');

    expect(result.status).toBe('PAID');
    expect(result.method).toBe('JAZZCASH');
    expect(result.amount).toBe(1800);
    expect(result.transactionRef).toMatch(/^JC-/);
  });

  it('PaymentGateway_easyPaisaCharge_returnsSimulatedDecline', async () => {
    const gateway = new PaymentGateway();
    const result = await gateway.charge('ORD-2002', 2250, 'EASYPAISA');

    expect(result.status).toBe('FAILED');
    expect(result.method).toBe('EASYPAISA');
    expect(result.reason).toBeTruthy();
  });

  it('PaymentGateway_reversePaidOrder_returnsReversedStatus', async () => {
    const gateway = new PaymentGateway();
    const result = await gateway.reverse('ORD-5005', 5400, 'JAZZCASH');

    expect(result.status).toBe('REVERSED');
    expect(result.orderId).toBe('ORD-5005');
  });

  // Boundary values: zero and negative payment amount
  it('PaymentGateway_zeroOrNegativeAmount_throwsInvalidPriceException', async () => {
    const gateway = new PaymentGateway();
    await expect(gateway.charge('ORD-0', 0, 'JAZZCASH')).rejects.toThrow(InvalidPriceException);
    await expect(gateway.charge('ORD-NEG', -100, 'JAZZCASH')).rejects.toThrow(
      InvalidPriceException
    );
  });

  // Adapter: SimulatedOperatorGateway
  it('SimulatedOperatorGateway_requestAndVerifyOtp_mapsHttpPayloadsCleanly', async () => {
    const mockFetch: HttpFetch = jest.fn(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/otp/request')) {
        return makeMockResponse(201, {
          challengeId: 'OTP-1',
          ticketId: 'TKT-DW-1001',
          bookingRef: 'DW-1001',
          registeredMobile: '0300-1112233',
          maskedMobile: '0300-***2233',
          simulatedSmsOtp: '654321',
          expiresAt: '2026-12-09T12:05:00.000Z',
        });
      }
      return makeMockResponse(200, {
        verified: true,
        ticket: { ticketId: 'TKT-DW-1001', bookingRef: 'DW-1001' },
      });
    });

    const gateway = OperatorGatewayFactory.create('OP-DW', 'https://operator.test', mockFetch);
    const otp = await gateway.requestOTP('DW-1001', 'OP-DW');
    expect(otp.challengeId).toBe('OTP-1');

    const verified = await gateway.verifyOTP('OTP-1', '654321');
    expect(verified.verified).toBe(true);
    expect(verified.ticket.ticketId).toBe('TKT-DW-1001');
  });

  it('SimulatedOperatorGateway_lockTicketErrors_mapsOperatorExceptions', async () => {
    const cutoffFetch: HttpFetch = jest.fn(async () =>
      makeMockResponse(409, {
        error: 'CutoffPassedException',
        message: 'Departure cutoff passed',
      })
    );
    const cutoffGateway = new SimulatedOperatorGateway('https://operator.test', cutoffFetch);
    await expect(cutoffGateway.lockTicket('TKT-SW-3003')).rejects.toThrow(CutoffPassedException);

    const unavailableFetch: HttpFetch = jest.fn(async () =>
      makeMockResponse(409, {
        error: 'ListingUnavailableException',
        message: 'Already locked',
      })
    );
    const unavailableGateway = new SimulatedOperatorGateway(
      'https://operator.test',
      unavailableFetch
    );
    await expect(unavailableGateway.lockTicket('TKT-DW-4004')).rejects.toThrow(
      ListingUnavailableException
    );
  });

  it('SimulatedOperatorGateway_transferTimeout504_throwsOperatorTransferException', async () => {
    const timeoutFetch: HttpFetch = jest.fn(async () =>
      makeMockResponse(504, {
        error: 'OperatorTransferException',
        message: 'Gateway timeout after swap',
      })
    );
    const gateway = new SimulatedOperatorGateway('https://operator.test', timeoutFetch);

    await expect(
      gateway.transfer(
        'LOCK-6006',
        { name: 'Bilal Ahmed', mobile: '0321-4445566', cnic: '61101-2222222-2' },
        'ORD-6006'
      )
    ).rejects.toThrow(OperatorTransferException);
  });

  it('SimulatedOperatorGateway_releaseLockAndGetTransfer_parsesResponses', async () => {
    const mockFetch: HttpFetch = jest.fn(async (input) => {
      const url = String(input);
      if (url.includes('/release')) {
        return makeMockResponse(200, {
          released: true,
          ticketId: 'TKT-FM-2002',
          status: 'CONFIRMED',
        });
      }
      return makeMockResponse(200, {
        status: 'CONFIRMED',
        replacementTicket: {
          ticketId: 'TKT-REP-1',
          bookingRef: 'DW-6006-R12',
          isResaleEligible: false,
        },
      });
    });

    const gateway = new SimulatedOperatorGateway('https://operator.test', mockFetch);
    const released = await gateway.releaseLock('LOCK-2002');
    expect(released.released).toBe(true);

    const recovered = await gateway.getTransfer('ORD-6006');
    expect(recovered.status).toBe('CONFIRMED');
    expect(recovered.replacementTicket.ticketId).toBe('TKT-REP-1');
  });
});

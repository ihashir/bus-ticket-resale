# Testing & Quality Assurance

This document explains how we test the three packages in this repository, what our automated test suites cover, and how to run a quick manual demo check before presenting.

## Automated Test Suites

### `marketplace-api` (`9` test suites, `75` tests)

| Test File | What It Checks |
| --- | --- |
| `tests/pricing.test.ts` | Valid, invalid, and boundary prices (50% floor, 90% cap, Rs 50 downward steps, 10% fee, and payout math) |
| `tests/listingState.test.ts` | All 7 states (`DRAFT`, `ACTIVE`, `HELD`, `TRANSFER_PENDING`, `SOLD`, `WITHDRAWN`, `EXPIRED`) and illegal transitions |
| `tests/patterns.test.ts` | `OperatorGatewayFactory`, `SimulatedOperatorGateway` HTTP errors, `JazzCashStrategy`, `EasyPaisaStrategy`, and `PaymentStrategyFactory` |
| `tests/validators.test.ts` | `InputValidators` valid, invalid, and boundary checks for CNIC (`XXXXX-XXXXXXX-X`), mobile (`03XX-XXXXXXX`), and names |
| `tests/notifications.test.ts` | `NotificationService` Observer persistence, `GET /api/notifications`, and ownership checks on `PATCH /api/notifications/:id/read` |
| `tests/foundation.test.ts` | `GET /api/demo-users`, `x-user-id` session middleware (`401` handling), and HTTP mapping for custom exceptions |
| `tests/controllers.test.ts` | `ListingController` & `PurchaseController` integration flows (OTP, quote, publish, withdraw, search, decline, rejection, `504` recovery) |
| `tests/workerAndConcurrency.test.ts` | `ExpiryReconciliationWorker` hold/cutoff expiry, `504` transfer recovery, and `Promise.all` race tests via `async-mutex` |
| `tests/e2eLifecycle.test.ts` | End-to-end HTTP lifecycle from Express routes through Prisma SQLite and real `SimulatedOperatorGateway` calls against a local HTTP operator stub |

### `operator-sim-api` (`2` test suites, `14` tests)

| Test File | What It Checks |
| --- | --- |
| `tests/entities.test.ts` | `OperatorTicket` eligibility, cutoff check, lock, release, and seat transfer state checks |
| `tests/operator.test.ts` | All 6 seeded bookings (`DW-1001` to `DW-6006`), OTP failure/expiry, mutex double-lock rejection, `REJECT_TRANSFER`, and `TIMEOUT_ONCE` |

## Latest Test Counts & Coverage

| Package | Test Suites | Passing Tests | Line Coverage | Notes |
| --- | --- | --- | --- | --- |
| `marketplace-api` | `9 / 9` | `75 / 75` | `86.22%` | Measured via `npx jest --coverage --runInBand` |
| `operator-sim-api` | `2 / 2` | `14 / 14` | `90.00%` | Measured via `npx jest --coverage --runInBand` |
| `mobile-app` | — | — | — | Verified with `npx tsc --noEmit`, `npm run lint`, and `npx expo-doctor@latest` |

## Static Analysis & CI Gate

- **TypeScript (`tsc --noEmit`):** `0` errors across `marketplace-api`, `operator-sim-api`, and `mobile-app`.
- **ESLint (`eslint` + `eslint-plugin-sonarjs`):** `0` errors and `0` warnings across both APIs (`no-console: error` enforced, Winston used for logging).
- **Code Duplication (`npx --yes jscpd src/` in `marketplace-api`):** `0` clones found (`0.00%` duplicated lines across `27` TypeScript files / `3,602` lines).
- **GitHub Actions (`.github/workflows/build.yml`):** Runs `npm ci`, `typecheck`, `lint`, and `jest --coverage` for `marketplace-api` and `operator-sim-api`, plus `npm ci` and `npx tsc --noEmit` for `mobile-app` on every push and pull request.

## 5-Step Manual Demo Checklist

1. **Start & Seed Services:** Launch `operator-sim-api` (`4001`), `marketplace-api` (`4000`), and `mobile-app` (Expo Web `8081` or Expo Go on your phone using your PC's IPv4 in the **Demo** tab).
2. **List a Ticket (UC1):** Staying on `P-001` (Ali Hassan), go to **Sell**, pick `DW-1001`, tap **Start Listing Verification**, read the OTP from the yellow SMS banner, tap **Verify Owner**, step the price down by Rs 50 (`1800 -> 1750`), and tap **Publish Listing**.
3. **Buy & Boarding Pass (UC2):** Switch to `P-002` (Bilal Ahmed) in the **Demo** tab, open **Buy**, filter by `Islamabad (ISB)` -> `Lahore (LHR)`, tap **Buy Resale Ticket**, select **JazzCash**, tap **Reserve & Pay**, and confirm the replacement boarding pass opens.
4. **Test Cutoff & Timeout Recovery:** In **Sell** (`P-001`), try `SW-3003` to confirm the 15-minute cutoff blocks listing. Then list `DW-6006`, try **EasyPaisa** as `P-002` (releases hold back to `ACTIVE`), then pay with **JazzCash** to hit the simulated `504` timeout and settle it with **Reconcile / Recover Order** (or **Trigger Reconcile Worker** on the **Demo** tab).
5. **Check Notifications:** Open the **Alerts** tab for both `P-001` and `P-002` to verify Observer alerts appear with unread indicators and can be tapped to mark read.

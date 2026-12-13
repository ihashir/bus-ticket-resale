# P2P Bus Ticket Resale System (Pakistan)

This is our SE 321 Software Construction & Development project. It lets a bus passenger who cannot travel verify their ticket with OTP and list the seat at 50% to 90% of the original price before the 15-minute departure cutoff. Another passenger can search active seats, pay through a wallet, and get a replacement boarding pass while the external bus operator cancels the seller's original ticket.

## Project Structure

| Folder | Role | Runtime / Port |
| --- | --- | --- |
| `marketplace-api/` | Main backend (REST API, pricing rules, 7-state machine, worker, Prisma/SQLite) | Port `4000` |
| `mobile-app/` | React Native + Expo SDK 58 app (`Buy`, `Sell`, `Alerts`, `Demo` tabs) | Expo Web (`8081`) / Expo Go |
| `docs/` | Project documentation ([PRD.md](docs/PRD.md) and [TESTING_AND_QA.md](docs/TESTING_AND_QA.md)) | Docs |
| `.github/workflows/` | GitHub Actions workflow (`build.yml`) running tests, lint, and typechecks | CI |

The mobile app only talks to `marketplace-api` (`4000`). On the backend, `marketplace-api` sends HTTP requests to the external bus operator API so the mobile app never locks or swaps operator seats directly.

## Design Patterns Used

| Pattern | Where It Lives | Why We Used It |
| --- | --- | --- |
| Factory | `OperatorGatewayFactory.ts` & `PaymentStrategyFactory.ts` | Creates the right operator gateway or payment strategy from the ID passed at runtime |
| Adapter | `OperatorGateway` & `SimulatedOperatorGateway.ts` | Hides the external bus operator HTTP endpoints behind one gateway interface |
| State | `Listing` & `ListingStates.ts` (`DRAFT`, `ACTIVE`, `HELD`, `TRANSFER_PENDING`, `SOLD`, `WITHDRAWN`, `EXPIRED`) | Separates all 7 listing states and allowed transitions instead of using one giant `if/else` |
| Strategy | `PaymentGateway.ts` (`JazzCashStrategy`, `EasyPaisaStrategy`) | Lets checkout switch between JazzCash (success) and EasyPaisa (simulated decline) |
| Observer | `ListingObserver` & `NotificationService.ts` | Saves buyer and seller alerts to `marketplace.db` automatically when listing events happen |

## External Bus Operator API (Contract)

`marketplace-api` connects to the live external bus operator API hosted at `https://bus-operator-sim-api.onrender.com` (configured via `OPERATOR_SIM_URL`) through `SimulatedOperatorGateway`:

| Method & Path | Purpose | Returns / Key Error Codes |
| --- | --- | --- |
| `POST /api/otp/request` | Start seller ownership verification by booking reference | `201` challenge + simulated OTP, `400` missing ref, `404` booking not found |
| `POST /api/otp/verify` | Verify seller OTP and load authoritative ticket data | `200` `{ verified, ticket }`, `401` wrong OTP, `404`/`410` invalid or expired challenge |
| `GET /api/tickets/:ticketId` | Fetch authoritative ticket state and departure cutoff | `200` `{ ticket }`, `404` unknown ticket |
| `POST /api/tickets/:ticketId/lock` | Place an exclusive resale lock before listing goes active | `200` `{ lockId, ticketId, status }`, `409` past cutoff or non-resellable |
| `POST /api/locks/:lockId/release` | Release an active resale lock on withdrawal or expiry | `200` `{ released, ticketId, status }`, `504` operator timeout |
| `POST /api/transfers` | Execute atomic seat swap and issue replacement ticket | `200` `{ status, replacementTicket }`, `409` lock conflict, `422` rejected, `504` timeout |
| `GET /api/transfers/:orderId` | Reconcile a timed-out `504` seat transfer by order ID | `200` `{ status, replacementTicket }`, `422` rejected/missing, `504` timeout |

## How to Run

`marketplace-api` already points to the hosted external operator API (`OPERATOR_SIM_URL="https://bus-operator-sim-api.onrender.com"`), so you only need to start `marketplace-api` and `mobile-app`:

### 1. Marketplace API (`marketplace-api/`, port `4000`)
```powershell
cd marketplace-api
npm install
npm run prisma:push
npm run prisma:seed
npm run dev
```

### 2. Mobile App (`mobile-app/`)
```powershell
cd mobile-app
npm install
```
- **Expo Web (browser at `http://localhost:8081`):** `npm run web`
- **Expo Go on Phone (SDK 58):** Run `npm start`, run `ipconfig` to check your PC's Wi-Fi IPv4 address, scan the QR code, then open the **Demo** tab inside the app to set `http://<YOUR_PC_IPV4>:4000` and tap **Save URL & Check Health**.

## Seeded Demo Accounts (`marketplace.db`)

| Passenger ID | Name | Mobile | CNIC | Typical Use |
| --- | --- | --- | --- | --- |
| `P-001` | Ali Hassan | `0300-1112233` | `61101-1111111-1` | Ticket Seller |
| `P-002` | Bilal Ahmed | `0321-4445566` | `61101-2222222-2` | Ticket Buyer 1 |
| `P-003` | Ayesha Khan | `0333-7778899` | `61101-3333333-3` | Ticket Buyer 2 |

## Sample Operator Booking References (For Testing)

| Ref | Operator | Route | Face Value | Behavior in Demo |
| --- | --- | --- | --- | --- |
| `DW-1001` | Daewoo Express (`OP-DW`) | `ISB -> LHR` | Rs 2,000 | Happy path resale & JazzCash purchase |
| `FM-2002` | Faisal Movers (`OP-FM`) | `RWP -> MUX` | Rs 2,500 | Withdraw listing or test EasyPaisa decline |
| `SW-3003` | Skyways (`OP-SW`) | `ISB -> PEW` | Rs 1,200 | Fails 15-minute departure cutoff (`+10m`) |
| `DW-4004` | Daewoo Express (`OP-DW`) | `LHR -> ISB` | Rs 2,000 | Rejected as non-resellable |
| `FM-5005` | Faisal Movers (`OP-FM`) | `ISB -> KHI` | Rs 6,000 | Operator rejects transfer -> auto-refund |
| `DW-6006` | Daewoo Express (`OP-DW`) | `ISB -> FSD` | Rs 1,800 | Simulated `504` timeout -> recovers via worker |

## Testing Summary

- **`marketplace-api`:** `9` test suites, `75` passing tests, `86.22%` line coverage, `0` TypeScript errors, `0` ESLint errors/warnings, and `0` `jscpd` duplicated code clones.
- **`mobile-app`:** `npx tsc --noEmit` passes with `0` errors.

See [docs/TESTING_AND_QA.md](docs/TESTING_AND_QA.md) for the test suite breakdown and manual demo checklist.

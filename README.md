# P2P Bus Ticket Resale System (Pakistan)

This is our SE 321 Software Construction & Development project. It lets a bus passenger who cannot travel verify their ticket through OTP and resell the seat at 50% to 90% of the face value before the 15-minute departure cutoff. Another passenger can search active seats, pay through a wallet, and receive a replacement boarding pass while the seller's original ticket is cancelled by the bus operator.

## Monorepo Structure

| Folder | Role | Port / Runtime |
| --- | --- | --- |
| `marketplace-api/` | Main backend (REST routes, pricing, state machine, worker, Prisma/SQLite) | Port `4000` |
| `operator-sim-api/` | Simulated bus operator API (seat locks, OTP, atomic transfers, Prisma/SQLite) | Port `4001` |
| `mobile-app/` | React Native + Expo SDK 58 app (`Buy`, `Sell`, `Alerts`, `Demo` tabs) | Expo Web (`8081`) / Expo Go |
| `docs/` | Project documents ([PRD.md](docs/PRD.md) and [TESTING_AND_QA.md](docs/TESTING_AND_QA.md)) | Docs |
| `.github/workflows/` | GitHub Actions pipeline (`build.yml`) checking backend tests and mobile types | CI |

The phone app only talks to `marketplace-api` (`4000`). On the backend, `marketplace-api` connects directly to `operator-sim-api` on `localhost:4001` so clients never lock or swap operator seats on their own.

## Design Patterns Used

| Pattern | Where It Lives | Why We Used It |
| --- | --- | --- |
| State | `Listing` & `ListingStates.ts` (`DRAFT`, `ACTIVE`, `HELD`, `TRANSFER_PENDING`, `SOLD`, `WITHDRAWN`, `EXPIRED`) | Keeps all 7 ticket states and allowed transitions separate instead of one big `if/else` block |
| Adapter | `OperatorGateway` & `SimulatedOperatorGateway.ts` | Hides the operator simulator REST endpoints behind one shared gateway interface |
| Strategy | `PaymentGateway.ts` (`JazzCashStrategy`, `EasyPaisaStrategy`) | Lets checkout switch between JazzCash (success) and EasyPaisa (simulated decline) cleanly |
| Factory | `OperatorGatewayFactory.ts` & `PaymentStrategyFactory.ts` | Picks the right operator gateway or payment strategy from the ID passed at runtime |
| Observer | `ListingObserver` & `NotificationService.ts` | Automatically saves buyer and seller alerts to `marketplace.db` when listing events fire |

## How to Run All 3 Services

Open 3 separate PowerShell terminals from the repo root.

### Terminal 1 — Operator Simulator API (port `4001`)
```powershell
cd operator-sim-api
npm install
npm run prisma:push
npm run prisma:seed
npm run dev
```

### Terminal 2 — Marketplace API (port `4000`)
```powershell
cd marketplace-api
npm install
npm run prisma:push
npm run prisma:seed
npm run dev
```

### Terminal 3 — Mobile App (`mobile-app/`)
First install dependencies:
```powershell
cd mobile-app
npm install
```
- **To run in browser (Expo Web at `http://localhost:8081`):**
  ```powershell
  npm run web
  ```
- **To run on your phone with Expo Go (SDK 58):**
  ```powershell
  npm start
  ```
  Run `ipconfig` to find your PC's Wi-Fi IPv4 address, scan the QR code in Expo Go, open the **Demo** tab, set the API URL to `http://<YOUR_PC_IPV4>:4000`, and tap **Save URL & Check Health**.

## Seeded Demo Accounts (`marketplace.db`)

| Passenger ID | Name | Mobile | CNIC | Typical Use |
| --- | --- | --- | --- | --- |
| `P-001` | Ali Hassan | `0300-1112233` | `61101-1111111-1` | Ticket Seller |
| `P-002` | Bilal Ahmed | `0321-4445566` | `61101-2222222-2` | Ticket Buyer 1 |
| `P-003` | Ayesha Khan | `0333-7778899` | `61101-3333333-3` | Ticket Buyer 2 |

## Sample Operator Bookings (`operator.db`)

| Ref | Operator | Route | Face Value | Behavior in Demo |
| --- | --- | --- | --- | --- |
| `DW-1001` | Daewoo Express (`OP-DW`) | `ISB -> LHR` | Rs 2,000 | Happy path resale & JazzCash purchase |
| `FM-2002` | Faisal Movers (`OP-FM`) | `RWP -> MUX` | Rs 2,500 | Withdraw listing or test EasyPaisa decline |
| `SW-3003` | Skyways (`OP-SW`) | `ISB -> PEW` | Rs 1,200 | Fails 15-minute departure cutoff (`+10m`) |
| `DW-4004` | Daewoo Express (`OP-DW`) | `LHR -> ISB` | Rs 2,000 | Rejected as non-resellable |
| `FM-5005` | Faisal Movers (`OP-FM`) | `ISB -> KHI` | Rs 6,000 | Operator rejects transfer -> auto-refund |
| `DW-6006` | Daewoo Express (`OP-DW`) | `ISB -> FSD` | Rs 1,800 | Simulated `504` timeout -> recovers via worker |

# Product Requirements Document (PRD)

## Peer-to-Peer Bus Ticket Resale System (Pakistan)

**Version:** 1.1 (Demo Accounts Edition)  
**Target Platform:** Mobile App (React Native + Expo) with Dual Node.js/TypeScript Backend Services  
**Architecture:** Modern Layered + Ports & Adapters (strictly preserving Assignment 2 UML class & method names)

---

## 1. Executive Summary & Product Vision

This application is a **peer-to-peer (P2P) bus ticket resale platform for Pakistan**. It replaces risky, informal screenshot-based ticket resales with a verified, operator-backed transfer workflow.

* A passenger who cannot travel lists an existing bus ticket at a discounted rate.
* Rather than uploading screenshots, the marketplace communicates with an isolated **Simulated Bus Operator API** to verify ticket ownership via OTP, place an exclusive resale lock on the ticket, and execute an atomic passenger transfer upon sale.
* When a sale completes, the operator keeps the same trip and seat, replaces the passenger details (**Name, CNIC, Mobile**), permanently invalidates the original boarding QR token, and issues a brand-new replacement ticket and QR code to the buyer.
* The seller's payout is credited **only after** both payment and operator transfer succeed. Unsold or withdrawn listings release the operator lock without cancelling the original booking.

---

## 2. Tech Stack & Repository Structure

### 2.1 Technology Stack

| Layer | Technology | Notes |
| :--- | :--- | :--- |
| **Mobile App** | **React Native + Expo (TypeScript)** + **Expo Router** | Managed workflow for fast device/emulator testing. |
| **Styling** | **NativeWind (Tailwind CSS)** | Consistent design tokens and responsive mobile layouts. |
| **QR & Camera** | `expo-camera`, `react-native-qrcode-svg` | Camera QR scanning and replacement QR pass rendering. |
| **Backend Services** | **Node.js + Express + TypeScript** (2 isolated services) | `marketplace-api` (port `4000`) & `operator-sim-api` (port `4001`). |
| **Databases** | **2 Separate SQLite DBs via Prisma ORM** | `marketplace.db` & `operator.db` enforcing strict data ownership. |
| **Session Handling** | **Pre-Seeded Demo Accounts + `x-user-id` Header** | Matches `MarketplaceUI.sessionUserId`; zero external auth dependencies. |
| **Concurrency** | `async-mutex` + SQLite ACID Transactions + Background Worker | Prevents double-buys, withdraw/buy races, and handles hold/cutoff expiry. |
| **Logging** | **`winston`** (`INFO`, `WARN`, `ERROR`) | Structured logging; **zero `console.log()`** in application code. |
| **Testing & QA** | **Jest + Supertest**, **ESLint + `eslint-plugin-sonarjs`**, **`jscpd`**, **TypeDoc** | 70%+ core line coverage, static analysis, and HTML API docs. |
| **CI Pipeline** | **GitHub Actions** (`.github/workflows/build.yml`) | Runs typecheck, lint, tests, and coverage gate on every push/PR. |

### 2.2 Monorepo Folder Structure

```text
project-root/
├── .github/workflows/build.yml     # CI pipeline (build, lint, test, 70% coverage gate)
├── backend/
│   ├── marketplace-api/            # Port 4000 (Marketplace DB & business logic)
│   │   ├── prisma/schema.prisma    # marketplace.db
│   │   ├── prisma/seed.ts          # Seeds the 3 demo Passenger accounts
│   │   ├── src/
│   │   │   ├── entities/           # Passenger, Listing, ResaleOrder, Payment
│   │   │   ├── controllers/        # ListingController, PurchaseController, NotificationService
│   │   │   ├── gateways/           # OperatorGateway (abstract), SimulatedOperatorGateway, PaymentGateway
│   │   │   ├── factories/          # OperatorGatewayFactory, PaymentStrategyFactory
│   │   │   ├── exceptions/         # Custom Error subclasses
│   │   │   ├── middleware/         # DemoSessionMiddleware (validates x-user-id)
│   │   │   ├── workers/            # Expiry & Transfer Reconciliation Worker
│   │   │   ├── routes/             # Express REST routes
│   │   │   └── utils/              # winston logger, invariants/assertions, validators
│   │   └── tests/                  # Jest + Supertest suite mirroring src/
│   └── operator-sim-api/           # Port 4001 (Authoritative Operator Simulator DB)
│       ├── prisma/schema.prisma    # operator.db
│       ├── prisma/seed.ts          # Seeds the 6 test bookings
│       └── src/                    # Operator, Trip, Ticket, OTPChallenge endpoints & atomic transfer logic
└── mobile/                         # Expo React Native App (NativeWind + Expo Router)
    └── src/
        ├── app/                    # DemoAccountPicker + Buyer/Seller tabbed screens
        ├── components/             # BoardingPassCard, RoleSwitcher, AccountSwitchModal, SimulatedSmsBanner, QrScanner
        ├── context/                # SessionContext (sessionUserId), RoleContext (Buyer/Seller), NotificationObserver
        └── services/               # Typed REST API client (attaches x-user-id header)
```

---

## 3. Domain Model & UML Class Alignment

> **CRITICAL CONSTRAINT:** Preserve the exact class and method names from the Assignment 2 UML model across `marketplace-api` and `operator-sim-api`.

### 3.1 Operator Simulator Entities (`operator.db` — Authoritative)

* **`Operator`**: `operatorId`, `name`, `cutoffMinutes` (default `15`). Method: `getCutoff(departureAt: Date): Date`.
* **`Trip`**: `tripId`, `operatorId`, `origin`, `destination`, `departureAt`. Method: `getDeparture(): Date`.
* **`Ticket`**: `ticketId`, `tripId`, `bookingRef`, `passengerName`, `registeredMobile`, `cnic`, `seatNo`, `paidAmount`, `boardingToken`, `status` (`CONFIRMED | LOCKED | TRANSFERRED | USED | CANCELLED`), `lockId?`, `isResaleEligible` (boolean, default `true`; `false` on replacement tickets), `sourceOrderId?` (unique, for transfer idempotency), `simBehavior` (`NORMAL | REJECT_TRANSFER | TIMEOUT_ONCE`), `timeoutTriggered` (boolean).
  * Methods: `isResellable(now: Date): boolean`, `markTransferred(): void`.
* **`OTPChallenge`**: `challengeId`, `ticketId`, `codeHash`, `expiresAt`, `attemptsLeft` (default `3`), `verified`.
  * Method: `check(code: string, now: Date): boolean`.

### 3.2 Marketplace Entities (`marketplace.db`)

* **`Passenger`**: `passengerId`, `name`, `mobile`, `cnic`. Method: `getMobile(): string`.
* **`Listing`**: `listingId`, `sellerId`, `ticketId`, `operatorId`, `origin`, `destination`, `departureAt`, `seatNo`, `originalPrice`, `resalePrice`, `platformFee`, `sellerAmount`, `expiresAt`, `status` (`DRAFT | ACTIVE | HELD | TRANSFER_PENDING | SOLD | WITHDRAWN | EXPIRED`), `lockId`, `withdrawing` (boolean), `heldByBuyerId?`, `holdExpiresAt?`.
  * Methods: `publish()`, `reserve(buyerId, now)`, `releaseOrExpire(now)`, `markPending()`, `markSold()`, `startWithdrawal(userId)`, `cancelWithdrawal()`, `withdraw()`, `expire(now)`, `static findAvailable(origin, destination, date)`.
  * **Uniqueness Rule:** Only one listing per `ticketId` may exist in `DRAFT | ACTIVE | HELD | TRANSFER_PENDING | SOLD`. Historical `WITHDRAWN` and `EXPIRED` rows are retained and do not block re-listing.
* **`ResaleOrder`**: `orderId`, `listingId`, `buyerId`, `travelerName`, `travelerMobile`, `travelerCnic`, `total`, `sellerPayout`, `status` (`CREATED | PENDING | CONFIRMED | FAILED`), `replacementTicketId?`, `replacementBoardingToken?`, `failureReason?`.
  * Methods: `confirm(ticket)`, `fail(reason)`, `markPending()`, `getTicket()`.
* **`Payment`** (composed 0..1 with `ResaleOrder`): `paymentId`, `orderId`, `method` (`JAZZCASH | EASYPAISA`), `amount`, `status` (`INITIATED | PAID | FAILED | REVERSED`).
  * Methods: `markPaid()`, `reverse()`.
* **`Notification`**: `notificationId`, `passengerId`, `title`, `message`, `isRead`, `createdAt`.

### 3.3 Boundary & Control Classes

* **`OperatorGateway` (Abstract)** & **`SimulatedOperatorGateway`**:
  * `requestOTP(reference)`, `verifyOTP(challengeId, code)`, `getTicket(ticketId)`, `lockTicket(ticketId)`, `releaseLock(lockId)`, `transfer(lockId, buyerDetails, orderId)`, `getTransfer(orderId)`.
* **`PaymentGateway`**: `charge(orderId, amount, method)`, `reverse(orderId)`.
* **`ListingController`**: `startListing(reference)`, `verifyOwner(challengeId, code)`, `publish(ticketId, sellerId, price)`, `withdraw(listingId, userId)`, `expire(listingId, now)`.
* **`PurchaseController`**: `search(origin, destination, date)`, `checkout(listingId, buyerId, travelerDetails, paymentMethod)`, `complete(orderId)`, `recover(orderId)`, `getTicket(orderId)`.
* **`NotificationService`**: `notify(passengerId, title, message)`.

---

## 4. Design Patterns & SE 321 Engineering Standards

### 4.1 Required Design Patterns (All 3 GoF Categories + Observer)

1. **Creational — Factory (`OperatorGatewayFactory` & `PaymentStrategyFactory`):** Instantiates the appropriate `OperatorGateway` adapter by `operatorId` and selects the `PaymentStrategy` (`JazzCashStrategy` vs. `EasyPaisaStrategy`) without controllers hardcoding concrete classes.
2. **Structural — Adapter (`OperatorGateway` ← `SimulatedOperatorGateway`):** Isolates controllers from operator REST payload formats so real Pakistani bus operator APIs can be plugged in later without modifying UI or controller logic.
3. **Behavioral — State (`Listing` 7-State Machine):** Enforces strict guarded transitions (`DRAFT -> ACTIVE -> HELD -> TRANSFER_PENDING -> SOLD`, plus `WITHDRAWN` and `EXPIRED`). Terminal states (`SOLD`, `WITHDRAWN`, `EXPIRED`) can never transition back to `ACTIVE`.
4. **Behavioral — Strategy (`PaymentGateway`):** Encapsulates interchangeable `JazzCashStrategy` (succeeds) and `EasyPaisaStrategy` (simulated decline) behind a common interface.
5. **Behavioral — Observer (`NotificationService` + Mobile State Listeners):** Notifies subscribed buyers/sellers and updates UI views when a listing transitions to `SOLD`, `EXPIRED`, or `WITHDRAWN`.

### 4.2 Specifications in Code (Preconditions, Postconditions & Invariants)

Implement explicit runtime checks (throwing custom exceptions or `assert` checks) and TSDoc comments on at least 4 critical methods:

* `Listing.publish()`: Precondition: `resalePrice <= defaultResalePrice`, `resalePrice >= originalPrice * 0.5`, `(defaultResalePrice - resalePrice) % 50 === 0`, `lockId` non-empty. Postcondition: `status === 'ACTIVE'`. Invariant: `sellerAmount === resalePrice - platformFee && sellerAmount > 0`.
* `Listing.reserve(buyerId, now)`: Precondition: `status === 'ACTIVE'`, `withdrawing === false`, `buyerId !== sellerId`, `now < expiresAt`. Postcondition: `status === 'HELD'`, `holdExpiresAt <= expiresAt`.
* `Listing.withdraw()`: Precondition: `withdrawing === true`, operator lock release confirmed. Postcondition: `status === 'WITHDRAWN'`, `withdrawing === false`.
* `PurchaseController.checkout()`: Precondition: valid `listingId`, `buyerId !== listing.sellerId`, valid 13-digit `travelerCnic`. Invariant: at most one confirmed `ResaleOrder` per `Listing`.

### 4.3 Custom Exceptions, Logging & Documentation

* **Custom Exceptions:** `ListingUnavailableException`, `CutoffPassedException`, `InvalidResaleStateException`, `OperatorTransferException`, `InvalidPriceException`.
* **Error Handling:** Zero empty `catch {}` blocks; every error must be handled, logged via `winston`, or rethrown cleanly.
* **Logging:** Use `winston` (`INFO`, `WARN`, `ERROR`). Never use `console.log()` for application logging.
* **Documentation:** Include TSDoc/JSDoc comments on all public classes and methods so `typedoc` generates complete HTML documentation.

---

## 5. Demo Accounts & Session Handling

Account registration, password hashing, and live login are **out of scope** for this prototype (aligned with Assignment 2). One `Passenger` account can act as both **Seller** and **Buyer** via the header role toggle, while quick account switching allows single-device end-to-end demos without violating the no-self-purchase rule.

### 5.1 Pre-Seeded Demo Accounts (`marketplace.db`)

| `passengerId` | Name | Mobile | CNIC | Primary Demo Role |
| :--- | :--- | :--- | :--- | :--- |
| **`P-001`** | Ali Hassan | `0300-1112233` | `61101-1111111-1` | Seller (lists seeded bookings) |
| **`P-002`** | Bilal Ahmed | `0321-4445566` | `61101-2222222-2` | Buyer 1 (purchases resale tickets) |
| **`P-003`** | Ayesha Khan | `0333-7778899` | `61101-3333333-3` | Buyer 2 (seat conflict / second buyer demos) |

### 5.2 Session Mechanics

* **`GET /api/demo-users`**: Returns the 3 seeded `Passenger` profiles.
* **`x-user-id` Header**: The mobile app stores `sessionUserId` in `SessionContext` and sends `x-user-id: P-001` on all protected API requests. `DemoSessionMiddleware` validates that the `passengerId` exists in `marketplace.db` and returns `401 Unauthorized` if missing or invalid.
* **1-Tap Account Switching**: Launch opens a clean **Select Demo Account** screen. Inside the app, users can tap **Switch Account** (in the `Alerts / Profile` tab or header chip) to swap between Ali, Bilal, and Ayesha in 2 seconds without restarting.

---

## 6. Core Functional Requirements

### 6.1 UC1: List Ticket (Seller Mode)

1. **Ticket Input (3 Methods):**
   * **Camera QR Scan** (`expo-camera`) decoding booking reference + operator ID. Invalid/malformed/revoked QRs display a clear error banner without crashing.
   * **Manual Entry:** Select operator + type booking reference.
   * **Load Sample Ticket Picker:** Clean modal listing the 6 seeded bookings for easy emulator/demo testing.
2. **Ownership Verification (OTP):**
   * System calls `op.requestOTP(reference)`. The simulated operator sends an expiring 6-digit OTP to the ticket's `registeredMobile` (**regardless of whether it matches the active demo account's mobile**).
   * Mobile displays a realistic **in-app simulated SMS notification banner** at the top of the screen for 8–10 seconds with the OTP code and tap-to-copy.
   * User enters OTP (max 3 attempts; rejects expired or exhausted challenges).
3. **Eligibility Check & Live Pricing:**
   * Operator verifies ticket is `CONFIRMED`, `isResaleEligible === true`, and `now < departureAt - cutoffMinutes`.
   * **Auto-Calculated Pricing + Downward Stepper:**
     * Default resale price = `90%` of `paidAmount` (e.g., `Rs 2,000` → `Rs 1,800`).
     * Platform fee = `10%` of `paidAmount` (e.g., `Rs 200`).
     * Seller payout = `resalePrice - platformFee` (e.g., `Rs 1,600`).
     * Seller may **lower** (never raise) the resale price in **`Rs 50` steps** down to a **minimum floor of `50%` of `paidAmount`** (e.g., `Rs 1,000` minimum on a `Rs 2,000` ticket). The UI updates `Resale Price`, `Platform Fee`, and `Your Payout` live on every tap.
4. **Lock & Publish:** Seller confirms → backend rechecks eligibility, calls `op.lockTicket(ticketId)`, receives `lockId`, and publishes the `Listing` as `ACTIVE`.

### 6.2 UC2: Buy Resale Ticket (Buyer Mode)

1. **Search:** Filter `ACTIVE` listings by `origin`, `destination`, and `date`. Auto-refresh on screen focus and app foreground (`AppState`). Hide the **Buy** button on the user's own listings (display `"Your Listing"` badge).
2. **Checkout Form:** Pre-fills `travelerName`, `travelerMobile`, and `travelerCnic` from the active demo account's profile; all three fields are editable (e.g., buying for a family member).
3. **Atomic Hold (`HELD`):** Backend atomically reserves the listing for up to **120 seconds**, capped at `min(now + 120s, listing.expiresAt)`. If already held, withdrawn, or expired, return `409 Conflict` and refresh the search list.
4. **Simulated Payment:** Buyer selects **JazzCash** (succeeds) or **EasyPaisa** (simulates payment decline) and taps Pay.
   * *If Payment Fails:* Mark `ResaleOrder` `FAILED`, release listing back to `ACTIVE` (or `EXPIRED` if past cutoff), and show clear error.
5. **Operator Transfer (`TRANSFER_PENDING`):**
   * Mark listing `TRANSFER_PENDING` and call `op.transfer(lockId, travelerDetails, orderId)`.
   * *Confirmed before cutoff:* Operator disables old QR, issues replacement `Ticket` (`isResaleEligible = false`) with updated Name/CNIC/Mobile. Marketplace marks order `CONFIRMED`, listing `SOLD`, records `Payout Credited` on the seller's listing, notifies both users, and shows the buyer their **Replacement Boarding Pass & QR**.
   * *Confirmed rejection:* Call `PaymentGateway.reverse(orderId)`, mark order `FAILED` (refunded), and release or expire the listing.
   * *Timeout / Unknown (`504`):* Keep order and listing `TRANSFER_PENDING`, withhold seller payout, and reconcile via `PurchaseController.recover(orderId)` calling `op.getTransfer(orderId)`.

### 6.3 UC3: Withdraw Listing (Seller Mode)

1. Seller taps **Withdraw** on an `ACTIVE` listing they own.
2. Backend atomically sets `withdrawing = true` (mutually exclusive with `reserve()`), then calls `op.releaseLock(lockId)`.
3. *Confirmed:* Mark `WITHDRAWN` (seller can re-list later if before cutoff).
4. *Rejected:* Clear `withdrawing = false` and show error.
5. *Timeout / Unknown:* Keep `withdrawing = true` (checkout stays blocked) and retry release before confirming.

### 6.4 Background Concurrency & Expiry Worker

* Runs every 10 seconds inside `marketplace-api` using `async-mutex` + DB transactions:
  * Releases expired `HELD` reservations back to `ACTIVE` (if before cutoff).
  * Marks past-cutoff unsold listings (`ACTIVE` or expired `HELD`) as `EXPIRED`, calls `op.releaseLock(lockId)`, and notifies the seller.
  * **Never auto-unlocks `TRANSFER_PENDING` listings**—instead runs `PurchaseController.recover(orderId)` to reconcile with the operator.
* **Clock Skew Protection:** Every API response with a timer returns server-calculated `remainingSeconds`; mobile countdowns tick down from `remainingSeconds`, while the backend always enforces server time.

---

## 7. Simulated Operator & Payment Behavior (6 Seeded Bookings)

Zero hardcoded booking logic is allowed in `mobile` or `marketplace-api`. All simulated behaviors live strictly inside `operator-sim-api` (`simBehavior`) and `PaymentGateway` (`EASYPAISA` decline).

| Booking Ref | Operator & Route | Face Value & Departure | `simBehavior` / State | Live Demo Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **`DW-1001`** | Daewoo Express (ISB → LHR) | Rs 2,000 (+6h) | `NORMAL` (`CONFIRMED`) | Full happy path (OTP → list → JazzCash → new QR + seller payout). |
| **`FM-2002`** | Faisal Movers (RWP → MUX) | Rs 2,500 (+8h) | `NORMAL` (`CONFIRMED`) | Withdraw → Re-list + EasyPaisa payment decline demo. |
| **`SW-3003`** | Skyways (ISB → PEW) | Rs 1,200 (+10m) | `NORMAL` (`CONFIRMED`) | Automatic 15-minute cutoff rejection demo. |
| **`DW-4004`** | Daewoo Express (LHR → ISB) | Rs 2,000 (+5h) | `NORMAL` (`isResaleEligible: false`) | Rejects reselling an already-resold / non-resellable ticket. |
| **`FM-5005`** | Faisal Movers (ISB → KHI) | Rs 6,000 (+12h) | `REJECT_TRANSFER` | Operator rejects transfer → triggers `PaymentGateway.reverse()` refund. |
| **`DW-6006`** | Daewoo Express (ISB → FSD) | Rs 1,800 (+5h) | `TIMEOUT_ONCE` | Simulates `504` timeout after swap → `TRANSFER_PENDING` → idempotent `recover(orderId)` confirms `SOLD`. |

---

## 8. Mobile UI Design System ("High-Contrast Digital Boarding Pass")

* **Color Palette:**
  * Header / Primary Text: Midnight Navy (`#0F172A`)
  * App Canvas: Crisp Off-White (`#F8FAFC`)
  * Card Surface: Pure White (`#FFFFFF`) with `1px` Slate border (`#E2E8F0`)
  * Primary Action / Verified: Emerald (`#059669`)
  * Hold Countdown / Pending: Warm Amber (`#D97706`)
  * Errors / Cutoff / Decline: Signal Red (`#DC2626`)
* **Header Role Switcher:** Pinned top-right rounded-full pill toggle **`[ Buyer | Seller ]`** inside the Midnight Navy header. Active **Buyer** highlights in Emerald (`#059669`) with white text; active **Seller** highlights in White (`#FFFFFF`) with bold Navy text.
* **Signature `BoardingPassCard`:** Bold route (`ISB ➔ LHR`), operator badge, dashed perforation divider, seat number + departure time, server-synced countdown pill, and crossed-out face value beside the discounted resale price (`~~Rs 2,000~~ Rs 1,800`).
* **3-Tab Navigation Per Mode:**
  * **Buyer Mode:** `Explore` (Search & Buy) | `My Tickets` (Replacement QR Pass & Order History) | `Alerts` (Notifications + Switch Demo Account).
  * **Seller Mode:** `Sell Ticket` (QR / Manual / Sample Picker + OTP + Rs 50 Stepper) | `My Listings` (Active / Sold / Withdraw / Re-list) | `Alerts` (Notifications + Switch Demo Account).

---

## 9. Automated Testing, Static Analysis & CI Gate

* **Jest + Supertest Suite (`npm test`):** Must cover input partitions, boundaries (50% price floor, Rs 50 steps, cutoff), custom exceptions, double-buy race conditions, withdraw vs. buy mutual exclusion, idempotent `recover(orderId)` retries, and expiry worker safety — achieving **≥70% line coverage** on core backend logic.
* **Static Analysis:** ESLint + `eslint-plugin-sonarjs` + `jscpd` configured in `package.json`.
* **GitHub Actions (`.github/workflows/build.yml`):** Automatically runs `tsc --noEmit`, lint, and `npm test -- --coverage` on every push and pull request.
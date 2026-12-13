# Changelog

All main changes made up to release `v1.0.0` are listed here.

## [1.0.0] - 2026-12-13

### Added
- Backend API (`marketplace-api/`) built with Express, TypeScript, Prisma, and SQLite (`marketplace.db`), seeded with 3 demo accounts (`P-001`, `P-002`, `P-003`).
- Seller flow (UC1): OTP verification, 50%–90% resale price rules in Rs 50 steps (`PricingCalculator`), 7-state `Listing` lifecycle, seat locking, and withdrawal before the 15-minute departure cutoff.
- Buyer flow (UC2): route and date search, 120-second `async-mutex` reservation holds, JazzCash and EasyPaisa strategy payments, replacement boarding pass view, and `504` timeout recovery.
- Background timer (`ExpiryReconciliationWorker`, 10-second interval) and Observer `NotificationService` alerts stored in `marketplace.db`.
- Mobile app (`mobile-app/`) on Expo SDK 58 supporting both Expo Go and Expo Web with **Buy**, **Sell**, **Alerts**, and **Demo** tabs, city dropdowns, date chips, and Android safe-area padding.
- Automated tests for `marketplace-api/` (`9` Jest suites, `75` passing tests, `86.28%` line coverage) and GitHub Actions CI (`.github/workflows/build.yml`) checking `marketplace-api` and `mobile-app`.

### Changed
- Connected `marketplace-api` (`SimulatedOperatorGateway`, `15s` timeout) to the external bus operator service hosted at `https://bus-operator-sim-api.onrender.com` via `OPERATOR_SIM_URL`.
- Refactored duplicated route async wrappers (`asyncHandler.ts`), repeated `PricingCalculator` checks, and `InputValidators` formatting helpers with `0` `jscpd` clones.

### Removed
- Removed the temporary local `operator-sim-api/` folder and unused `mobile/.gitkeep` stub folder from the main repository after moving the operator simulator to `ihashir/bus-operator-sim-api`.

### Contributors
- Hashir Kashif (`ihashir`)
- Muhammad Saqib (`Muhammad-Saqib-eng`)
- Abdul Ahad (`AhadAbbasi996`)

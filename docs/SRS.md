# Software Requirements Specification — Janet Store (Sari-Sari Store System)

## Scope
Public store website, pickup-only online ordering, in-store POS, shared inventory, Cash on pickup and manually verified GCash payments, staff administration, reports, and admin-managed website content (draft, preview, publish).

## Roles
Visitor, customer, cashier, administrator.

## Confirmed constraints
- Pickup only; no delivery.
- Guest checkout and registered customer checkout.
- Cash on pickup and GCash only; GCash payments are manually verified by authorized staff.
- No payment gateway in the initial release.
- Do not collect or store e-wallet PINs, OTPs, or passwords.
- No map embed, map link, or directions integration.

## Technology
HTML, CSS, vanilla JavaScript, Fetch API, PHP 8+, PDO, MySQL/MariaDB.

- No promotions or testimonials.

## Approved decisions (2026-12-14)
- Online GCash orders are paid at the counter during pickup; staff check the store's GCash account and record the reference number. Checkout shows no GCash number and asks for no reference.
- Cashiers and admins may record cash and verify or reject GCash payments.
- The database starts with the 34 website products at demo prices, placeholder codes JS-001 … JS-034, and 0 stock.
- Development is tested on a SQLite stand-in; the MariaDB run (`database/tests/run_tests.sh`) is done by the developer in Termux.

## Status
Implemented and tested on a SQLite stand-in (`docs/testing.md`): public website, customer accounts, pickup ordering with reservations, order tracking and cancellation, POS with receipts, Cash/GCash payment recording and verification, inventory with full history, products and categories with image uploads, staff accounts, sales/inventory/transaction reports, the admin dashboard, and Website Content. **Not yet run on MySQL/MariaDB.**

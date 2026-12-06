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

## Status
Implemented: the frontend, staff sign-in, the public content and catalogue APIs, and Admin → Website Content. Not yet implemented: the order, POS sale, inventory, payment verification, user, and report APIs. The SQL has not yet been run on MySQL/MariaDB.

# Software Requirements Specification — Sari-Sari Store System

## Scope
Public store website, pickup-only online ordering, in-store POS, shared inventory, manual GCash/Maya verification, staff administration, and reports.

## Roles
Visitor, customer, cashier, administrator.

## Confirmed constraints
- Pickup only; no delivery.
- Guest checkout and registered customer checkout.
- Cash, GCash, and Maya; e-wallet references are manually verified by staff.
- No payment gateway in the initial release.
- Do not collect or store e-wallet PINs, OTPs, or passwords.
- No map embed, map link, or directions integration.

## Technology
HTML, CSS, vanilla JavaScript, Fetch API, PHP 8+, PDO, MySQL/MariaDB.

## Status
This package restores the supplied Version 2 design as a standalone HTML/CSS/JS frontend and provides backend/database scaffolding. Production workflows remain to be implemented and tested.

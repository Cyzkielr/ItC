# Testing

Never run tests against the store's real database. Every runner here uses a separate, disposable database
and refuses database names that do not end in `_test`.

## 1. Full run on MariaDB/MySQL (the real target)

```sh
DB_USER=$(whoami) DB_SOCKET=$(mariadb -N -e "SELECT @@socket") sh database/tests/run_tests.sh     # Termux
DB_USER=root DB_PASS='…' sh database/tests/run_tests.sh                               # a normal server
```

Steps (it stops at the first failure and names the step):

| Step | What it proves |
|---|---|
| 1–3 | `schema.sql` builds a fresh `sari_sari_store_test`; `seed.sql` runs twice without duplicates |
| 4–5 | `test_workflows.sql`: the database constraints and the reference workflows (seed, inventory, orders, cancel, pickup, POS, payments, audit, rollback) |
| 6 | `test_concurrency.php`: two real connections — row locks, no overselling, one winner for the last unit, no deadlock |
| 7 | `tests/api/run.php --mysql`: the PHP API end to end (below), with 4 server workers firing simultaneous requests |

Requirements: MariaDB 10.5+ or MySQL 8.0.16+, PHP 8.1+ with `pdo_mysql`, `mysqli`, `curl`, `mbstring`, `gd`, `fileinfo`.

## 2. API tests without MySQL

```sh
php tests/api/run.php                 # SQLite copy of schema.sql + seed.sql in a temp folder
php tests/api/run.php --keep          # keep the temp database and server log to inspect
```

`tests/support/sqlite_schema.php` translates the real `schema.sql` (types, ENUM → CHECK, the generated
column) so the same constraints apply. Differences: no `SELECT … FOR UPDATE` (SQLite serializes writers with
`BEGIN IMMEDIATE` instead) and a 0.005 tolerance on the line-total CHECK. **Concurrency results on SQLite say
nothing about MySQL row locking** — only step 1 does.

The runner gives the seeded admin and cashier random one-run passwords, starts `php -S` on `public/` with
4 workers, and loosens the rate limits (except the sign-in-per-email limit, which it tests).

### What the API tests cover (227 checks)

| Section | Checks |
|---|---|
| A catalogue | 34 products / 7 categories, demo prices, stock 0, image paths, security headers, seed idempotent |
| B auth | CSRF required and checked, bad JSON / content type, admin/cashier/customer sign-in, registration validation, duplicate email, role in the request ignored, password hashing, logout, 5 failures lock an email across sessions, same message for unknown email |
| C roles | guest 401 / customer 403 / cashier 403 on every admin-only endpoint; cashier 200 on orders, payments, POS, inventory; 405 |
| D products | validation, automatic SKU, duplicate SKU, demo price kept/cleared, image path tampering, real upload, script-as-image refused, cashier upload refused, delete vs archive, categories add/duplicate/delete rules |
| E inventory | stock in, correction needs a reason, never below 0, positive stock in only, non-numeric refused, thresholds, history with user and reason |
| F guest order | database prices (browser prices ignored), reservation (not deduction), masked phone, lookup needs the right phone, staff list/search, allowed status changes only, pickup refused before payment, collect + complete, stock deducted once, movements, history with staff |
| G cancel | wrong phone cannot cancel, release once, no double release, cancelled order cannot be paid, paid order cannot be cancelled (customer or staff), staff cancel |
| H accounts | ordering with the profile, account order list, own order without phone, other customers see nothing, profile update, password change |
| I GCash | nothing stored from checkout (no reference, no MPIN), reference required to verify, reviewed once, one verified payment, duplicate reference refused, reject then pay cash |
| J POS | database prices, change, cash verified by the cashier, immediate deduction, reserved units protected, GCash pending vs checked, later verification, only cash/GCash, receipt by reference |
| K bad input | quantities 0/100/−3/"2"/1.5, empty cart, SQL in ids/search/reference, unknown/archived products, invalid phone, stock unchanged, 4th open order per phone refused |
| L concurrency | 12 buyers for 5 units → exactly 5; POS vs online for the last units → one winner; 6 staff verify one payment → one; 4 staff complete one pickup → one, deducted once; cancel vs pay-and-pickup → consistent |
| M reports | daily total = POS + picked-up orders; POS/online and cash/GCash/awaiting add up; weekly (8) and monthly (6) buckets; date validation; inventory and transaction reports; dashboard figures |
| N staff accounts | create, password length, duplicate email, deactivated account loses access on the next request, no self-deactivation, customers cannot become staff, customer history, no hashes in responses |
| Z audit | for every product: movements add up to on-hand and reserved; reserved = open reservations; no negative or over-reserved stock; ≤ 1 verified payment per transaction; completed orders paid; cancelled orders unpaid; totals = lines; payments = totals; no reservations on closed orders; every order has its creation in history |
| — | the PHP server log has no warnings or unexpected server errors |

## 3. Browser checks (done during development, not shipped)

A Playwright run of the real pages against a live PHP server (41 steps): guest checkout on a phone screen,
lookup, registration and account orders, admin dashboard, order handling (confirm → ready → take cash/GCash →
picked up), inventory, products, POS cash and GCash with receipt, cashier verification, cashier blocked from
admin pages, reports, staff account creation, and no JavaScript errors on any page. Layout was checked at
320–1280 px wide, landscape and short screens.

## Results

| Date | Where | Result |
|---|---|---|
| 2026-12-14 | SQLite stand-in, PHP 8.3, Chromium | API tests 227/227 · browser flow 41/41 · Website Content / sign-in / security regression 133/133 · live-data checks (long names, out of stock, no-server pages) 53/53 · product details 59/59 · catalogue 44/44 · hero 60/60 · responsive audit 572 states, one problem found and fixed (order steps at 320 px) |
| *pending* | your MariaDB in Termux | *run step 1 and record it here* |

## Not tested

- Anything on MySQL/MariaDB (schema, migrations, row locking, the PHP against MySQL).
- SPCK Editor preview and a physical Android phone.
- Printing a receipt on a real printer (the print layout was only checked in the browser).

# Database Design

**Status (2026-12-14):** the PHP service layer now implements every workflow, and the API tests pass against a SQLite copy of `schema.sql` + `seed.sql` (see `docs/testing.md`). **None of the SQL has been executed on MySQL/MariaDB yet** (no MySQL/MariaDB server was available where it was written). Treat every "enforced" rule below as *designed*, not *proven*, until `sh database/tests/run_tests.sh` passes on a real server. Record the result in [Verified results](#verified-results).

The 13-table design is unchanged in this phase (no new tables or columns).

Target: **MySQL 8.0.16+ or MariaDB 10.5+**, InnoDB, `STRICT_TRANS_TABLES` on (the default in both). CHECK constraints are enforced from MySQL 8.0.16 and MariaDB 10.2.

## Files

| File | Purpose |
|---|---|
| `database/schema.sql` | Creates the 13 tables. No `CREATE DATABASE`/`USE`: you choose the database at import time. |
| `database/seed.sql` | Store settings, the 7 website categories, the 34 website products (codes JS-001 … JS-034, **demo prices**, **0 in stock**), their inventory rows, and two staff accounts that cannot sign in until you set a password. Safe to run more than once. Website content is not seeded: it comes from `public/assets/data/site-content.json` until an admin publishes changes. |
| `database/migrations/2026_12_05_001_stabilize_schema.sql` | Upgrades a database built from the **old** schema. Stops unless business tables are empty. |
| `database/migrations/2026_12_06_001_website_content.sql` | Adds the category columns used by Website Content and removes the old placeholder store settings (only if they still hold the original seed values). Keeps all other data. |
| `database/migrations/2026_12_14_001_catalogue_seed.sql` | Data only: archives the 9 old sample products, renames/hides old sample categories (only if unchanged). Run `seed.sql` afterwards to add the 34 products. |
| `database/tests/workflow_procedures.sql` | Reference SQL for each business workflow (test support only; loaded into `*_test` databases). |
| `database/tests/test_workflows.sql` | 113 checks for seed data, workflows A–G, rollback, and reports. Refuses to run outside a `*_test` database. |
| `database/tests/test_concurrency.php` | 9 two-connection checks for row locking and overselling. |
| `database/tests/run_tests.sh` | One command: fresh test database → schema → seed ×2 → procedures → tests → concurrency → API tests (`tests/api/run.php --mysql`). |

## Tables and relationships

```
categories 1─* products 1─1 inventory
                  │
users 1─0..1 customers 1─* orders 1─1 transactions 1─* transaction_items *─0..1 products
                             │            │
                             │            └─1─* payments (verified_by → users)
                             ├─* inventory_reservations *─1 products
                             └─* order_status_history (changed_by → users)
stock_movements *─1 products; optional links to users, orders, transactions
store_settings (key/value)
```

- **Orders ≠ transactions.** An order is an online pickup request and its lifecycle. A transaction is the financial sale. An online transaction links to exactly one order (`transactions.order_id` is UNIQUE). A POS transaction has no order.
- **`transaction_items`** is shared by both channels and stores `sku_snapshot`, `name_snapshot`, and `unit_price`, so receipts stay correct after a product is renamed or repriced.
- **Which sales count in reports:** every `pos` transaction, plus `online` transactions whose order is `completed`. No transaction status column is needed; cancelled orders drop out automatically.

## Website content (added 2026-12-06)

- **`categories`** gained `description TEXT NULL`, `image_path VARCHAR(255) NULL`, `sort_order INT NOT NULL DEFAULT 0`, and index `idx_categories_sort (sort_order, name)`. `is_active` now means "visible on the website"; a hidden category also hides its products from the public catalogue. Slugs never change when a category is renamed.
- **`store_settings`** keeps two JSON documents written by Admin → Website Content:
  - `site_content_published`: what visitors see;
  - `site_content_draft`: saved but unpublished edits (deleted on publish or discard).
  Neither key exists until an admin saves. Without them, the website uses `public/assets/data/site-content.json`.
- The old keys `store_name`, `store_address`, `store_phone`, `store_email`, and `store_hours` are no longer used; store details live in the website content instead.
- No new tables. `setting_value` must hold a few kilobytes of JSON (`TEXT` is enough).

### Applying it to an existing database

1. Back up: `mkdir -p database/backups && mariadb-dump sari_sari_store > database/backups/before-website-content.sql`
2. Run: `mariadb sari_sari_store < database/migrations/2026_12_06_001_website_content.sql`
3. Read the last result table: it lists any old store settings that were **kept** because you had edited them. Copy those details into Admin → Website Content, then delete the old keys yourself if you want.
4. Rollback: restore the backup (`mariadb sari_sari_store < database/backups/before-website-content.sql`).

## Inventory model

`available = quantity_on_hand - quantity_reserved`

| Event | on hand | reserved | Movement row |
|---|---|---|---|
| Stock received | + | | `stock_in` (`quantity_change` > 0, actor required) |
| Counted correction | ± | | `adjustment` (actor **and** reason required) |
| Online order placed | | + | `reservation` (order required) |
| Order cancelled | | − | `release` (order required) |
| Order picked up | − | − (same amount) | `pickup_sale` (order, transaction, actor required) |
| POS sale | − | | `pos_sale` (transaction, actor required) |

- `quantity_change` = change to on-hand (physical) stock; `reserved_change` = change to reserved stock. Summing all movements for a product gives its current inventory (tested in G1 and C5).
- Reservations: one row per product per order (`UNIQUE(order_id, product_id)`), status `reserved` → `released` or `consumed`. Updates always include `AND status = 'reserved'`, so a second release or completion changes nothing.
- Reservations do not expire automatically (approved decision); staff cancel orders to release stock.
- Low stock: `available <= inventory.low_stock_threshold` (per product). `store_settings.default_low_stock_threshold` is the value to use when creating a new product's inventory row.

## Payments model

- Methods: `cash`, `gcash` only. Statuses: `pending`, `verified`, `rejected` (no refunds, no partial payments).
- **Cash on pickup:** a `pending` cash payment is created when the order is placed, so the order is **unpaid**. When the customer pays at the counter, a cashier marks it `verified`; `verified_by` records who collected the cash.
- **GCash:** created `pending` (the reference may be added later). Staff verify manually against the store's own GCash records; a reference number alone is not proof. A GCash payment cannot be `verified` without a reference.
- **POS cash** is recorded `verified` by the cashier at the moment of sale. **POS GCash** stays `pending` until verified.
- A transaction may have several attempts, but **only one can be verified** (unique generated column `verified_transaction_id`).
- A payment's amount must equal the transaction total to be verified (workflow rule).
- Payment status is separate from order status: verifying a payment does not move the order, and completing pickup requires a verified payment.
- Never store an MPIN, OTP, or GCash password. The schema has no column for them.

## Constraints enforced by the database

| Rule | Where |
|---|---|
| `0 ≤ reserved ≤ on hand`, threshold ≥ 0 | `inventory` CHECKs |
| Price ≥ 0 | `products` CHECK |
| Item quantity > 0, price ≥ 0, `line_total = unit_price × quantity` | `transaction_items` CHECK |
| Totals ≥ 0; online → has order; POS → no order and has cashier | `transactions` CHECKs |
| Reservation quantity > 0; one row per product per order | `inventory_reservations` |
| Only cash/GCash; no refunded status; amount > 0 | `payments` ENUMs + CHECK |
| Unique GCash reference (`UNIQUE(method, reference_number)`; cash has no reference) | `payments` |
| One verified payment per transaction | `payments.verified_transaction_id` UNIQUE |
| Verified/rejected rows must record who and when | `payments` CHECK |
| Each movement type has the right sign, references, and actor | `stock_movements` CHECK |
| Status history uses real order statuses; old ≠ new | `order_status_history` |
| Staff, orders, transactions, and products referenced by audit rows cannot be deleted (FKs without ON DELETE = RESTRICT); deactivate or cancel instead | foreign keys |

## Rules enforced by the PHP service layer

These need several tables or the user's role, so they live in `backend/services/` (see `docs/architecture.md`). `database/tests/workflow_procedures.sql` is the SQL reference version, and the PHP follows it step by step:

1. Validate input → `START TRANSACTION` → lock rows with `SELECT … FOR UPDATE` → **decide using values read in that locking read** → write business rows, movements, and history → `COMMIT`. Any error → `ROLLBACK`.
   The PHP reads stock in the locking read itself, which is what prevents overselling (concurrency test C2). The app's MySQL sessions use READ COMMITTED (fewer gap locks, so fewer deadlocks); locking reads see the latest committed rows at either level.
2. Lock order everywhere: orders → transactions → payments → inventory, and several inventory rows in ascending product ID order (avoids deadlocks; test C4). Only inventory rows are locked for a cart (not products or categories). A deadlock or lock-wait timeout is retried (3 attempts).
3. Prices and totals come from the database, never from the browser.
4. Only active cashiers/admins may adjust stock, change order status, review payments, complete pickups, or ring up POS sales.
5. Allowed order status changes: pending → confirmed → ready; pending → ready; active → cancelled (if unpaid); active → completed (if paid). Every change writes `order_status_history`, including creation (`NULL → pending`).
6. A paid order cannot be cancelled (refunds are not approved); a cancelled order cannot be paid.
7. Guest orders need a name and phone number; registered customers use their profile.
8. GCash: staff record the reference number from the store's own GCash history when verifying (unique per method). Online GCash orders are paid at the counter during pickup, so checkout asks for no reference.
9. Demo prices: `store_settings.demo_price_skus` (JSON list of SKUs). An admin saving a different price removes that SKU from the list.
10. Abuse limits (not business rules; in `backend/config/app.php`): sign-in attempts per email/IP, new accounts per IP, orders per IP, and at most 3 open unpaid orders per mobile number, because reservations do not expire on their own.

## Structural changes made on 2026-12-05 (and why)

| Change | Reason |
|---|---|
| Removed `CREATE DATABASE` / `USE` from `schema.sql`; utf8mb4 set per table | Tests must run on a separate disposable database |
| `payments.method` → `cash`, `gcash`; `payments.status` → no `refunded` | Approved payment methods; refunds not approved |
| Payment uniqueness, amount, review, and reference CHECKs; `verified_transaction_id` | Duplicate GCash references and double payments were possible |
| `stock_movements`: added `order_id`, `transaction_id`, `reserved_change`; shape CHECK | Movements could not say what caused them or whether reserved stock changed |
| Reservation quantity CHECK and `UNIQUE(order_id, product_id)` | Release/consume exactly once |
| Item and transaction CHECKs | Negative or inconsistent amounts were possible |
| `order_status_history` statuses → ENUM; old ≠ new | Free text allowed invalid statuses |
| Staff/order/transaction foreign keys used by audit rows: `SET NULL`/`CASCADE` → RESTRICT | Deleting a user erased who verified a payment or moved stock; MySQL also forbids CHECKs on columns with SET NULL/CASCADE |
| Indexes on order status/date, transaction channel/date, payment status/date, movements product/date, reservations product/status | Admin filters and reports |

Unchanged on purpose: the 13 tables, the order/transaction split, shared items, per-product low-stock threshold, and no transaction status column.

**Migration impact:** the project had no real data, so recreating the database from `schema.sql` is simplest. For an existing database built from the old schema, back it up and run the migration; it stops unless the business tables are empty. Rollback = restore the backup.

## Initialize a database

```sh
mariadb -e "CREATE DATABASE sari_sari_store CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
mariadb sari_sari_store < database/schema.sql
mariadb sari_sari_store < database/seed.sql
```

(`mysql` works the same way as `mariadb`.) Do **not** load `database/tests/*` into the real database.

The two seeded staff accounts cannot log in until you give them a password:

```sh
HASH=$(php -r 'echo password_hash("choose-a-strong-password", PASSWORD_DEFAULT);')
mariadb sari_sari_store -e "UPDATE users SET password_hash = '$HASH' WHERE email = 'admin@janetstore.test'"
```

## Run the tests

```sh
sh database/tests/run_tests.sh
```

This drops and recreates `sari_sari_store_test` (the name must end in `_test`), then runs everything. It stops at the first failure and prints which step failed. Run it twice to confirm a clean rebuild works. Connection settings come from environment variables (`DB_USER`, `DB_PASS`, `DB_HOST`, `DB_PORT`, `DB_SOCKET`, `TEST_DB`); see the comments at the top of the script.

### What the tests cover

- **S seed:** 7 categories, 34 products JS-001 … JS-034 (demo prices sum 500.00, all 34 listed as demo prices), on hand 0, nothing reserved, every product has inventory, bcrypt hashes, 5 settings.
- **A inventory:** stock in, adjustments with reasons, negative stock blocked, reserved ≤ on hand, roles, failed adjustments fully rolled back.
- **B orders:** order + transaction + snapshots + reservations + movements + pending payment; insufficient stock; multi-product all-or-nothing; failure midway rolls back; inactive product; zero quantity; empty cart; Maya rejected; contact required; duplicate GCash reference.
- **C cancel:** release once, history, no second release, cancelled order cannot be paid.
- **D pickup:** payment required, cash collection with collector, stock deducted once, reservation consumed, history, no double completion.
- **E POS:** no order needed, immediate deduction, reserved units protected, over-selling blocked, cashier required, snapshots survive rename/reprice, item CHECKs, POS GCash pending.
- **F payments:** Maya/refunded rejected, duplicate references, cash has no reference, amount > 0, reviewer required, amount must match, rejected attempts, one verified payment, reference required for GCash, no refunds.
- **G audit:** movements add up to inventory, every reservation has a movement, history matches current status, references required, audit rows block deletes.
- **R:** explicit ROLLBACK, sales by channel/category, low-stock list.
- **Concurrency (PHP):** lock waits, no oversell when a sale commits while another waits, exactly one winner for the last unit, no deadlocks with opposite cart order.
- **API tests (`tests/api/`):** the PHP services end to end over HTTP, with simultaneous requests; see `docs/testing.md`.

## Verified results

| Date | Server | Command | Result |
|---|---|---|---|
| 2026-12-05 | none available | static cross-check of every table/column/ENUM reference; `php -l`; `sh -n` | Passed (no SQL executed) |
| 2026-12-14 | SQLite 3.45 stand-in (translated schema) | `php tests/api/run.php` | 227/227 passed (row locks not exercised) |
| *pending* | *your MariaDB/MySQL version* | `sh database/tests/run_tests.sh` | *not yet run* |

## Known limitations

- Not executed on any server yet. MySQL and MariaDB differ in small ways (CHECK error numbers 3819 vs 4025 are both accepted by the tests).
- MySQL 8.0.20+ may print a deprecation warning for `SELECT … INTO … FOR UPDATE` in the test procedures; it is harmless.
- Contact details for registered customers versus guests are checked in the workflow, not by a CHECK constraint.
- The Website Content migration and the new category columns have only been tested on a SQLite stand-in through the PHP API, not on MySQL/MariaDB.
- The PHP services and the 2026-12-14 migration have only run on the SQLite stand-in, not on MySQL/MariaDB.
- Old databases seeded with the 9 sample products have stock without stock movements; the migration archives those products.
- Reservations never expire; staff cancel abandoned unpaid orders by hand.

# Backend report — 2026-12-14

Task: complete the backend (auth, products and categories, customers, inventory, online orders, POS,
payments, reports, dashboard) and connect the frontend, with real backend behaviour only.

## Decisions confirmed before coding

| Question | Answer |
|---|---|
| Online GCash | Paid **at the counter during pickup**; staff check the store's GCash account and record the reference number. Checkout shows no GCash number and asks for no reference. |
| Who records payments | **Cashiers and admins** (cash collection, GCash verify/reject). |
| Products in the database | The 34 website products, **demo prices**, placeholder codes **JS-001 … JS-034**, **0 stock**. |
| Testing | Build and test on SQLite here; the MariaDB run is done by the developer in Termux. |

Other defaults (from earlier approved decisions): guest and registered checkout; guests track orders by reference + mobile number; reservations do not expire; a paid order cannot be cancelled; payment must be verified before pickup is completed; staff are deactivated, never deleted.

## Audit findings (before coding) and what was done

| Finding | Done |
|---|---|
| Only staff sign-in, content and catalogue APIs existed; empty folders for everything else | 11 service classes and 12 endpoints (see `docs/api.md`) |
| Orders, POS, stock, payments were browser-only or refused ("not connected") | All connected to the API; the browser product prototype was removed |
| Seed had 9 old sample products (SKU-001…) that did not match the website | Seed rewritten: 7 categories, 34 products, demo-price list, 0 stock. Data-only migration for old databases |
| `products.sku` is NOT NULL UNIQUE, but the website products had no codes | Placeholder codes JS-001 … and automatic next code for new products (no schema change) |
| No way to mark demo prices in the database | `store_settings.demo_price_skus` (no schema change) |
| Sign-in throttling only per session (easy to bypass) | Also per email and per IP, file-based (`storage/`), no new table |
| Reservations never expire, so fake orders could block stock | Limits: 10 orders/hour per connection, 3 open unpaid orders per mobile number (configurable) |
| Reference procedures locked payment rows before order rows in one place | PHP uses one lock order everywhere: orders → transactions → payments → inventory |

**Database: the 13 tables are unchanged** (no new tables or columns).

## What was built

- **Auth:** customer registration, sign-in for all roles, logout, password change, session idle timeouts per role, roles re-read on every request, CSRF on every write, throttling.
- **Products and categories:** list, add (automatic code), edit, delete-or-archive, restore, low-stock level, image upload (content-checked), demo-price handling; categories add and delete (when empty).
- **Customers:** profile and order history (customer and admin views).
- **Inventory:** stock received, counted corrections (with reason), never below 0 or below reserved, low-stock flags, full movement history with who/why/which order or sale.
- **Online orders:** place (database prices, stock reserved under row locks), track (reference + phone or own account), customer cancel, staff confirm/ready/cancel, take payment at the counter, complete pickup (stock deducted once).
- **POS:** sale with available-stock check (reserved units protected), immediate deduction, receipt with change, cash verified, GCash verified only when the cashier confirms, otherwise pending.
- **Payments:** verify/reject with reference, one verified payment per sale, amount = total, no payments on cancelled orders, unique GCash references, switch of method at the counter.
- **Reports:** daily/weekly/monthly sales (POS + picked-up orders, cash/GCash/awaiting), products and categories sold, inventory (levels, value, movements), transactions. **Dashboard** from the same data.
- **Staff accounts:** create cashier/admin, activate/deactivate (immediate), role change, set password; guards against locking out the last admin.
- **Frontend:** checkout, order status, new account page, sign-in for everyone, POS, Overview, Products, Inventory (+ history), Orders (+ payment and pickup), Sales & Payments (+ review), Users, Reports. Cashiers see only their pages.

## Verification

| Check | Result |
|---|---|
| API tests (`php tests/api/run.php`, SQLite stand-in of the real schema + seed) | **227/227 passed**, no PHP warnings in the server log |
| Browser end-to-end run (Chromium, live PHP server): guest phone checkout → lookup → registration → account → admin dashboard → confirm/ready/collect/pickup (cash and GCash) → inventory → products → POS cash and GCash → cashier verification → role block → reports → staff account | **41/41 passed**, no JavaScript errors |
| Responsive audit of every page and dialog (new dialogs included) at 11 sizes from 320 to 1280 px, landscape and short screens, signed in as admin, live data | **572 states**: no overflow, no sideways scrolling, no errors. One problem found and fixed: the order-progress steps at 320 px (now a 2 × 2 grid) |
| Long product names (live data) on store, cart, checkout, admin, inventory, POS, reports at 5 widths | 53/53 after two fixes: the inventory product filter no longer widens the panel; very large peso amounts wrap |
| Earlier regression suites, updated only where behaviour changed on purpose (real orders and receipts instead of "not recorded"; new seed names) | Website Content / sign-in / security 133/133 · product details 59/59 · catalogue 44/44 · hero 60/60 · HTML structure clean · no broken file references |
| `php -l` on every PHP file, `node --check` on every script, `sh -n` on the shell runner | passed |

**NOT TESTED**

- **Anything on MySQL/MariaDB**: the schema, the new seed, the migration, the SQL tests and — most importantly — the row-lock behaviour of the PHP under real concurrency. The SQLite stand-in serializes writers, so its concurrency results do not prove MySQL locking. Run `sh database/tests/run_tests.sh` in Termux (it now ends with the API tests on MariaDB).
- SPCK Editor preview and a physical Android phone; printing on a real printer.

## Known limitations

- Reservations never expire; staff cancel uncollected orders.
- No refunds or partial payments (not approved). A paid order cannot be cancelled in the system.
- Prices and product codes are placeholders until the store sets them; stock is 0 until recorded.
- Rate-limit counters are files in `storage/`; on shared hosting make sure PHP can write there.
- Store address and hours are still the temporary test values.

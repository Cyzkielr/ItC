# Architecture

`public/` holds everything the browser downloads: HTML, CSS, JavaScript, images, the PWA files, and tiny `public/api/*.php` entry points. Each entry point is one line that loads the real handler from `backend/`.

`backend/` holds the PHP code and configuration. `backend/.htaccess` and `database/.htaccess` deny web access, and the real files live outside the public document root when served with `php -S ... -t public`.

`database/` holds the schema, seed, migrations, and tests. `docs/` holds the documentation.

Pages also open without PHP (for example in SPCK Preview). In that mode the public pages show the bundled defaults and catalogue; ordering, accounts, the POS and every staff page say the server is needed. Nothing pretends to be saved.

`tests/` holds the API test runner (real HTTP requests against a disposable database). `storage/` (created automatically, outside `public/`) holds the file-based rate-limit counters.

## Backend modules (modular monolith)

One PHP application, split by business area. Each `backend/api/<area>/*.php` handler only checks the method, role and CSRF token, then calls a service; services hold every rule.

| Area | Service | Handlers |
|---|---|---|
| Auth & sessions | `middleware/Auth.php` (sign-in, registration, roles, CSRF, idle timeout, throttling) | `api/auth/session.php` |
| Customers | `services/CustomerService.php` | `api/account/account.php`, `api/users/admin.php` |
| Staff accounts | `services/UserService.php` | `api/users/admin.php` |
| Products & categories | `services/ProductService.php`, `services/CatalogService.php`, `services/UploadService.php` | `api/products/*`, `api/categories/admin.php`, `api/content/upload.php` |
| Inventory | `services/InventoryService.php` | `api/inventory/admin.php` |
| Online orders | `services/OrderService.php` | `api/orders/public.php`, `api/orders/admin.php` |
| Payments | `services/PaymentService.php` | `api/payments/admin.php`, `api/orders/admin.php` (`collect`) |
| POS | `services/PosService.php` | `api/pos/sale.php` |
| Sales records & receipts | `services/SalesService.php` | `api/payments/admin.php` |
| Reports & dashboard | `services/ReportService.php` | `api/reports/admin.php`, `api/dashboard/admin.php` |
| Website content | `services/SiteContentService.php` | `api/content/*` |

Shared utilities (`backend/utilities/`): `Http` (JSON responses), `AppError` (business/validation errors → JSON with the right status), `Db` (transactions, `FOR UPDATE`, deadlock retry), `Input` (server-side validation), `Money` (centavo integers), `References` (ORD-/TXN-/JS- codes), `RateLimit` (file-based counters).

### How a write is protected

1. `Auth::requireRole/requireStaff/requireAdmin` (role re-read from the database), then `Auth::requireCsrf()`.
2. `Input::*` validates every field; prices, totals, stock and roles from the browser are ignored.
3. `Db::transaction()` runs the work in one transaction. Rows that a decision depends on are read **and locked** with `SELECT … FOR UPDATE`, always in the same order: **orders → transactions → payments → inventory (ascending product id)**. MySQL sessions use READ COMMITTED (locking reads always see the latest committed rows; fewer gap locks). A deadlock or lock-wait timeout is retried up to 3 times.
4. Every stock change writes a `stock_movements` row in the same transaction; every order status change writes `order_status_history`.
5. Any exception rolls everything back; `AppError` becomes a clear JSON error, anything else a generic 500 (details only in the PHP log).

### Order and payment rules (approved)

- Pickup only. Online order → `pending`, stock **reserved** (not deducted), one online transaction with item snapshots, one pending payment (cash or GCash).
- Staff: pending → confirmed → ready (or pending → ready). Completion needs a verified payment and deducts on-hand and reserved stock together.
- Cancel: pending/confirmed/ready and **unpaid** only (no refunds); releases reservations exactly once. A cancelled order cannot be paid.
- Payments: Cash or GCash; amount = total (no partial payments); one verified payment per transaction; staff (cashier or admin) record cash and verify GCash by hand, entering the GCash reference (unique). Online GCash is paid at the counter during pickup.
- POS: no order; checks available stock (on hand − reserved), deducts on hand at once; cash is verified by the cashier; GCash is verified at once only if the cashier confirms they checked it, otherwise pending.
- Reports count POS sales and completed online orders (on the pickup time).
- Reservations do not expire automatically.

## Request flow

```
browser page ──fetch──> public/api/content.php ──require──> backend/api/content/public.php
                                                             ├─ backend/bootstrap.php (errors → JSON, no PHP warnings leak)
                                                             ├─ middleware/Auth.php (session, CSRF, roles)
                                                             ├─ services/SiteContentService.php (validation, draft/publish)
                                                             └─ config/connection.php (PDO, prepared statements)
```

Every endpoint is listed in `docs/api.md`.

Every response is JSON: `{"ok": true, ...}` or `{"ok": false, "error": {"code", "message", "fields"?}}` with a matching HTTP status (400, 401, 403, 404, 405, 409, 413, 415, 422, 429, 500, 503).

## Website content

- Defaults live in **one file**, `public/assets/data/site-content.json`. PHP uses it as the base, and the browser uses it when PHP is not running.
- Saved content is stored in `store_settings` as JSON: `site_content_draft` (unpublished edits) and `site_content_published` (what visitors see). Missing sections fall back to the defaults, so new fields never break old data.
- `SiteContentService::spec()` describes every field (type, length, required, allowed values). The same spec validates each save strictly and cleans stored data on load.
- Saves use compare-and-swap on the stored JSON, so two admins cannot silently overwrite each other (the second gets a 409 and is asked to reload).
- Publishing copies the draft to published and removes the draft in one database transaction.
- Categories are real rows in the `categories` table (name, description, image, order, visibility) and are saved immediately, not through the draft.

## Uploads

`services/UploadService.php`:

- accepts only JPG, PNG, and WebP, checked by file content (`finfo` and `getimagesize`), not by the file name;
- refuses files over 2 MB and images smaller than 16 px or larger than 6000 px per side;
- saves the file under a new random name (`hero-<16 hex>.png`) in `public/assets/images/uploads/`, never using the original name;
- protects the folder with `.htaccess`, which turns off script handling and blocks anything except the image types.

Content can only point to images inside `assets/images/`, and paths with `..` are refused. Unreferenced uploads older than one hour are removed after publish and discard.

## Frontend JavaScript

Every page loads its scripts in this order:

| File | Role |
|---|---|
| `assets/js/data.js` | `window.STORE_FALLBACK_DATA`: the bundled catalogue and payment methods, used only when the API is not reachable. Staff record lists are empty. |
| `assets/js/icons.js` | Local inline-SVG icon set (`icon('name')`, `<i data-icon="name">`). Works offline. |
| `assets/js/core.js` | Shared foundation (`window.StoreApp`): escaping, money/date formatting, safe localStorage, toast, validation, dialogs, mobile menu, `StoreApp.request` (JSON + CSRF), `StoreApp.auth`, the data layer `StoreApp.api`, and the staff page check. |
| `assets/js/site.js` | Fills every `data-site-*` element from the website content (name, logo, hero, highlights, footer, navigation, appearance). Shows the preview banner. |
| `assets/js/app.js` | Public pages: home, catalogue filters, cart, checkout, order status, sign-in, account (register, profile, orders). |
| `assets/js/pos.js` | Point of sale (`pos.html`): records sales on the server, prints receipts. |
| `assets/js/admin.js` | Staff pages: overview, products, inventory, orders, sales & payments, users, reports. |
| `assets/js/content-editor.js` | Admin → Website Content. |
| `assets/js/pwa.js` | Registers the service worker. |

### Data layer (`StoreApp.api`)

Pages call `StoreApp.api` methods, which return Promises. `getSiteContent` and `getCatalog` call the PHP API first and fall back to the bundled data **only** when the server is not reachable (no JSON response). A real API error (401, 422, 500 …) is never hidden behind fallback data.

Everything else needs the server: `placeOrder`, `lookupOrder`, `cancelOrder`, `register`, `getAccount`, … and the staff calls under `StoreApp.api.admin.*` (one per endpoint in `docs/api.md`). Without a server they reject with `OfflineError`, and the page says the action was **not** saved. `T.request()` keeps the CSRF token from each response and sends it with every POST.

Dates from the server are store time; `StoreApp.formatDate()` shows them in Asia/Manila whatever the device's time zone.

`admin/transactions.html` and `admin/payments.html` are redirect pages to `admin/sales-payments.html`.

### Catalogue data and product photos

`data.js` holds the frontend catalogue: the store's 34 supplied products in 7 categories, with photos in `assets/images/products/<id>.webp` (square, at most 600 px, whole pack visible). Prices are demo values (`demoPrice: true`), which the pages label as "Demo price"; SKUs are empty. With the server running, the same 34 products come from the database (seeded as JS-001 … JS-034, demo prices, 0 in stock); `demoPrice` is true while the SKU is in the `demo_price_skus` setting. Product images carry `data-product-image`, and a capture-phase `error` listener in core.js swaps a missing photo for `placeholder.svg`. Product tiles use `object-fit: contain` on white, so photos of any shape are never cropped or stretched.

### Product details

`app.js` section "8b" builds one `<dialog id="product-detail">` on demand and fills it from the same product data as the cards. A click on a card, or on its name button (`[data-product-open]`), opens it; `[data-add]` keeps adding one directly. Adding goes through `setQuantity()`, the same cart path as everywhere else. The quantity limit is `product.available` when the catalogue sends it, otherwise the cart limit of 99, minus what is already in the cart. CSS turns the dialog into a bottom sheet at ≤ 640 px.

### Staff pages and roles

Each admin page declares who may open it: `<main data-admin-page="orders" data-roles="admin,cashier">` (default admin only). Cashiers see Orders, Sales & Payments, Inventory and the POS; sidebar links marked `data-admin-only` (Overview, Products, Users, Reports, Website Content) are hidden from them. This only shapes the screens: the server checks the role on every request. `admin.js` has one screen function per page, all built on `mountTable()` (responsive tables) and `StoreApp.api.admin.*`.

The earlier browser-only product prototype (`StoreApp.prototypeProducts`) was removed: products are saved in the database, and any old local copy (`store_prototype_products`) is deleted from the browser on load.

### Responsive patterns

- **Card tables:** `mountTable()` (admin.js) writes `data-label` on every cell, ARIA table roles, and `cell-title` / `cell-actions` cells. A container query on `.data-panel` (`max-width: 800px`) turns rows into cards, so tables never scroll sideways.
- **Admin sections menu:** `initAdminSections()` (core.js) wraps the sidebar links behind a "Sections" button on screens ≤ 900 px.
- **Dialogs:** `dialog.sheet` is a flex column (header, scrolling body, fixed button row) with `dvh` heights; the viewport meta sets `interactive-widget=resizes-content` so the Android keyboard shrinks the layout.
- Touch targets are at least 44 px; no text is smaller than 11 px.

### Service worker (`public/sw.js`)

- **Network first** for pages and assets: online visitors always get the current files and current images. The cache is used only when the network fails.
- `api/` requests are never cached.
- Only complete, same-origin `200` responses are cached.
- Installation tolerates a single missing file instead of failing completely.
- Bump `VERSION` when changing the list of precached files.

### Rules the frontend follows

- All dynamic text is escaped (`StoreApp.escapeHTML`) or set with `textContent`. Admin-entered text is never inserted as HTML.
- Prices and totals at checkout are recalculated from product data; the server must recalculate them again.
- Saved browser data (cart, last order) is validated when read; broken data is ignored.
- Only two payment methods exist: Cash on Pickup and GCash (manual verification). Payment status is shown separately from pickup status.

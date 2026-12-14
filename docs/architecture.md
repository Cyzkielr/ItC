# Architecture

`public/` holds everything the browser downloads: HTML, CSS, JavaScript, images, the PWA files, and tiny `public/api/*.php` entry points. Each entry point is one line that loads the real handler from `backend/`.

`backend/` holds the PHP code and configuration. `backend/.htaccess` and `database/.htaccess` deny web access, and the real files live outside the public document root when served with `php -S ... -t public`.

`database/` holds the schema, seed, migrations, and tests. `docs/` holds the documentation.

Pages also open without PHP (for example in SPCK Preview). In that mode they use the bundled defaults and catalogue. Nothing pretends to be saved.

## Request flow

```
browser page ──fetch──> public/api/content.php ──require──> backend/api/content/public.php
                                                             ├─ backend/bootstrap.php (errors → JSON, no PHP warnings leak)
                                                             ├─ middleware/Auth.php (session, CSRF, roles)
                                                             ├─ services/SiteContentService.php (validation, draft/publish)
                                                             └─ config/connection.php (PDO, prepared statements)
```

| Public endpoint | Who | What |
|---|---|---|
| `api/auth.php` | everyone | `GET` session + CSRF token; `POST {action: login \| logout}` |
| `api/content.php` | everyone | Published website content. `?version=draft` = admin-only preview |
| `api/catalog.php` | everyone | Visible categories and active products with availability from inventory |
| `api/admin/content.php` | admin | `GET` editor state; `POST {action: save \| publish \| discard}` |
| `api/admin/upload.php` | admin | Multipart image upload (`purpose`, `image`) |
| `api/admin/categories.php` | admin | `GET` all categories; `POST` update one category |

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
| `assets/js/app.js` | Public pages: home, catalogue filters, cart, checkout, order status, sign-in. |
| `assets/js/pos.js` | Point of sale (`pos.html`). |
| `assets/js/admin.js` | Admin record pages. |
| `assets/js/content-editor.js` | Admin → Website Content. |
| `assets/js/pwa.js` | Registers the service worker. |

### Data layer (`StoreApp.api`)

Pages call `StoreApp.api` methods, which return Promises. `getSiteContent` and `getCatalog` call the PHP API first. They fall back to the bundled data **only** when the server is not reachable (no JSON response). A real API error (401, 422, 500 …) is never hidden behind fallback data.

`getSalesRecords()` returns `{ transactions, payments, connected }` for Admin → Sales & Payments. The two lists stay separate (the database keeps separate `transactions` and `payments` tables, and a sale may have several payment attempts); `buildSalesRows()` in admin.js only pairs them for display, by `transactionReference` (or `orderReference`). `connected` is `false` until the sales/payment endpoints exist, and the page then shows "—" rather than zero totals. `admin/transactions.html` and `admin/payments.html` are redirect pages to `admin/sales-payments.html`.

Write actions that have no API yet (products, stock, orders, payments, users) call `StoreApp.api.notConnected(action)`, which shows a clear "nothing was saved" message.

### Catalogue data and product photos

`data.js` holds the frontend catalogue: the store's 34 supplied products in 7 categories, with photos in `assets/images/products/<id>.webp` (square, at most 600 px, whole pack visible). Prices are demo values (`demoPrice: true`), which the pages label as "Demo price"; SKUs are empty. Product images carry `data-product-image`, and a capture-phase `error` listener in core.js swaps a missing photo for `placeholder.svg`. Product tiles use `object-fit: contain` on white, so photos of any shape are never cropped or stretched.

### Product details

`app.js` section "8b" builds one `<dialog id="product-detail">` on demand and fills it from the same product data as the cards. A click on a card, or on its name button (`[data-product-open]`), opens it; `[data-add]` keeps adding one directly. Adding goes through `setQuantity()`, the same cart path as everywhere else. The quantity limit is `product.available` when the catalogue sends it, otherwise the cart limit of 99, minus what is already in the cart. CSS turns the dialog into a bottom sheet at ≤ 640 px.

### Prototype product changes (`StoreApp.prototypeProducts`, core.js)

Admin → Products can add, edit, and delete products **without a backend**. The changes are stored in localStorage (`store_prototype_products`) as differences on top of whichever catalogue loaded (bundled or server): `{ v, source, added[], changed{id: product}, removed[] }`. `loadCatalog()` applies them, so every page in that browser (catalogue, home, cart, POS, dashboard) sees the same list. Saved data is cleaned on read: lengths, price > 0, and image paths limited to `assets/images/…` or `data:image/(jpeg|png|webp)`. Nothing is sent to the server. **Backend phase:** replace `save()` and `remove()` with product API calls and remove the overlay.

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

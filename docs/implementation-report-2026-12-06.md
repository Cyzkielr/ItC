# Janet Store — Implementation Report (2026-12-06)

Labels: **PASS** = executed here and passed · **FAIL** = executed and failed · **NOT TESTED** = not executed in this environment (manual steps given).

Test environment: PHP built-in server (`php -S`) + Chromium (Playwright). **The database was a SQLite stand-in** with the same tables the new APIs use, because no MySQL/MariaDB server was available. The MySQL path is written but unexecuted.

## 1. Implementation summary

- **Rebrand to Janet Store** in every page header, logo, footer, browser title, meta and Open Graph tags, manifest, PWA icons ("J" glyph), alt text, JS namespace (`window.StoreApp`), session cookie name, seed data, and docs. Each match was inspected. The Visit Us label "Ating tindahan" was kept on purpose: it is Filipino for "our store", not the old brand.
- **Disclaimers removed**: see section 5. Store details that were placeholders are now empty and hidden until an admin enters real ones.
- **Admin → Website Content**: a database-backed editor with Draft → Preview → Publish/Discard, field validation on both sides, image upload/replace/remove, category editing, and unsaved-change warnings.
- **Centralized content**: one defaults file (`public/assets/data/site-content.json`), one API (`api/content.php`), and one renderer (`assets/js/site.js`) for all pages.
- **Backend**: sessions, CSRF, admin role checks, PDO prepared statements (`ATTR_EMULATE_PREPARES = false`), JSON errors without PHP warnings, and safe uploads.
- **Hero image fix**: see section 6.

## 2. Changed files

**New**
- `backend/bootstrap.php`, `backend/.htaccess`, `database/.htaccess`
- `backend/config/app.php`, `backend/config/connection.php`, `backend/config/database.example.php`
- `backend/middleware/Auth.php`, `backend/models/StoreSettings.php`, `backend/utilities/Http.php`
- `backend/services/SiteContentService.php`, `UploadService.php`, `CatalogService.php`
- `backend/api/auth/session.php`, `content/public.php`, `content/editor.php`, `content/upload.php`, `categories/admin.php`, `products/catalog.php`
- `public/api/auth.php`, `content.php`, `catalog.php`, `admin/content.php`, `admin/upload.php`, `admin/categories.php`
- `public/admin/content.html`, `public/assets/js/site.js`, `public/assets/js/content-editor.js`, `public/assets/data/site-content.json`
- `public/assets/images/uploads/.htaccess`, `index.html`
- `database/migrations/2026_12_06_001_website_content.sql`
- `docs/implementation-report-2026-12-06.md` (this file)

**Changed**
- All 17 HTML pages (branding, `data-site-*` hooks, notices, admin sidebar entry, Sign out)
- `core.js`, `app.js`, `pos.js`, `admin.js`, `data.js`, `icons.js`, `pwa.js`, `sw.js`, `styles.css`
- `manifest.webmanifest`, `robots.txt`, `assets/icons/*`, `.gitignore`
- `database/schema.sql`, `database/seed.sql`, `database/tests/test_workflows.sql`
- `README.md`, `backend/README.md`, `docs/architecture.md`, `docs/database-design.md`, `docs/user-manual.md`, `docs/SRS.md`

## 3. Database changes

- `categories`: new `description`, `image_path`, `sort_order` columns and index `idx_categories_sort`. `is_active` now means "visible on the website".
- `store_settings`: new JSON keys `site_content_draft` and `site_content_published`, created when an admin first saves. The old placeholder keys `store_name/address/phone/email/hours` are no longer seeded.
- Seed staff accounts are now `admin@janetstore.test` and `cashier@janetstore.test` (passwords still unusable until you set them).
- **New database:** run `schema.sql` then `seed.sql`.
- **Existing database:**
  1. Back up first: `mkdir -p database/backups && mariadb-dump sari_sari_store > database/backups/before-website-content.sql`.
  2. Run `database/migrations/2026_12_06_001_website_content.sql`. It deletes the old store keys only if they still hold the original placeholder text, and lists any it kept.
  3. Rollback: restore the backup.

Full details: `docs/database-design.md` → "Website content".

## 4. Admin guide

See `docs/user-manual.md` → "Admin guide: Website Content". In short:

1. Sign in as admin.
2. Open **Website Content** and edit a tab.
3. Press **Save draft**, then **Preview**.
4. Press **Publish**, or **Discard draft** to throw the changes away.

Categories save immediately.

## 5. Disclaimer-removal report

**Removed**

| Where | Text (before) |
|---|---|
| Home | "Sample catalogue: product names, prices, and availability are placeholders until the store inventory is configured." |
| Products | "Prices are sample placeholders. Availability shown here is demonstration data and is not connected to live stock." |
| Cart | "Demo mode: cart data is saved in this browser only. No order is submitted to a server." |
| Sign-in | "Demo preview only. Login and role permissions require backend authentication." (sign-in now works) |
| Visit Us | "Replace the bracketed details and photo slots …" plus every bracketed placeholder (`[Street / Block & Lot]`, `[Barangay]`, `[City / Municipality]`, `[Opening]`, `[Closing]`, `[Nearby landmark]`, `[Storefront photo]` …), including the footers and top bars of the 7 pages that had them |
| Admin overview | "All dashboard figures and order records are fictional demonstration data …" |
| Admin products, inventory, orders, transactions, payments, users, reports | "Demonstration records only. Changes, permissions, stock movements, and payments are not saved to a server." and the 8 "SAMPLE DATA" badges |
| POS | "DEMO MODE" badge, "Demo receipt preview" title |
| Checkout | the sentence "This demonstration form does not send a real order or payment to the store." (reworded, see below) |
| Order references | the `DEMO-` prefix (now `WEB-`) |
| `data.js` | fictional orders, transactions, payments, users, and sales figures (lists are now empty) |

**Kept (operational; reworded without "demo")**

| Where | Text (now) |
|---|---|
| Checkout | "Pickup only: there is no delivery. Bring your order reference to the counter. Online orders are not sent to the store's system yet." |
| Checkout, GCash | the warning never to share a GCash MPIN, OTP, or password |
| Order status | "Order tracking is not connected to the store yet. Only the last order placed on this device can be shown, and its status will not change." |
| POS receipt | "Not recorded: the sales server is not connected yet, so no transaction was saved and no stock was deducted." |
| Admin reports | "Product and category breakdowns need recorded sales, so they will appear once the store server is connected." |
| Admin forms | the "not connected, nothing was saved" error when saving something whose API does not exist yet |

These stay because removing them would claim that orders or sales are recorded when they are not.

## 6. Hero image: root cause and fix

**Symptom:** the hero photo loaded when the storefront was opened directly but broke after returning from Admin in SPCK Preview.

**Root cause (from the code; the SPCK trigger itself could not be reproduced here):** the old service worker.

1. **Cache-first for everything** (stale-while-revalidate with `ignoreSearch`). Once the worker controlled the page, images came from the cache, and a cache miss combined with a network failure returned `Response.error()`, which shows as a broken image.
2. **All-or-nothing precache** (`cache.addAll(['./', …])`). In a preview server one URL such as `./` can fail, which aborts the whole install and leaves an older worker with an older, incomplete cache in control.
3. **A page is only controlled after its first load.** The first, direct open goes to the network and works. The next navigation (coming back from Admin) is the first one the worker handles, which matches "works directly, breaks after Admin".

**Fix**
- `sw.js` v7 is **network-first**; the cache is used only when the network fails. It ignores the query string only when falling back to a cached page (never for images), never caches `api/`, caches only complete same-origin `200` responses, and uses a tolerant precache (`Promise.allSettled`). The cache name changed, so the old cache is deleted.
- `pwa.js` registers with `updateViaCache: 'none'` and calls `update()`, so a phone that still has the old worker picks up the fix.
- `site.js` adds a one-time hero `onerror` retry with a cache-busting query, as a safety net.
- Asset URLs are built from the script's own location (`StoreApp.assetUrl`), so `admin/` pages and the root resolve the same image path.

**Verification:** see section 7 (Hero).

## 7. Verification report

Automated suite: **135/135 PASS** (0 FAIL). PHP server log: 0 warnings or notices.

| Area | Result | What was checked |
|---|---|---|
| Syntax | PASS | `php -l` on every PHP file; `node --check` on every JS file |
| Links | PASS | 415 local references in HTML/CSS/manifest, 0 broken |
| Branding (15) | PASS | 7 public pages: title and header say Janet Store, old name absent; manifest name |
| Notices (12) | PASS | No sample/demo/placeholder/bracket text on public pages; operational notices still shown; empty details hidden |
| Security (35) | PASS | 401 signed out (editor, publish, draft preview, upload, categories); cashier 403; wrong password; CSRF missing/wrong → 403; malformed JSON 400; non-JSON 415; unknown section 422; wrong method 405; invalid hero/time/email/phone → field errors; external image URL, unknown icon, hiding Home refused; text named .png, PHP named .jpg, GIF → 415; 3.5 MB image → 413; bad purpose 422; rejected uploads leave no file; HTML in a text field shown as text (no XSS); repeated failed logins → 429 |
| Content E2E (32) | PASS | Sign-in redirect back to the editor; values load; required field check; save draft; info, hero (with upload, random file name, preview), footer; reload keeps values; draft not public; admin preview with banner; publish; public header/title/footer/hero/hours/phone updated; unrelated sections unchanged; Visit Us hides empty parts; remove hero image restores the original; nav rename/reorder; Home cannot be hidden; appearance color; category rename + image; hidden category and its products disappear; out of stock from inventory; duplicate category name refused; discard restores published values; uploads only in the uploads folder and served as `image/png` |
| Hero (17) | PASS | Service worker active: (1) opened directly; (2) back from Admin via "Public website", page confirmed SW-controlled; (3) refresh; (4) another page and back; (5) new tab; back from each of 8 admin pages; offline from cache; brand-new visitor; all assets 200 |
| Regression (23) | PASS | Search, category filter, sort, clear; add to cart; cart total; checkout validation; `WEB-` reference and order status; 8 admin pages load without demo wording; admin form validation; POS totals and honest receipt; sign-out → admin pages redirect to sign-in; Sign out button |
| No-PHP preview | PASS | Static server and `file://`: hero, Janet Store name, 9 products load from bundled data; editor says the server is not running; no JS errors |
| Layout | PASS | No horizontal overflow on 17 pages + editor tabs at 360, 768, 1280 px; screenshots reviewed (long store names now truncate in the header) |
| MySQL/MariaDB | **NOT TESTED** | Run the steps in README §2 and §5 in Termux |
| SPCK Editor Preview | **NOT TESTED** | Manual steps below |
| Real Android phone | **NOT TESTED** | Same steps on the phone browser |
| Apache `.htaccess` rules | **NOT TESTED** | `php -S` ignores `.htaccess`; on Apache, open `assets/images/uploads/x.php` and `backend/bootstrap.php` and expect 403/404 |

### Manual test: hero in SPCK Preview

1. Copy the project to the phone and open it in SPCK Editor.
2. If you previewed the old version before, clear the preview's site data once (or use the Chrome menu → Site settings → Storage → Clear) so the old service worker is removed. The new one also replaces it on the next visit.
3. Preview `public/index.html`; confirm the hero photo shows.
4. Tap the menu → **Staff Login** → open any admin page (or open `admin/index.html`), then tap **Public website**. Confirm the hero photo shows.
5. Refresh. Go to Products and back to Home. Close and reopen the preview. Confirm the photo each time.
6. Repeat with Termux running `php -S localhost:8000 -t public`, opening `http://localhost:8000` in Chrome.

Report any failure with the address shown in the address bar and whether you were online.

## 8. Remaining issues

- SQL (schema, seed, migration, tests) not executed on MySQL/MariaDB.
- The order, POS sale, inventory, payment verification, user, and report APIs are not built. Those admin lists are empty while the server runs, and their forms say nothing was saved.
- Product create/edit is not connected (products come from the seed).
- Login throttling is per session; a stronger account/IP limit needs a small table later.
- A database migrated from before today keeps the old `@tindahan.test` staff emails until you update them.
- Two admins saving at the same instant: the second gets "Reload and try again". This is handled in code (compare-and-swap) but was not triggered in the tests.
- One planned test (simulating SPCK's preview server modes with a custom PHP router) was not run because the environment's permission check blocked that command. The hero scenarios were run on the normal PHP server instead.

## 9. Package

`Janet-Store.zip`: the full project, no logs, test databases, uploads, or `config/database.php`.

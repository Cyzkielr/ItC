# Backend

PHP 8.1+ code for Janet Store. This folder is blocked from the web (`.htaccess`). The browser reaches it only through the one-line entry points in `public/api/`.

| Folder / file | Contents |
|---|---|
| `bootstrap.php` | Loads config and classes; turns PHP errors and exceptions into JSON errors (details go to the PHP error log, never to the browser). |
| `config/app.php` | App settings: database (from `config/database.php` or `DB_DSN`/`DB_USER`/`DB_PASS`), session cookie name, upload folder and size limit. |
| `config/database.example.php` | Copy to `config/database.php` (git-ignored) and fill in your credentials. |
| `config/connection.php` | `db()`: one PDO connection with exceptions and real prepared statements. |
| `middleware/Auth.php` | Sessions (HttpOnly, SameSite=Lax, strict mode), CSRF tokens, sign-in with throttling, `requireAdmin()`. |
| `services/SiteContentService.php` | Website Content: field rules, validation, draft/preview/publish/discard. |
| `services/UploadService.php` | Safe image uploads (content type check, size limit, random names). |
| `services/CatalogService.php` | Public catalogue (availability from inventory) and category editing. |
| `models/StoreSettings.php` | Read and compare-and-swap for `store_settings`. |
| `utilities/Http.php` | JSON responses, method checks, JSON body parsing. |
| `api/` | Request handlers, grouped by feature. Empty folders (orders, payments, pos, inventory, reports, transactions, customers) are reserved for those APIs, which are not built yet. |

Every write endpoint requires the `X-CSRF-Token` header (from `GET api/auth.php`) and checks the user's role on the server on every request.

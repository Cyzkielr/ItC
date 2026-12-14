# Backend

PHP 8.1+ code for Janet Store: a modular monolith (one application, split by business area). This folder is blocked from the web (`.htaccess`); the browser reaches it only through the one-line entry points in `public/api/`. Every endpoint is documented in `docs/api.md`; the structure and the locking rules are in `docs/architecture.md`.

| Folder / file | Contents |
|---|---|
| `bootstrap.php` | Loads config and classes; store time zone; turns PHP errors and exceptions into JSON errors (`AppError` → its status and message; anything else → generic 500, details only in the PHP error log). |
| `config/app.php` | Settings: database (from `config/database.php` or `DB_DSN`/`DB_USER`/`DB_PASS`), session cookie and idle timeouts, upload limits, code prefixes, rate limits (`limits`, overridable with `APP_LIMITS` JSON), private storage folder (`APP_STORAGE`). No secrets. |
| `config/database.example.php` | Copy to `config/database.php` (git-ignored) and fill in your credentials. |
| `config/connection.php` | `db()`: one PDO connection, exceptions, real prepared statements; MySQL sessions in +08:00 and READ COMMITTED. |
| `middleware/Auth.php` | Sessions (HttpOnly, SameSite=Lax, strict mode, idle timeout), CSRF, sign-in with throttling (per email, per IP, per session), customer registration, password change, `requireRole/requireStaff/requireAdmin`. |
| `services/` | `ProductService`, `CatalogService` (catalogue, categories), `InventoryService`, `OrderService`, `PaymentService`, `PosService`, `SalesService` (records, receipts), `ReportService` (reports, dashboard), `CustomerService`, `UserService`, `SiteContentService`, `UploadService`. All business rules live here. |
| `models/StoreSettings.php` | Read and compare-and-swap for `store_settings`. |
| `utilities/` | `Http` (JSON responses), `AppError`, `Db` (transactions, FOR UPDATE, deadlock retry), `Input` (validation), `Money` (centavos), `References` (ORD/TXN/JS codes), `RateLimit` (file counters in `storage/`). |
| `api/<area>/` | Request handlers: method, role and CSRF checks, then one service call. |

Rules every handler follows: `POST` only for changes, `X-CSRF-Token` required, role re-read from the database on every request, prices/totals/stock/roles from the browser ignored, every multi-row change inside `Db::transaction()`.

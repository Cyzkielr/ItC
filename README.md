# Janet Store — Sari-Sari Store Website and Management System

Janet Store is a neighborhood sari-sari store website with pickup-only online ordering, plus store operations: point of sale (POS), inventory, manual payment verification (Cash on Pickup and GCash), admin reports, and an admin **Website Content** editor.

**Stack:** HTML, CSS, vanilla JavaScript · PHP 8.1+ (REST-style endpoints, PDO) · MySQL 8.0.16+ or MariaDB 10.5+ (InnoDB). No frameworks, no CDNs.

## Project status

| Part | Status |
|---|---|
| **Current milestone** | **Frontend optimization (2026-12-07):** phone-friendly layouts (no sideways scrolling) and the Admin → Products add/edit/delete prototype. Waiting for review before any further backend or database work. See `docs/frontend-optimization-report-2026-12-07.md`. |
| Frontend (`public/`) | Complete and optimized for phones (320 px and up). Uses the PHP API when it is running; otherwise shows the bundled catalogue so pages still open in a plain preview. |
| Admin → Products (add, edit, delete) | **Frontend prototype only.** Changes are kept in this browser (localStorage) and shown across the site in this browser. Nothing is sent to the server or database. |
| Website Content (admin) | Implemented: database-backed draft → preview → publish, image uploads, category editing. Tested end to end against a SQLite stand-in; **not yet run on MySQL/MariaDB**. |
| Staff sign-in | Implemented (sessions, CSRF, roles). |
| Database (`database/`) | Schema, seed, migrations, and tests written. **Not yet executed on a MySQL/MariaDB server**; run the tests below. |
| Product saving, orders, POS sales, inventory changes, payment verification APIs | Not built yet (backend phase not started). Those screens show records from the server when available and say clearly that nothing was saved. |

See `docs/user-manual.md` (how to use the admin), `docs/architecture.md` (code structure), and `docs/database-design.md` (tables and setup).

## Folder structure

```
public/      Website files (pages, assets, PWA files, api/ entry points)
backend/     PHP code and configuration (blocked from the web)
database/    schema.sql, seed.sql, migrations/, tests/
docs/        SRS, architecture, database design, user manual
```

## 1. Preview the website (no server needed)

Open `public/index.html` in a browser or in SPCK Editor's preview. Browsing, the cart, and checkout work; content comes from `public/assets/data/site-content.json` and the bundled catalogue. Staff features (sign-in, Website Content) need the PHP server and database.

## 2. Set up the database

### On an Android phone (Termux)

SPCK Editor cannot run a database or PHP. Install the free **Termux** app (from F-Droid), then:

```sh
pkg install mariadb php
mysqld_safe &              # starts the MariaDB server (keep Termux open)
mariadb -u $(whoami)       # your Termux user can log in without a password
```

If `mariadb -u $(whoami)` connects, type `exit` and continue. If you see "Can't connect to local server through socket", run `mysqld_safe &` again.

### Create the database

```sh
mariadb -e "CREATE DATABASE sari_sari_store CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
mariadb sari_sari_store < database/schema.sql
mariadb sari_sari_store < database/seed.sql
```

Use `mysql` instead of `mariadb` on MySQL. Add `-u USER -p` if your account needs a password.

**Already have a database from before 2026-12-06?** Back it up, then run the Website Content migration (it only adds columns and removes the old placeholder store settings):

```sh
mkdir -p database/backups && mariadb-dump sari_sari_store > database/backups/before-website-content.sql
mariadb sari_sari_store < database/migrations/2026_12_06_001_website_content.sql
```

### Give the admin account a password

The seeded staff accounts (`admin@janetstore.test`, `cashier@janetstore.test`) cannot sign in until you set a password:

```sh
php -r 'echo password_hash("choose-a-strong-password", PASSWORD_DEFAULT), PHP_EOL;'
mariadb sari_sari_store -e "UPDATE users SET password_hash = 'PASTE_HASH' WHERE email = 'admin@janetstore.test'"
```

You can also change the email to your own: `UPDATE users SET email = 'you@example.com' WHERE email = 'admin@janetstore.test'`.

## 3. Connect PHP to the database

```sh
cp backend/config/database.example.php backend/config/database.php
```

Edit `backend/config/database.php` with your database name, user, and password. On Termux with the default socket login, use:

```php
'dsn' => 'mysql:unix_socket=' . getenv('PREFIX') . '/tmp/mysqld.sock;dbname=sari_sari_store;charset=utf8mb4',
'user' => 'YOUR_TERMUX_USERNAME',   // the output of: whoami
'password' => '',
```

`backend/config/database.php` is git-ignored, so the password never enters the project history. Environment variables `DB_DSN`, `DB_USER`, `DB_PASS` override it.

## 4. Run the site

From the project folder:

```sh
php -S localhost:8000 -t public
```

Open http://localhost:8000. Staff sign-in: http://localhost:8000/login.html. Website Content: **Admin → Website Content**.

Uploaded images are saved in `public/assets/images/uploads/` (git-ignored; back this folder up together with the database). The folder's `.htaccess` stops anything in it from running as code on Apache. If you deploy with nginx, add the equivalent rule (no PHP handling for that folder).

## 5. Run the database tests

```sh
sh database/tests/run_tests.sh
```

The runner builds a **separate, disposable** database called `sari_sari_store_test` (it refuses any name not ending in `_test`), loads schema → seed (twice) → test procedures, runs the workflow checks, then the concurrency checks with PHP. It never touches `sari_sari_store`.

On Termux, if PHP cannot find the database socket:

```sh
DB_USER=$(whoami) DB_SOCKET=$PREFIX/tmp/mysqld.sock sh database/tests/run_tests.sh
```

Please record the result (server version and pass/fail) in the "Verified results" table in `docs/database-design.md`.

## Rules that must not change without approval

- Pickup only (no delivery). Payment: **Cash on Pickup** and **GCash with manual staff verification** only. No Maya, no payment gateway, no refunds yet.
- Never ask for or store a GCash MPIN, OTP, or password. A reference number alone is not proof of payment.
- Orders and transactions are separate records.
- No maps anywhere. No promotions or testimonials. No emojis as icons (use the local SVG icons).
- Authorization, prices, totals, and stock are always decided by the server, never by the browser.

## Troubleshooting

| Problem | Fix |
|---|---|
| Website Content says "The store server is not running" | Start `php -S localhost:8000 -t public` and open the site through that address, not as a file. |
| "Could not connect to the database" | Check `backend/config/database.php` and that MariaDB is running (`mysqld_safe &`). |
| Sign-in says the email or password is wrong | Set the password hash as shown in step 2. After 5 wrong tries, wait one minute. |
| Image upload is refused | Use JPG, PNG, or WebP, at most 2 MB. |
| Phone still shows the old page after an update | Refresh once; the service worker checks the network first. |
| `ERROR 1146 ... refusing_to_run__database_name_must_end_in__test` | The tests were pointed at a non-test database. Use the runner. |
| `Can't connect to local server through socket` | Start the server (`mysqld_safe &` on Termux). |

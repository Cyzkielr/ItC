# Janet Store API

REST-style JSON endpoints in `public/api/` (one-line entry files; the code is in `backend/api/`).
All responses are JSON:

```json
{ "ok": true, ...data }
{ "ok": false, "error": { "code": "INSUFFICIENT_STOCK", "message": "…", "fields": { "12": "Only 2 left of Piattos." } } }
```

**Rules for every request**

- `GET` reads; `POST` changes something. Every `POST` body is JSON (`Content-Type: application/json`, max 4–32 KB) with an `action`, except image uploads (multipart).
- Every `POST` needs the session's CSRF token in the `X-CSRF-Token` header. `GET api/auth.php` returns it (and every response that changes the session returns a new one).
- The server checks the signed-in user's role on every request (re-read from the database), and recalculates every price, total and stock figure. Prices, totals, stock or roles sent by the browser are ignored.
- Money is returned as numbers in pesos (`18.5`); dates as store time (Philippines, UTC+8) `"2026-12-14 09:30:00"`.

| Status | Meaning |
|---|---|
| 400 `BAD_JSON` | Body is not a JSON object |
| 401 `NOT_SIGNED_IN` | Sign in first (also after the session times out or the account is deactivated) |
| 403 `FORBIDDEN` / `CSRF_FAILED` | Wrong role / missing or wrong CSRF token |
| 404 | Record not found (or not yours) |
| 405 | Wrong method |
| 409 | Business rule refused it (`INSUFFICIENT_STOCK`, `ORDER_ALREADY_PAID`, `DUPLICATE_REFERENCE`, …) |
| 413 / 415 | Body or upload too large / wrong content type or not an image |
| 422 `VALIDATION_FAILED` | Field errors in `error.fields` |
| 429 `TOO_MANY_ATTEMPTS` / `TOO_MANY_ORDERS` | Rate limit (see `backend/config/app.php` → `limits`) |
| 500 / 503 | Server or database problem (details only in the PHP error log) |

## Public

| Endpoint | Who | Description |
|---|---|---|
| `GET health.php` | anyone | `{ database: "ok" }` |
| `GET catalog.php` | anyone | `{ categories, products }` — visible categories and active products. Product: `id, sku, name, description, unit, price, demoPrice, categoryId (slug), image, available, inStock`. `available` = on hand − reserved. |
| `GET content.php` | anyone | Published website content (`?version=draft` for admins). |
| `GET auth.php` | anyone | `{ user: {name, email, role, phone} \| null, csrfToken }` |
| `POST auth.php` `login` | anyone | `{ email, password }`. 5 failures per email in 15 min → 429. |
| `POST auth.php` `register` | anyone | `{ name, email, phone, password }` → customer account, signed in. Role is always `customer`. |
| `POST auth.php` `logout` | anyone | Ends the session. |
| `GET orders.php?reference=&phone=` | anyone | `{ order }` customer view. Your own orders (signed in) need no phone. Wrong phone and unknown reference give the same 404. |
| `POST orders.php` `place` | anyone | `{ items: [{productId, quantity 1-99}], paymentMethod: "cash"\|"gcash", name, phone (guests only), notes? }` → `{ order }`. Reserves the stock; payment starts unpaid. |
| `POST orders.php` `cancel` | order owner | `{ reference, phone? }` — only while pending/confirmed/ready **and unpaid**. Releases the reservations. |
| `GET account.php` | customer | `{ profile, orders }` |
| `POST account.php` `update` | customer | `{ name, phone }` |
| `POST account.php` `password` | customer | `{ currentPassword, newPassword }` |

Customer order view: `reference, status, createdAt, name, phone (masked), items[{name, sku, unitPrice, quantity, lineTotal}], total, paymentMethod, paymentStatus, history[{status, at}], canCancel, notes`.
`paymentStatus`: `unpaid` (cash not collected), `pending` (GCash not verified), `verified` (paid), `rejected`, `void` (cancelled before payment).

## Staff (cashier and admin)

| Endpoint | Description |
|---|---|
| `GET admin/orders.php?status=&q=&from=&to=` | Order list. `status` can be `active` (pending + confirmed + ready). |
| `GET admin/orders.php?id=` | Full order: items, payments (with who recorded them), status history. |
| `POST admin/orders.php` `status` | `{ id, status: "confirmed"\|"ready" }` (pending→confirmed→ready, or pending→ready). |
| `POST admin/orders.php` `collect` | `{ id, method: "cash"\|"gcash", gcashReference (GCash), complete? }` — payment at the counter; with `complete: true` the pickup is completed in the same transaction. If the customer pays with the other method, a new verified attempt is recorded and the unused one is marked rejected. |
| `POST admin/orders.php` `complete` | `{ id }` — needs a verified payment. Deducts on-hand and reserved stock. |
| `POST admin/orders.php` `cancel` | `{ id }` — unpaid active orders only. |
| `GET admin/payments.php?channel=&method=&status=&from=&to=&q=` | Sales & Payments: transactions with their payment attempts. |
| `GET admin/payments.php?id=` or `?reference=TXN-…` | One transaction with items (receipt). |
| `POST admin/payments.php` `review` | `{ paymentId, decision: "verified"\|"rejected", gcashReference? }` — GCash needs the reference number (from the store's GCash history) to be verified. Amount must equal the total; a cancelled order cannot be paid; one verified payment per transaction; a GCash reference can be used once. |
| `GET admin/pos.php` | Active products with `available` stock (hidden categories included). |
| `POST admin/pos.php` `sale` | `{ items, paymentMethod, cashReceived? (cash), gcashReference?, gcashVerified? (GCash) }` → `{ sale }` receipt (with `change` when `cashReceived` was sent). Cash is verified by the cashier; GCash is verified only with `gcashVerified: true` + reference, otherwise pending. |
| `GET admin/inventory.php` | `{ levels }`: `onHand, reserved, available, lowStockThreshold, lowStock` per product. |
| `GET admin/inventory.php?view=movements&productId&type&from&to&limit` | Stock history (max 1000, newest first). |
| `POST admin/inventory.php` `adjust` | `{ productId, type: "stock_in"\|"adjustment", quantity, reason }` — stock in > 0; a correction needs a reason; stock never below 0 or below the reserved amount. |
| `POST admin/inventory.php` `threshold` | **Admin only.** `{ productId, lowStockThreshold }` |

## Admin only

| Endpoint | Description |
|---|---|
| `GET admin/dashboard.php` | Today's sales, last 7 days, open orders by status, GCash to verify, low stock, recent orders. |
| `GET admin/products.php` | All products (archived too) with stock. |
| `POST admin/products.php` `create` / `update` | `{ id (update), name, sku? (empty = next JS-###), categoryId (slug), unit, price, description?, image?, active?, lowStockThreshold? }` |
| `POST admin/products.php` `delete` | `{ id }` → `result: "deleted"` (never used) or `"archived"` (has history). |
| `POST admin/products.php` `activate` / `archive` | `{ id }` |
| `GET/POST admin/categories.php` | `update` (website fields), `create` `{ name, slug? }`, `delete` `{ id }` (no products only). |
| `POST admin/upload.php` | multipart `image`, `purpose` (`product`, `category`, `logo`, `hero`, `store`, `visit`). JPG/PNG/WebP ≤ 2 MB, checked by content. Returns `{ path }`. |
| `GET/POST admin/content.php` | Website Content draft / publish (see `docs/user-manual.md`). |
| `GET admin/reports.php?type=sales&period=daily\|weekly\|monthly&from&to` | Rows per period (POS, online, total, cash, GCash, awaiting verification), totals, products and categories sold. |
| `GET admin/reports.php?type=inventory&from&to` | Levels now, stock value at current prices, movement totals in the period. |
| `GET admin/reports.php?type=transactions&from&to` | Every transaction in the period. |
| `GET admin/users.php` · `?customerId=` | All accounts · one customer with order history. |
| `POST admin/users.php` | `create` `{ name, email, role: cashier\|admin, password }`, `activate`/`deactivate` `{ id }`, `role` `{ id, role }`, `password` `{ id, password }`. You cannot deactivate or demote yourself or the last active admin. |

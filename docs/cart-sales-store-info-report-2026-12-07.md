# Janet Store — Cart Photos, Sales & Payments, Store Address and Hours (2026-12-07, fourth pass)

Scope: **frontend only**. A folder comparison against the previous package confirms that `backend/`, `database/`, and `public/api/` are unchanged. No feature here is connected to a working backend unless stated.

## Modified and added files

| File | Change |
|---|---|
| `public/admin/sales-payments.html` | **New.** Sales & Payments page: overview, filters, transaction list, details and GCash review dialogs |
| `public/admin/transactions.html`, `public/admin/payments.html` | Replaced by short redirect pages to Sales & Payments (`payments.html` opens it filtered to pending payments), so old links and bookmarks keep working |
| `public/admin/index.html`, `products.html`, `inventory.html`, `orders.html`, `users.html`, `reports.html`, `content.html` | Sidebar: one "Sales & Payments" entry instead of "Transactions" and "Payments"; the dashboard's "Verify payments" button opens Sales & Payments filtered to pending payments |
| `public/assets/js/admin.js` | The separate `transactions()` and `payments()` screens are replaced by `salesPayments()`, with helpers to pair transactions with their payment attempts, a details dialog, and the GCash review (refused honestly while not connected) |
| `public/assets/js/core.js` | `StoreApp.api.getSalesRecords()` returns `{ transactions, payments, connected }`; `connected: false` until the endpoints exist |
| `public/assets/js/app.js` | Cart lines show the product photo |
| `public/assets/js/site.js` | Marks the temporary test address wherever it is shown |
| `public/assets/data/site-content.json` | `info.address` "124 Conch Street, Bikini Bottom"; `openingTime` "07:00"; `closingTime` "22:00" (days left empty) |
| `public/assets/css/styles.css` | Cart thumbnails, Sales & Payments layout, test-address note, store-card label size |
| `public/sw.js` | Cache v11; precaches `admin/sales-payments.html` |
| `docs/*`, `README.md` | This report, manual, architecture, status |

## 1. Product photos in the cart

- Every cart line shows a 64 px thumbnail (52 px on phones of 360 px or less) beside the name. It is the **same catalogue photo file** (`product.image`), with no extra copies or mappings.
- The thumbnail is a white tile, `object-fit: contain`, so photos are never stretched. A missing photo shows the shared placeholder.
- Quantity buttons, Remove, the subtotal, and Checkout are unchanged.

## 2. Sales & Payments

- **One page, two kinds of records.**
  - A **transaction** is the sale: reference, items, total, channel, and date.
  - A **payment** is how the sale was paid: method, amount, reference, status, and verification. A sale may have several payment attempts.
  - The page pairs each transaction with its attempts for display only. Nothing is merged: the database's separate `transactions` and `payments` tables, and their API split, stay as they are.
- **Overview:**
  - Shows recorded transactions and pending, verified, and rejected payments.
  - While the services are not connected (now), each box shows **"—"** with a note. Zero would wrongly suggest real data.
- **Table:** one row per transaction showing:
  - its reference and date;
  - customer or order;
  - channel (POS or online pickup);
  - total;
  - payment method and reference;
  - payment status, from the latest attempt;
  - Details, and Review for pending GCash only.

  A GCash payment that has no transaction yet still gets its own row, so it can be reviewed. On phones and tablets each row becomes a card.
- **Filters and search:**
  - Filters for channel, method, status, and date.
  - A search box for transaction, order, and payment references and customer names.
  - Filters can be set from a link (for example `?status=pending`).
- **Details dialog:**
  - The sale: reference, date, channel, customer or order, and cashier.
  - Items with quantity, price each, and line total, plus the transaction total.
  - The payment: method, amount, reference, status, verification (who and when), and note.
  - Earlier attempts (payment history).
- **GCash review:** keeps every manual-verification rule:
  - Check the store's own GCash account history.
  - Confirm the reference and the exact amount.
  - A reference number or a screenshot is not proof of payment.
  - Never ask for an MPIN, OTP, or password.
  - Payment status is separate from pickup status.

  **Mark as verified** and **Reject** are refused with "not available yet, nothing was saved", because there is no payment endpoint. Cash on pickup stays **Unpaid** and has no review button.
- **Access:** unchanged.
  - Signed-out visitors and cashiers are sent to sign-in, so only admins can open the page.
  - The real permission check for verifying must also run on the server when that endpoint is built.

## 3. Temporary address and 4. Hours

- `site-content.json` now holds the address "124 Conch Street, Bikini Bottom" and hours 07:00–22:00. Open and closed days stay empty.
- **Where they appear:**
  - The home Location and Hours boxes.
  - The home store section ("Find us" and "Store hours").
  - The Visit Us store card.
  - The footer contact line.
  - The Website Content editor (verified with the PHP server).
- **The test-address note:** wherever the address is shown, the site adds "Temporary test address, not the real store location" (in the footer: "(temporary test address)").
  - The note comes from a one-line list in `site.js`, so the address field holds only the address.
  - When an admin enters a different address, the note disappears. This was tested.
- **Hours:** displayed as **7:00 AM – 10:00 PM** using the existing time formatting.
- **Server mode:** if a database already has *published* store information, the published values win, as before.

## Checks performed

| Check | Result |
|---|---|
| Sales & Payments, cart photos, address and hours (static server; test-only records injected for the Sales & Payments table, never shipped) | **PASS** 92/92 (table below) |
| With the PHP server: editor shows the address and 07:00–22:00 with empty days; the address can be edited and previewed (note gone for another address); Visit Us shows the address, note, and hours; signed-out and cashier users are sent to sign-in; admin sees the honest not-connected state | **PASS** 6/6 |
| Responsive audit: 17 pages × 11 viewports (320–1280 px, landscape, short), 451 states, including Sales & Payments details and review dialogs and the cart with photos | **PASS**: 0 overflow, 0 sideways scrolling, 0 clipping, 0 content under the bottom bar, 0 console errors, no tap targets under 40 px apart from the logo, no text under 11 px |
| Regression suite with the PHP server (branding, notices, security, Website Content, hero image, navigation, cart, checkout, order status, sign-in, admin pages including Sales & Payments, POS) | **PASS** 133/133, 0 PHP warnings |
| Catalogue (46), product Add/Edit/Delete (180), long names (35), hero (60 static, 12 with PHP) | **PASS** |
| Local references | **PASS**: 392 checked, 0 broken |
| JS syntax, JSON, HTML structure | **PASS** |
| Backend, database, and API folders unchanged | **PASS** |
| SPCK Preview on a physical Android phone | **NOT TESTED** |

**Sales & Payments, cart, and store-info tests**

| Test | Result |
|---|---|
| every admin page has one "Sales & Payments" entry and no old Transactions/Payments entries | PASS |
| Sales & Payments is marked as the current page | PASS |
| old transactions.html redirects to Sales & Payments | PASS |
| old payments.html redirects to Sales & Payments filtered to pending | PASS |
| dashboard "Verify payments" opens Sales & Payments (pending) | PASS |
| not connected: overview shows "—", never invented zeros | PASS |
| not connected: honest note is shown | PASS |
| not connected: table explains why it is empty | PASS |
| [1280] overview counts come from the records (3 transactions; 2 pending, 1 verified, 1 rejected payments) | PASS |
| [1280] one row per transaction, plus the GCash payment that has no transaction yet | PASS |
| [1280] a transaction shows its latest payment attempt (pending GCash), not the rejected one | PASS |
| [1280] Review button only on pending GCash payments | PASS |
| [1280] cash on pickup stays Unpaid and has no review action | PASS |
| [1280] filter: channel POS | PASS |
| [1280] filter: method cash | PASS |
| [1280] filter: status pending | PASS |
| [1280] filter: date | PASS |
| [1280] search by customer | PASS |
| [1280] search by payment reference | PASS |
| [1280] details: sale info, items with prices and totals, overall total | PASS |
| [1280] details: payment method, amount, reference, status, verification | PASS |
| [1280] details: earlier rejected attempt with who/when and note | PASS |
| [1280] details dialog fits the screen | PASS |
| [1280] "Review payment" from details opens the GCash checklist | PASS |
| [1280] review keeps the manual GCash rules | PASS |
| [1280] Mark as verified is refused honestly (no fake success) | PASS |
| [1280] record unchanged after the refused verification | PASS |
| [1280] cash details: unpaid until paid at the counter, no review button | PASS |
| [1280] filters can be preset from the link | PASS |
| [390] overview counts come from the records (3 transactions; 2 pending, 1 verified, 1 rejected payments) | PASS |
| [390] one row per transaction, plus the GCash payment that has no transaction yet | PASS |
| [390] a transaction shows its latest payment attempt (pending GCash), not the rejected one | PASS |
| [390] Review button only on pending GCash payments | PASS |
| [390] cash on pickup stays Unpaid and has no review action | PASS |
| [390] filter: channel POS | PASS |
| [390] filter: method cash | PASS |
| [390] filter: status pending | PASS |
| [390] filter: date | PASS |
| [390] search by customer | PASS |
| [390] search by payment reference | PASS |
| [390] details: sale info, items with prices and totals, overall total | PASS |
| [390] details: payment method, amount, reference, status, verification | PASS |
| [390] details: earlier rejected attempt with who/when and note | PASS |
| [390] details dialog fits the screen | PASS |
| [390] "Review payment" from details opens the GCash checklist | PASS |
| [390] review keeps the manual GCash rules | PASS |
| [390] Mark as verified is refused honestly (no fake success) | PASS |
| [390] record unchanged after the refused verification | PASS |
| [390] cash details: unpaid until paid at the counter, no review button | PASS |
| [390] filters can be preset from the link | PASS |
| [320] cart every line has its own product photo from assets/images/products | PASS |
| [320] cart photos load, contain-fit, same size | PASS |
| [320] cart subtotal | PASS |
| [320] cart quantity + updates subtotal | PASS |
| [320] cart remove works; photos stay matched | PASS |
| [320] cart no sideways scrolling | PASS |
| [320] cart checkout still works from the cart | PASS |
| [390] cart every line has its own product photo from assets/images/products | PASS |
| [390] cart photos load, contain-fit, same size | PASS |
| [390] cart subtotal | PASS |
| [390] cart quantity + updates subtotal | PASS |
| [390] cart remove works; photos stay matched | PASS |
| [390] cart no sideways scrolling | PASS |
| [390] cart checkout still works from the cart | PASS |
| [768] cart every line has its own product photo from assets/images/products | PASS |
| [768] cart photos load, contain-fit, same size | PASS |
| [768] cart subtotal | PASS |
| [768] cart quantity + updates subtotal | PASS |
| [768] cart remove works; photos stay matched | PASS |
| [768] cart no sideways scrolling | PASS |
| [768] cart checkout still works from the cart | PASS |
| [1280] cart every line has its own product photo from assets/images/products | PASS |
| [1280] cart photos load, contain-fit, same size | PASS |
| [1280] cart subtotal | PASS |
| [1280] cart quantity + updates subtotal | PASS |
| [1280] cart remove works; photos stay matched | PASS |
| [1280] cart no sideways scrolling | PASS |
| [1280] cart checkout still works from the cart | PASS |
| cart: a missing photo falls back to the placeholder | PASS |
| [390] Visit Us: address, test-address note, and hours 7:00 AM – 10:00 PM | PASS |
| [390] Visit Us: no invented days (no "Closed" row, no day names) | PASS |
| [390] Visit Us: the "coming soon" panel is gone now that details exist | PASS |
| [390] Home facts: same address (with note) and hours | PASS |
| [390] Home store section: same address and hours | PASS |
| [390] Footer: address marked as a temporary test address | PASS |
| [1280] Visit Us: address, test-address note, and hours 7:00 AM – 10:00 PM | PASS |
| [1280] Visit Us: no invented days (no "Closed" row, no day names) | PASS |
| [1280] Visit Us: the "coming soon" panel is gone now that details exist | PASS |
| [1280] Home facts: same address (with note) and hours | PASS |
| [1280] Home store section: same address and hours | PASS |
| [1280] Footer: address marked as a temporary test address | PASS |
| no JavaScript errors | PASS |

## Not verified / for the backend phase

- There are no transaction or payment endpoints yet. When they are built, load both lists in `StoreApp.api.getSalesRecords()` (core.js) and return `connected: true`. The page expects these fields:
  - transactions: `reference, orderReference, customer, createdAt, channel, total, items[]{name, qty, price, lineTotal}`
  - payments: `reference, transactionReference or orderReference, method, amount, status (unpaid|pending|verified|rejected), attempt, createdAt, verifiedBy, verifiedAt, note`
- Verify and Reject need a payment-verification endpoint with a server-side role check and an audit trail.
- The test address and hours are presentation values. Replace them in Website Content when the real details are known; the test note then goes away by itself.

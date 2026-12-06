# Janet Store — Frontend Optimization Report (2026-12-07)

Scope: **frontend only**. No PHP, API, SQL, schema, migration, seed, or authentication file was created or changed in this phase (checked with a folder comparison against the 2026-12-06 package: every changed file is under `public/` and none is in `public/api/`).

Labels: **PASS** = executed here and passed · **FAIL** = executed and failed · **NOT TESTED** = not executed (manual steps given).

How it was tested: Chromium (Playwright) with phone emulation (touch, mobile viewport). The responsive audit used a plain static server (no PHP), like SPCK Preview, with **test-only** staff records injected into the page so the admin tables had rows to lay out. Those records are not in the project. The Website Content editor and the earlier regression suite were also run with the PHP server and a SQLite stand-in database. That was verification only: nothing on the server side changed.

## Discrepancy between the handoff and the project

This phase's instructions say the backend and database have not started. The project already contains a small backend slice from 2026-12-06: staff sign-in, website content, the read-only catalogue API, and category columns. It was left exactly as it was. The rest of the backend has **not** started: product saving, orders, POS sales, inventory, payments, users, and reports.

## 1. Frontend audit (before changes)

Measured at 320–1280 px plus landscape and short screens (440 page states).

| Problem | Where | Widths |
|---|---|---|
| Wide tables had to be scrolled sideways (`min-width: 540px` inside a scrolling panel) | 8 admin pages (dashboard, products, inventory, orders, transactions, payments, users, reports) | 320–768, landscape |
| Admin navigation turned into a strip of 11 links that had to be swiped sideways | 9 admin pages | ≤ 900 |
| Home category tiles were a sideways-scrolling strip | Home | ≤ 640 |
| Website Content tabs (9) were a sideways-scrolling strip | Admin → Website Content | all |
| Product Management: "Add product" only checked fields and then said it was not available; there was no Edit or Delete | Admin → Products | all |
| Cart lines squeezed the product name into a narrow column ("Potato / Chips / Small / pack…") | Cart | ≤ 480 |
| Dialogs: on short or landscape screens the Save/Cancel buttons scrolled out of view; no handling for the Android keyboard | All admin dialogs | short, landscape |
| Small text: bottom-bar labels 9 px, brand tagline 9 px, table headings 10 px, status badges 10 px, category labels 10 px, dashboard notes 10 px | Public and admin | all |
| Small touch targets: light buttons ~36 px tall, staff header links 35 px, sidebar links 39 px, dialog close 38 px, cart quantity buttons 38 px, "View all" 35 px | Public and admin | all |
| Store name cut to "Janet …" in the phone header | Public pages | 320–360 |
| Fixed bottom bars ignored the phone's safe area (gesture bar) | Public bottom bar, POS bar, toast | phones |

No page-level horizontal overflow, no console errors, and no failed asset requests were found before or after.

## 2. Implementation summary

- **Tables become cards on narrow panels.**
  - Every admin table switches to one card per record when its panel is narrower than 800 px (two cards side by side on tablets).
  - Each card shows its title, "Label: value" lines, and a full-width actions row. No column or action is hidden.
  - Built with a CSS container query, so the switch depends on the space the table actually has.
  - Cells carry `data-label`, and ARIA roles keep the table structure for screen readers.
- **Admin sections menu.** On screens ≤ 900 px, the sidebar becomes one "Sections: Products" button that opens a two-column list of every admin page. Escape closes it. Without JavaScript the full list stays visible.
- **No sideways strips:**
  - Home categories use a 3-column grid on phones.
  - Website Content tabs wrap onto extra lines.
  - Cart lines put the name on its own row.
- **Dialogs fit the screen.**
  - The header stays at the top, the body scrolls, and Cancel and Save stay visible at the bottom.
  - Heights use `dvh`, and the viewport meta has `interactive-widget=resizes-content`, so Android Chrome shrinks the page above the keyboard.
  - Tested at 320×300, 360×340, and 412×380 with a field focused.
- **Touch targets** of 44 px or more for buttons, staff links, sidebar links, dialog close buttons, cart quantity buttons, and tabs.
- **Readable text.** Nothing smaller than 11 px; uppercase labels are 11 px and other small text is 11.5–12 px.
- **Long text wraps:** order references, emails, and names.
- **Headers.** The store name fits at 320 px. On staff pages with Sign out at ≤ 374 px, the logo stands alone and the name stays available to screen readers.
- **Safe-area insets** for the bottom bar, POS bar, toast, and footer padding.
- **Focus outlines** on buttons, plus visible disabled states. Reduced motion is respected.
- **Service worker** cache bumped to v8; the new placeholder image is precached.

The design was kept as it was: same palette, fonts, glass panels, banig stripe, and icons. New pieces reuse the existing tokens: teal primary, orange for destructive actions, and a gold note.

## 3. Product Management (frontend prototype)

Admin → Products now has **Add product**, and **Edit** and **Delete** on every product.

- **Add / Edit form.**
  - Fields:
    - product name*
    - SKU*: unique, letters, numbers, dashes, and dots, saved in capitals
    - category*
    - selling unit*
    - price*: above 0, up to 2 decimals, no ₱ sign or commas
    - availability: In stock / Out of stock
    - optional photo
  - These are exactly the fields of the existing product model (`id, sku, name, unit, price, categoryId, image, inStock`); no description field was invented.
  - Errors appear under each field, and the first wrong field gets focus.
  - **Photo:** JPG, PNG, or WebP up to 5 MB. It is previewed before saving and shrunk to at most 600 px so it fits in browser storage. Without a photo, a plain placeholder picture is used. Text files and fake images are refused with a message.
  - Cancel, ×, or Escape closes the form without changing anything.
- **Delete.** A confirmation dialog shows the product's photo, name, SKU, and price. Cancel has the focus and is placed at the opposite end from the orange "Delete product" button. Double taps delete only once. If the product was already removed in another tab, you get a clear message.
- **Cart.** Deleting a product that is in this device's cart warns you and removes it from the cart; the rest of the cart is kept.
- **Updates everywhere in this browser:** the admin list and count, category counts, dashboard product count, public catalogue, home featured products, and POS.
- **Undo all product changes.** Shown only when there are changes, after a confirmation. It brings back the original catalogue.
- **Storage:** browser localStorage key `store_prototype_products`, holding a list of differences on top of the catalogue (added, changed, removed).
  - Broken saved data is ignored, and unsafe image paths are dropped.
  - Saved names are shown as text, never as HTML.
  - Changes from another tab are picked up automatically (tested: deleting in one tab updated the list in a second tab).
- **Honesty.** A note on the page says the changes stay in this browser and are not sent to the store's system. Toasts say "…in this browser's catalogue". With the PHP server running, the browser still sends **no** write requests (checked: no POST/PUT/DELETE during add, edit, or delete; only the existing read-only `catalog.php`).

## 4. Changed files

| File | Change |
|---|---|
| `public/assets/js/core.js` | `StoreApp.prototypeProducts` (browser-local product changes, applied whenever the catalogue loads); admin sections menu |
| `public/assets/js/admin.js` | Tables output `data-label`, ARIA roles, card title and actions cells, `setRows()`; product list with Edit and Delete; add/edit form with validation and photo preview; delete and undo confirmations |
| `public/assets/js/icons.js` | Added `pencil` and `rotate-ccw` icons |
| `public/assets/css/styles.css` | Card tables (container query), sections menu, dialog layout, touch targets, text sizes, category grid, cart lines, editor tabs, narrow headers, safe areas, product management styles |
| `public/admin/products.html` | Prototype note, toolbar, catalogue panel with count, new product form, delete and confirm dialogs |
| `public/assets/images/products/placeholder.svg` | New: picture for products without a photo |
| `public/sw.js` | Cache v8; placeholder precached |
| All 17 pages (`*.html`, `admin/*.html`) | Viewport meta adds `interactive-widget=resizes-content` (keyboard-friendly dialogs) |
| `docs/*`, `README.md` | This report, user manual, architecture notes, status |

## 5. Responsive test matrix

States per width: every page by default, plus the menu open on public pages, the cart with items, checkout errors, order status with an order, the POS receipt, admin dialogs (add product, product errors, delete, stock adjustment, add user, payment review), and the admin sections menu open.

| Viewport | Pages / states | Page overflow | Sideways-scrolling areas | Clipped or off-screen content | Content hidden by bottom bar | Console errors / failed requests | Result |
|---|---|---|---|---|---|---|---|
| 320 px | 17 pages / 42 states | 0 | 0 (before: 23) | 0 | 0 | 0 | PASS |
| 360 px | 17 pages / 42 states | 0 | 0 (before: 23) | 0 | 0 | 0 | PASS |
| 375 px | 17 pages / 42 states | 0 | 0 (before: 23) | 0 | 0 | 0 | PASS |
| 390 px | 17 pages / 42 states | 0 | 0 (before: 23) | 0 | 0 | 0 | PASS |
| 412 px | 17 pages / 42 states | 0 | 0 (before: 23) | 0 | 0 | 0 | PASS |
| 480 px | 17 pages / 42 states | 0 | 0 (before: 23) | 0 | 0 | 0 | PASS |
| 768 px | 17 pages / 42 states | 0 | 0 (before: 21) | 0 | 0 | 0 | PASS |
| 1024 px | 17 pages / 42 states | 0 | 0 (before: 0) | 0 | 0 | 0 | PASS |
| 1280 px | 17 pages / 42 states | 0 | 0 (before: 0) | 0 | 0 | 0 | PASS |
| 740×360 (landscape) | 17 pages / 42 states | 0 | 0 (before: 21) | 0 | 0 | 0 | PASS |
| 360×560 (short) | 17 pages / 42 states | 0 | 0 (before: 23) | 0 | 0 | 0 | PASS |

Also checked:

| Check | Result |
|---|---|
| Admin tables show as cards at ≤ 480 px; two cards side by side at 768 px; normal table at 1280 px | PASS (screenshots reviewed) |
| Website Content editor (PHP server running) at 320, 390, 1280 px: no overflow, no sideways strip | PASS |
| Touch targets under 40 px: 2,913 before → only the logo link remains (39 px tall, 34 px below 375 px width) | PASS |
| Text under 11 px: 3,299 occurrences before → 0 | PASS |
| SPCK Editor Preview on a real Android phone | **NOT TESTED** (see manual steps) |
| Physical Android keyboard with dialogs | **NOT TESTED** on a device (emulated keyboard heights PASS) |

## 6. Product interaction test report

Run at 390×844, 320×640, 1280×900, and 740×360 landscape: **172/172 PASS**, with no console errors.

| Test | Expected | Actual | Result |
|---|---|---|---|
| form usable with the keyboard open (320×300, 360×340, 412×380) | focused field, Cancel and Add visible on screen | as expected (3 phone sizes) | PASS |
| list loads | 9 products listed with Edit and Delete | as expected (390, 320, 1280, landscape 740x360) | PASS |
| add dialog opens | Add product form opens with focus in name | as expected (390, 320, 1280, landscape 740x360) | PASS |
| add dialog fits the screen | dialog inside the viewport | as expected (390, 320, 1280, landscape 740x360) | PASS |
| reject empty product | 5 field messages, nothing saved | as expected (390, 320, 1280, landscape 740x360) | PASS |
| reject duplicate SKU and bad price | SKU says it is used by Potato Chips; price explains format | as expected (390, 320, 1280, landscape 740x360) | PASS |
| reject negative price | price error | as expected (390, 320, 1280, landscape 740x360) | PASS |
| reject a fake image | message: file could not be read | as expected (390, 320, 1280, landscape 740x360) | PASS |
| reject a text file | message: JPG, PNG, or WebP | as expected (390, 320, 1280, landscape 740x360) | PASS |
| reject an image over 5 MB | message: larger than 5 MB | as expected (390) | PASS |
| image preview before saving | preview shows the photo, resized to ≤600 px | as expected (390, 320, 1280, landscape 740x360) | PASS |
| nothing saved before pressing Add | still 9 products | as expected (390, 320, 1280, landscape 740x360) | PASS |
| add a valid product | dialog closes, 10 products, new row shown, count updated | as expected (390, 320, 1280, landscape 740x360) | PASS |
| add feedback | toast says added in this browser | as expected (390, 320, 1280, landscape 740x360) | PASS |
| focus returns to the new row | focus on its Edit button | as expected (390, 320, 1280, landscape 740x360) | PASS |
| category counts update | Beverages now has 2 products | as expected (390, 320, 1280, landscape 740x360) | PASS |
| edit form is filled | name, SKU, unit, price of Soft Drink | as expected (390, 320, 1280, landscape 740x360) | PASS |
| cancel an edit | no change to the list or the saved data | as expected (390, 320, 1280, landscape 740x360) | PASS |
| reopened edit shows saved values, not the cancelled ones | Soft Drink / 25 | as expected (390, 320, 1280, landscape 740x360) | PASS |
| Escape closes the form | dialog closed | as expected (390, 320, 1280, landscape 740x360) | PASS |
| edit a product | row shows new name, unit, price | as expected (390, 320, 1280, landscape 740x360) | PASS |
| only the selected product changed | other rows identical | as expected (390, 320, 1280, landscape 740x360) | PASS |
| delete asks first and names the product | dialog names Bath Soap and SKU-006; Cancel focused | as expected (390, 320, 1280, landscape 740x360) | PASS |
| Delete is apart from Cancel and styled as destructive | ≥ 8 px apart, orange button | as expected (390, 320, 1280, landscape 740x360) | PASS |
| cancel deletion | Bath Soap still listed | as expected (390, 320, 1280, landscape 740x360) | PASS |
| delete warns about the cart on this device | mentions the cart | as expected (390, 320, 1280, landscape 740x360) | PASS |
| delete after confirmation | Bath Soap gone, 9 products, toast | as expected (390, 320, 1280, landscape 740x360) | PASS |
| double tap deletes once; cart cleaned; other cart items kept | cart = {'p-chips': 1} | as expected (390, 320, 1280, landscape 740x360) | PASS |
| saved prototype data | 1 added, 1 changed, 1 removed | as expected (390, 320, 1280, landscape 740x360) | PASS |
| stale delete is refused | message: already removed; no error | as expected (390, 320, 1280, landscape 740x360) | PASS |
| changes survive a refresh (browser-local prototype) | Coffee added, Soft Drink edited, Bath Soap and Hard Candy gone | as expected (390, 320, 1280, landscape 740x360) | PASS |
| undo button appears when there are changes | visible | as expected (390, 320, 1280, landscape 740x360) | PASS |
| public catalogue reflects the changes | Coffee shown as out of stock, new soft drink price, deleted items gone | as expected (390, 320, 1280, landscape 740x360) | PASS |
| public card shows the uploaded photo and availability | photo loads; Out of stock; Add disabled | as expected (390, 320, 1280, landscape 740x360) | PASS |
| home featured products reflect the edit | Soft Drink 1.5L featured | as expected (390, 320, 1280, landscape 740x360) | PASS |
| POS shows the same catalogue | POS lists Coffee, not Bath Soap | as expected (390, 320, 1280, landscape 740x360) | PASS |
| dashboard product count updates | Products metric = 8 | as expected (390, 320, 1280, landscape 740x360) | PASS |
| admin search | 1 row; summary says showing 1 | as expected (390, 320, 1280, landscape 740x360) | PASS |
| admin category filter | 2 beverages | as expected (390, 320, 1280, landscape 740x360) | PASS |
| undo asks for confirmation | confirm dialog | as expected (390, 320, 1280, landscape 740x360) | PASS |
| cancel undo keeps changes | still has Coffee | as expected (390, 320, 1280, landscape 740x360) | PASS |
| undo all restores the original catalogue | 9 original products, button hidden | as expected (390, 320, 1280, landscape 740x360) | PASS |
| broken saved data is ignored | 9 products, no crash | as expected (390, 320, 1280, landscape 740x360) | PASS |
| saved text is shown as text and unsafe image paths are dropped | no injected <img>; placeholder image | as expected (390, 320, 1280, landscape 740x360) | PASS |

## 7. Known limitations

- **Product changes are a browser-local prototype.**
  - They live only in this browser's storage. Other devices, other browsers, and private windows don't see them.
  - Clearing site data removes them.
  - They are not saved in the database and are never sent to the server.
  - The backend phase must replace `StoreApp.prototypeProducts` with real product API calls (create, update, delete with server-side validation, SKU uniqueness, image upload, and stock records).
- Availability is set by hand in the prototype. In the finished system it must follow inventory (on hand − reserved), as the form's help text says.
- Photos are resized and kept as data in the browser (each is limited to about 450 KB). Many large photos can fill the browser's storage; the form then shows an error instead of saving.
- "Add category" still only checks its fields and says it is not available yet. Category names, images, order, and visibility are edited in Website Content (that needs the PHP server).
- Without the PHP server, the orders, transactions, payments, users, inventory, and reports lists stay empty. No records are invented.
- Card tables use CSS container queries (Chrome/Android WebView 105+, 2022). Older browsers fall back to the old sideways-scrolling table.
- The safe-area insets only take effect on phones that report them.

## Manual test steps: SPCK Preview on Android

1. Copy the unzipped project to the phone and open `public/index.html` in SPCK Editor's preview.
2. Home: the categories should be a 3-column grid, and no page should move sideways when you swipe left or right.
3. Open Cart with a few items: each product name is on its own line, and the − / + buttons are easy to tap.
4. Open `admin/products.html`:
   - **Sections:** tap the "Sections" bar; every admin page should be listed, with no sideways swiping.
   - **Add:** tap **Add product**, tap Add without filling anything (5 messages), then fill the form, choose a photo from the gallery, and tap Add. The new card appears with the count updated.
   - **Edit:** tap **Edit** on a product, change the price, and Save. Only that card changes. Edit again, change something, and tap Cancel: nothing changes.
   - **Delete:** tap **Delete**, then Cancel (the product stays). Tap Delete again and confirm (it disappears).
   - **Public pages:** open `products.html`; the same changes appear.
   - **Undo:** go back and tap **Undo all product changes**.
5. Turn the phone sideways and open the Add product form; with the keyboard up you should still see the field you are typing in and the Add/Cancel buttons.
6. Open Orders, Payments, Users, Inventory, and Reports: no sideways scrolling.

Note any page where you had to swipe sideways or a button was hidden, and the phone model.

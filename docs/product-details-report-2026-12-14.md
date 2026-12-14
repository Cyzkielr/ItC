# Janet Store — Product Details Modal (2026-12-14)

Scope: **frontend only**. A folder comparison against the previous package confirms that `backend/`, `database/`, and `public/api/` are unchanged.

## 1. Inspection findings (before building)

- **Where product cards come from:** `productCard()` in `public/assets/js/app.js`. It is used by the Products page (`#catalog-grid`) and the home page's featured products (`#featured-products`). The POS has its own item buttons and is not affected.
- **Product data:** `id, sku, name, unit, price, demoPrice, categoryId, image, inStock`. It comes from `data.js` or the PHP catalogue, plus any browser-local Admin → Products changes.
  - There is **no description** field.
  - There is **no stock count**: the PHP catalogue only sends `inStock`.
- **Cart:**
  - Stored in localStorage as `{ productId: quantity }`, with a limit of 99 per product.
  - Changed only through `setQuantity()`.
  - The card's Add button uses one page-wide click listener on `[data-add]`.
- **Dialogs** use the native `<dialog>` (Escape, focus kept inside), opened with `StoreApp.openDialog`.

Compatibility issues found:
- The toast message sits *under* an open modal dialog, so the "added" message is shown after the sheet closes.
- The page behind a `<dialog>` still scrolls unless it is locked.
- A plain click handler on the card would not be reachable by keyboard.
- Stock can't be checked, so quantities are limited by the cart limit.

## 2. Files changed

| File | Change |
|---|---|
| `public/assets/js/app.js` | Product cards get `data-product-card`, and the name becomes a button (`.product-open`). New section "8b. Product details" handles: building the dialog once, filling it from the product data, quantity rules, Add to cart through `setQuantity()`, close with animation, backdrop and Escape, swipe-down on phones, scroll lock, and focus return. |
| `public/assets/css/styles.css` | Card tap area (the name button covers the card, the Add button stays on top). Modal styles: centered two-column card (desktop), centered one-column card (tablet), bottom sheet with a handle and rounded top (phones ≤ 640 px), side-by-side layout for short landscape screens, safe-area padding, subtle animations, reduced-motion overrides. |
| `public/sw.js` | Cache v12 |
| `docs/*`, `README.md` | This report and the manual |

No new pages, images, or dependencies were added.

## 3. Features

- **Opening:**
  - Click or tap anywhere on a product card (photo, name, details) on the Products page or the home page's featured products.
  - Keyboard: Tab to the product name and press Enter.
  - The card's **Add** button still adds one straight to the cart and does not open the details.
- **Content:**
  - photo (whole pack, never cropped);
  - category;
  - name;
  - description (only when the data has one, which it currently never does, so none is shown and nothing is invented);
  - price with the "Demo price" label;
  - unit;
  - availability ("Available to order" with "Stock counts are not tracked yet", or "Out of stock");
  - "Already in your cart: N" when relevant.
- **Quantity:**
  - Starts at 1 and never goes below 1.
  - Typed values are clamped (0 or less → 1, decimals rounded down, too high → the limit); letters cannot be typed.
  - The limit is the stock count if the catalogue ever sends one (`product.available`), otherwise the cart limit of 99, minus what is already in the cart. A message says how many more can be added.
- **Add to cart:**
  - Adds the chosen quantity to the existing cart.
  - The button shows the line total ("Add to cart · ₱30.00").
  - The header count updates, the sheet closes, and a message confirms "Added 2 × Kopiko Brown Twin Pack to your cart".
  - The button is disabled for out-of-stock products or when the cart limit is reached.
- **Closing:**
  - the × button;
  - clicking or tapping the dimmed background;
  - Escape;
  - on phones, dragging the sheet down by its handle or photo (more than 90 px closes it; less springs back).

  Closing never changes the cart.
- **Layout:**
  - Desktop: a centered card over a dimmed, blurred page.
  - Tablet: a centered one-column card.
  - Phones (≤ 640 px): a bottom sheet with rounded top corners, a handle, the buttons pinned at the bottom, and safe-area padding.
  - Short landscape phones: photo beside the details, so the buttons stay visible.
- **Accessibility:**
  - Semantic `<dialog>` labelled by the product name, with labelled buttons.
  - Focus moves to the product name when the dialog opens, Tab stays in the dialog, and focus returns to the product name on close.
  - Visible focus rings and 44 px controls.
  - The page behind does not scroll while the dialog is open.
  - With reduced motion turned on, there is no animation.

## 4. Tests performed

| Test | Result |
|---|---|
| Product details (static server, Chromium phone emulation) | **PASS** 61/61 (table below) |
| Responsive audit: 17 pages × 11 viewports, now including the open product details on Products and Home (22 extra states) | **PASS**: no overflow, sideways scrolling, clipping, or console errors; text ≥ 11 px. One run flagged the Login page's menu button as 26×20 px on the 360×560 screen while the page was still loading. Two reruns and a direct measurement (45×45 px) did not reproduce it. |
| Regression suite with the PHP server (search, filter, sort, cart, checkout, admin, Website Content, security, …) | **PASS** 133/133 |
| Product Add/Edit/Delete prototype | **PASS** 180/180 |
| Catalogue and photos | **PASS** 46/46 |
| Sales & Payments, cart photos, address and hours | **PASS** 92/92 |
| Long product names | **PASS** |
| Hero | **PASS** 60/60 |
| JS syntax, HTML structure, local references (392, 0 broken) | **PASS** |
| SPCK Preview / physical Android phone (real touch, real swipe, keyboard) | **NOT TESTED** |

**Product details tests**

| Test | Result |
|---|---|
| all 34 products open their own details (name, category, price + demo label, unit, photo, availability) | PASS |
| no description in the data, so none is shown (nothing invented) | PASS |
| closing many times never changed the cart | PASS |
| keyboard: Enter on the product name opens the details; focus moves into the dialog | PASS |
| keyboard: Tab never reaches the page behind the dialog | PASS |
| Escape closes it and focus returns to the product name | PASS |
| quantity starts at 1; minus disabled | PASS |
| plus raises the quantity; Add shows the line total | PASS |
| minus lowers it | PASS |
| typed quantities are kept between 1 and the limit (0 and -5 → 1, 2.7 → 2, 150 → 99; letters cannot be typed) | PASS |
| at the limit plus is disabled | PASS |
| Add to cart adds the chosen quantity to the existing cart and closes | PASS |
| the header cart count updates | PASS |
| feedback message | PASS |
| re-opening shows what is already in the cart | PASS |
| the limit counts what is already in the cart (99 − 3 = 96) and says so | PASS |
| closing without adding leaves the cart as it was | PASS |
| card Add button still adds one, without opening the details | PASS |
| clicking the dimmed background closes it | PASS |
| clicks inside the panel do not close it | PASS |
| page behind does not scroll while open; scrolling restored after | PASS |
| search still works | PASS |
| category filter still works | PASS |
| sorting still works | PASS |
| after sorting, the first card still opens its own product | PASS |
| home featured products open the same details | PASS |
| cart page shows what was added (Coca-Cola 3, Piattos 1) | PASS |
| out of stock: says so, Add and quantity disabled | PASS |
| out of stock: forcing a click adds nothing | PASS |
| cart already at 99: Add disabled with an explanation | PASS |
| [1280x800] centered card with rounded corners | PASS |
| [1280x800] name, close, quantity, and Add are all on screen; nothing spills out; photo whole | PASS |
| [1024x768] centered card with rounded corners | PASS |
| [1024x768] name, close, quantity, and Add are all on screen; nothing spills out; photo whole | PASS |
| [768x1024] centered card with rounded corners | PASS |
| [768x1024] name, close, quantity, and Add are all on screen; nothing spills out; photo whole | PASS |
| [480x800] bottom sheet: full width, on the bottom edge, rounded top | PASS |
| [480x800] name, close, quantity, and Add are all on screen; nothing spills out; photo whole | PASS |
| [412x915] bottom sheet: full width, on the bottom edge, rounded top | PASS |
| [412x915] name, close, quantity, and Add are all on screen; nothing spills out; photo whole | PASS |
| [390x844] bottom sheet: full width, on the bottom edge, rounded top | PASS |
| [390x844] name, close, quantity, and Add are all on screen; nothing spills out; photo whole | PASS |
| [375x667] bottom sheet: full width, on the bottom edge, rounded top | PASS |
| [375x667] name, close, quantity, and Add are all on screen; nothing spills out; photo whole | PASS |
| [360x640] bottom sheet: full width, on the bottom edge, rounded top | PASS |
| [360x640] name, close, quantity, and Add are all on screen; nothing spills out; photo whole | PASS |
| [320x568] bottom sheet: full width, on the bottom edge, rounded top | PASS |
| [320x568] name, close, quantity, and Add are all on screen; nothing spills out; photo whole | PASS |
| [360x340] bottom sheet: full width, on the bottom edge, rounded top | PASS |
| [360x340] name, close, quantity, and Add are all on screen; nothing spills out; photo whole | PASS |
| [740x360] centered card with rounded corners | PASS |
| [740x360] name, close, quantity, and Add are all on screen; nothing spills out; photo whole | PASS |
| [844x390] centered card with rounded corners | PASS |
| [844x390] name, close, quantity, and Add are all on screen; nothing spills out; photo whole | PASS |
| touch: a short drag springs back (stays open) | PASS |
| touch: dragging the sheet down closes it | PASS |
| touch: tapping the dimmed area above the sheet closes it | PASS |
| phone: card Add still adds directly | PASS |
| reduced motion: no slide animation and closing is immediate | PASS |
| missing photo in the details falls back to the placeholder | PASS |
| no JavaScript errors | PASS |

## 5. Known limitations

- **No stock counts.** The website cannot see stock numbers, so quantities are capped by the cart's limit of 99 per product, not by real stock. "Available to order" reflects the product's on/off availability, which is a demo default for the supplied products.
- **No descriptions.** Products have no descriptions yet, so the description area stays hidden.
- **Out of stock** can only be tried with Admin → Products (browser-local prototype), because every supplied product is available by default.
- **Simulated touch.** The swipe-down gesture was tested with simulated touch events, not a real finger on a phone.
- **No deep link.** The details are not linked to the address bar, so they cannot be shared as a link and the browser Back button does not close them.

## 6. Backend needed later

- `api/catalog.php` should send `available` (on hand − reserved) for each product, so the details can show "N left" and cap the quantity. The frontend already uses `product.available` when present.
- A `description` column (or field) for products. The details show it automatically when the catalogue provides it.
- Real prices, to replace the demo values.
- Server-side checks when an order is placed: stock, quantity limits, and prices must be decided by the server, never by the browser.

## Manual check in SPCK Preview

1. Open `public/products.html` and tap a product photo: a sheet should slide up from the bottom with the photo, name, price ("Demo price"), unit, availability, quantity, and Add to cart.
2. Tap + twice, then Add to cart. The sheet closes, the cart badge rises by 3, and a message confirms it.
3. Open another product and drag the handle at the top of the sheet down: it closes. Open it again and tap the dark area above it: it closes.
4. Tap a card's small **Add** button: it adds one without opening the sheet.
5. Turn the phone sideways and open a product: the photo should sit beside the details, with Add to cart visible.

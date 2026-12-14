# Janet Store — UI/UX Refinement and Product Photos (2026-12-07, second pass)

Scope: **frontend only**. A folder comparison against the previous package shows that no file in `backend/`, `public/api/`, or `database/` changed.

Labels: **PASS** = executed here and passed · **FAIL** = executed and failed · **NOT TESTED** = not executed (manual steps at the end).

Tested in Chromium (Playwright) with phone emulation, using a plain static server (no PHP), the same way SPCK Preview serves files. The earlier regression suite was also run with the PHP server and a SQLite stand-in database. That was verification only.

## 1. UI/UX improvements

- **The store's real product photos** replace the 9 generic sample images in the catalogue, home page, POS, and Admin → Products.
  - The photos are packshots on white. Each sits whole on a white tile (`object-fit: contain`): never stretched or cropped, and every tile is the same size.
  - Card content is aligned, so prices and Add buttons line up across each row.
  - If a photo cannot load, a plain placeholder picture appears instead of a broken image.
- **Demo values are clearly marked.**
  - Every product card shows "Demo price" under its price.
  - The catalogue, home featured list, cart, checkout, order status, POS total, and POS receipt each show one line: "Demo prices: Janet Store has not published its actual prices yet."
  - Admin → Products marks each demo price with "demo".
  - Cards no longer say "In stock": nothing tracks stock yet, so it would be an unverified claim. "Out of stock" still shows when a product is marked unavailable.
- **Home page.**
  - Featured products now come from four different categories instead of four of the same kind.
  - The category grid shows the 7 supplied categories with fitting icons; new local SVG icons were added for coffee and seasonings.
- **Admin record cards** (phones and tablets): values sit two to a row with the label above, so long lists need much less scrolling. Each product card is about 280 px tall instead of 320 px.
- **Narrow phones:** quantity and delete buttons in the cart no longer shrink below 42 px. On 320–360 px phones, cart line totals move to their own row.
- **Kept from the previous pass:**
  - Card tables
  - The "Sections" admin menu
  - Dialogs that fit with the keyboard open
  - 44 px tap targets
  - Text no smaller than 11 px
  - No sideways scrolling
- **The design is unchanged:** cream glass panels, banig stripe, teal and orange-gold palette, Bricolage and Plus Jakarta fonts, local SVG icons, and the existing layouts and navigation.

## 2. Modified and added files

| File | Change |
|---|---|
| `public/assets/images/products/*.webp` (34 new) | The supplied product photos, cleaned up (see section 3) |
| `public/assets/images/products/*.png` (9 removed) | Unused 11 MB PNG copies of the old sample images. Nothing referenced them. |
| `public/assets/js/data.js` | Frontend catalogue: the 34 supplied products in the 7 supplied categories, with demo prices marked `demoPrice: true` and empty SKUs |
| `public/assets/js/core.js` | Product SKU optional, `demoPrice` kept, product-photo fallback, category icons for database-only slugs |
| `public/assets/js/app.js` | Product card (demo price label, no "In stock" claim, photo fallback), featured products from different categories, demo-price notes in catalogue, cart, checkout, and order status |
| `public/assets/js/pos.js` | "(demo)" after POS prices, demo note under the total and on the receipt preview |
| `public/assets/js/admin.js` | SKU optional (unique when given), "demo" price label, "No SKU yet", photo fallback in the product list and delete dialog |
| `public/assets/js/icons.js` | `coffee`, `utensils` icons |
| `public/assets/css/styles.css` | Whole-photo tiles, aligned card content, demo price styles, compact record cards, non-shrinking tap targets |
| `public/admin/products.html` | SKU marked optional, prototype note mentions demo prices and availability |
| `public/pos.html` | Demo price note under the POS total |
| `public/sw.js` | Cache v9; precaches the 34 photos and the placeholder instead of the old sample images |
| `docs/*`, `README.md` | This report, user manual, architecture, status |

## 3. Product photos integrated

All 34 files in `images.zip` were checked:

- each opened as a valid image;
- each matches its file name (checked visually on a contact sheet);
- none is duplicated.

Each photo was:

- trimmed of its plain margin;
- centred on a square canvas in its own background colour, with a little breathing room;
- kept at most 600 px (small photos were not enlarged);
- saved as WebP (about 1 MB in total, down from 2 MB).

Names were changed to lower-case web-safe names, for example `PancitCanton_Sweet&Spicy.jpg` → `pancit-canton-sweet-spicy.webp`; the `&` causes trouble in links. All the photos are in the existing folder `public/assets/images/products/`.

| Category | Product | Supplied file | Project file |
|---|---|---|---|
| Canned Goods | Argentina Corned Beef | `Argentina_Corned_Beef.jpg` | `argentina-corned-beef.webp` |
| Canned Goods | Argentina Meatloaf | `Argentina_Meatloaf.jpg` | `argentina-meatloaf.webp` |
| Canned Goods | CDO Karne Norte | `CDO_Karne_Norte.png` | `cdo-karne-norte.webp` |
| Canned Goods | CDO Meatloaf | `CDO_Meatloaf.jpg` | `cdo-meatloaf.webp` |
| Instant Noodles | Lucky Me Beef | `LuckyMe_Beef.jpg` | `lucky-me-beef.webp` |
| Instant Noodles | Lucky Me Chicken | `LuckyMe_Chicken.jpg` | `lucky-me-chicken.webp` |
| Instant Noodles | Pancit Canton Calamansi | `PancitCanton_Calamansi.png` | `pancit-canton-calamansi.webp` |
| Instant Noodles | Pancit Canton Chilimansi | `PancitCanton_Chilimansi.jpg` | `pancit-canton-chilimansi.webp` |
| Instant Noodles | Pancit Canton Extra Hot | `PancitCanton_ExtraHot.png` | `pancit-canton-extra-hot.webp` |
| Instant Noodles | Pancit Canton Original | `PancitCanton_Original.jpg` | `pancit-canton-original.webp` |
| Instant Noodles | Pancit Canton Sweet & Spicy | `PancitCanton_Sweet&Spicy.jpg` | `pancit-canton-sweet-spicy.webp` |
| Snacks & Biscuits | Clover Chips | `Clover_Chips.jpg` | `clover-chips.webp` |
| Snacks & Biscuits | Flat Tops | `Flattops.jpeg` | `flat-tops.webp` |
| Snacks & Biscuits | Nova | `Nova.jpg` | `nova.webp` |
| Snacks & Biscuits | Piattos | `Piattos.jpg` | `piattos.webp` |
| Snacks & Biscuits | Rebisco Chocolate | `Rebisco_Chocolate.jpg` | `rebisco-chocolate.webp` |
| Snacks & Biscuits | Rebisco Combi | `Rebisco_Combi.jpeg` | `rebisco-combi.webp` |
| Snacks & Biscuits | Rebisco Extreme | `Rebisco_Extreme.jpeg` | `rebisco-extreme.webp` |
| Snacks & Biscuits | Rebisco Wafer Time | `Rebisco_Wafer_Time.jpeg` | `rebisco-wafer-time.webp` |
| Beverages | Coca-Cola | `Coca_Cola.jpeg` | `coca-cola.webp` |
| Beverages | Sprite | `Sprite.jpeg` | `sprite.webp` |
| Beverages | Zest-O Apple | `Zest-O_Apple.jpeg` | `zest-o-apple.webp` |
| Beverages | Zest-O Choc-O | `Zest-O_Choc-O.jpeg` | `zest-o-choc-o.webp` |
| Beverages | Zest-O Orange | `Zest-O_Orange.jpeg` | `zest-o-orange.webp` |
| Coffee & Other Drinks | Bear Brand Swak | `BearBrand_swak.jpg` | `bear-brand-swak.webp` |
| Coffee & Other Drinks | Kopiko Brown Twin Pack | `Kopiko_Brown_Twin_pack.jpg` | `kopiko-brown-twin-pack.webp` |
| Coffee & Other Drinks | Milo Sachet | `Milo_sachet.jpg` | `milo-sachet.webp` |
| Coffee & Other Drinks | Nescafe Stick | `Nescafe_stick.jpg` | `nescafe-stick.webp` |
| Household & Personal Care | Clear Men Shampoo | `Clear_Men_Shampoo.jpeg` | `clear-men-shampoo.webp` |
| Household & Personal Care | Colgate Green | `Colgate_Green.jpeg` | `colgate-green.webp` |
| Household & Personal Care | Downy Antibac | `Downy_Antibac.jpeg` | `downy-antibac.webp` |
| Seasonings & Cooking Ingredients | Ginisa Mix | `Ginisa_Mix.jpg` | `ginisa-mix.webp` |
| Seasonings & Cooking Ingredients | Magic Sarap | `Magic_Sarap.jpg` | `magic-sarap.webp` |
| Seasonings & Cooking Ingredients | Star Margarine | `Star_Margarine.jpeg` | `star-margarine.webp` |

**Product data and demo values**

- Names and categories are exactly as supplied.
- The **unit** describes the packaging visible in the photo (per can, per pack, per pouch, twin pack, and so on). No sizes or weights were invented.
- **Price** is a placeholder so the cart, checkout, and POS can be tried. It is marked `demoPrice: true` and labelled "Demo price" everywhere it appears.
- **SKU** is left empty (shown as "No SKU yet") instead of inventing codes.
- **Availability** is "available" for all products as a demo default. The photos do not mean the store has them in stock, and the public cards no longer claim "In stock".

The 9 old sample photos (`snack-chips.webp` and the others) stay in the folder **only** because `database/seed.sql` still points to them. See section 7.

## 4. Add / Edit / Delete products

These work as described in `docs/frontend-optimization-report-2026-12-07.md`, now on the 34 real products:

- Changes are saved only in this browser (localStorage), with a clear note on the page.
- **Add:** checks name, category, unit, and price, and shows a photo preview before saving.
- **Edit:** the form opens filled in; only the chosen product changes; Cancel or Escape changes nothing.
- **Delete:** asks first and names the product (with its photo); Cancel is focused and the orange Delete button sits apart.
- Counts, category counts, the dashboard, the public catalogue, and the POS all update.
- **Undo all product changes** restores the catalogue.

What changed in this pass:

- **SKU is optional.** The store has no codes yet. When a code is entered it must be unique and well formed.
- **Demo prices.** A price stays marked "demo" until someone enters a different price.
- **Photos.** Product photos use the shared fallback.

## 5. Responsive issues fixed

From the previous pass (still verified):

- Admin tables needed sideways scrolling on 8 pages.
- The admin sidebar, home categories, and editor tabs were sideways strips.
- On short or sideways screens, dialog buttons went off screen.
- Text was as small as 9 px, and tap targets 35–38 px.
- The store name was cut off at 320 px, and safe areas were ignored.

New in this pass:

- Product photos with different shapes (tall cans, wide biscuit packs, tiny 224 px images) used to be cropped by `object-fit: cover` and a fixed tile. They are now shown whole, at the same tile size.
- Long product names ("Pancit Canton Sweet & Spicy", "Seasonings & Cooking Ingredients") wrap neatly. Card prices still line up.
- Cart quantity and delete buttons shrank to 32–38 px on 320 px phones; they are now fixed at 42 px.
- The payment review dialog's close button shrank to 39 px; it is now 44 px.
- Admin product cards were about 320 px tall each (34 products); they are now about 280 px, with values two to a row.

## 6. Testing results

| Test | Result |
|---|---|
| Responsive audit: 17 pages × 11 viewports (320, 360, 375, 390, 412, 480, 768, 1024, 1280 px, 740×360 landscape, 360×560 short), 462 page states including open menus, dialogs, cart with items, checkout errors, order, and POS receipt | **PASS**: 0 page overflow, 0 sideways-scrolling areas, 0 clipped or off-screen content, 0 content under bottom bars, 0 console errors, 0 failed requests. Tap targets under 40 px: only the logo link. Text under 11 px: none. |
| Catalogue with the supplied photos (390 and 1280 px) | **PASS** 46/46 (table below) |
| Product Add/Edit/Delete (390, 320, 1280, 740×360 landscape, and keyboard-open heights 320×300, 360×340, 412×380) | **PASS** 180/180 |
| Regression suite with the PHP server: branding, notices, security, Website Content editing and preview, hero image scenarios, navigation, search/filter/sort, cart, checkout, order status, sign-in, all admin pages, POS | **PASS** 135/135 |
| Broken image paths | **PASS**: 417 local references checked, 0 broken; every product photo loads in static mode, and the old seed photos load in server mode |
| Syntax and structure | **PASS**: `node --check` on all JS; HTML check (tags, duplicate ids, labels, alt text, button types) found no problems; CSS braces balanced |
| SPCK Editor Preview on an Android phone | **NOT TESTED** |
| Physical Android keyboard over dialogs | **NOT TESTED** (emulated keyboard heights PASS) |

**Catalogue tests**

| Test | Result |
|---|---|
| [390] catalogue lists the 34 supplied products | PASS |
| [390] every expected product name is present | PASS |
| [390] each product shows its own photo | PASS |
| [390] all 34 photos load | PASS |
| [390] photos are shown whole (object-fit: contain), all tiles the same size | PASS |
| [390] alt text = product name | PASS |
| [390] every price is labelled as a demo price | PASS |
| [390] no "In stock" claims on cards | PASS |
| [390] catalogue shows the demo price note | PASS |
| [390] price rows line up across each row of cards | PASS |
| [390] category filter has the 7 supplied categories | PASS |
| [390] category counts match the supplied list | PASS |
| [390] search "pancit" finds the 5 Pancit Canton flavours | PASS |
| [390] home shows 7 category tiles | PASS |
| [390] featured products come from 4 different categories | PASS |
| [390] featured photos load | PASS |
| [390] cart: total from demo prices + demo note | PASS |
| [390] checkout: demo note under the total | PASS |
| [390] order status repeats the demo note | PASS |
| [390] POS: items say (demo) and the total has a demo note | PASS |
| [390] POS photos shown whole | PASS |
| [390] a missing photo falls back to the placeholder picture | PASS |
| [1280] catalogue lists the 34 supplied products | PASS |
| [1280] every expected product name is present | PASS |
| [1280] each product shows its own photo | PASS |
| [1280] all 34 photos load | PASS |
| [1280] photos are shown whole (object-fit: contain), all tiles the same size | PASS |
| [1280] alt text = product name | PASS |
| [1280] every price is labelled as a demo price | PASS |
| [1280] no "In stock" claims on cards | PASS |
| [1280] catalogue shows the demo price note | PASS |
| [1280] price rows line up across each row of cards | PASS |
| [1280] category filter has the 7 supplied categories | PASS |
| [1280] category counts match the supplied list | PASS |
| [1280] search "pancit" finds the 5 Pancit Canton flavours | PASS |
| [1280] home shows 7 category tiles | PASS |
| [1280] featured products come from 4 different categories | PASS |
| [1280] featured photos load | PASS |
| [1280] cart: total from demo prices + demo note | PASS |
| [1280] checkout: demo note under the total | PASS |
| [1280] order status repeats the demo note | PASS |
| [1280] POS: items say (demo) and the total has a demo note | PASS |
| [1280] POS photos shown whole | PASS |
| [1280] a missing photo falls back to the placeholder picture | PASS |
| no broken image requests (except the deliberate 404 test) | PASS |
| no console errors | PASS |

### Manual steps (SPCK Preview on Android)

1. Open `public/index.html` in SPCK Preview. Check:
   - the 7 categories;
   - 4 featured products from different categories, each with its real photo;
   - the demo price line under them.
2. Open Products and scroll the whole list. All 34 photos should show whole (no cut-off cans or packs), with "Demo price" under each price. Try a category and search "pancit" (5 results).
3. Add Piattos and Coca-Cola to the cart. The cart and checkout should show the demo price line, and the − / + buttons should be easy to tap.
4. Open `admin/products.html`:
   - The products appear as cards with photos and "No SKU yet".
   - Add a product without a SKU.
   - Edit Coca-Cola's price: its "demo" label goes away.
   - Delete one product, then press **Undo all product changes**.
5. Rotate the phone and open the Add product form; with the keyboard up, the field you are typing in and the buttons should stay visible.

## 7. Backend issues left untouched (for the backend phase)

1. **The database still has the old 9 sample products.** `database/seed.sql` and the API catalogue still list them (Potato Chips, Soft Drink, …), with invented prices, SKUs, and stock. With the PHP server running, the site shows those 9 instead of the 34 supplied products. The seed should be replaced with the 34 products and the owner's real prices, SKUs, and stock.
2. **Seeded categories differ from the supplied grouping.** The seed has `rice`, `personal-care`, and `candies`, names such as "Soft Drinks & Beverages", and no `coffee` category. Website Content's category editor works on those database rows.
3. **`products.sku` is `NOT NULL UNIQUE`.** The frontend now allows "No SKU yet". The backend must decide between allowing empty codes and generating them.
4. **There is no demo or price-status field in the database or API.** Real prices should replace the demo values rather than add a flag.
5. **No product create/update/delete API exists.** `StoreApp.prototypeProducts` (core.js) must be replaced with real calls, including image upload (the existing `UploadService` can be reused).
6. **Availability must come from inventory** (on hand − reserved), not a manual switch.
7. **The old sample photos** (`snack-chips.webp`, `soft-drink.webp`, `instant-noodles.webp`, `canned-goods.webp`, `rice.webp`, `soap.webp`, `detergent.webp`, `soy-sauce.webp`, `candies.webp`) can be deleted once the seed no longer uses them.
8. **Carried over from before:**
   - The SQL has never been run on MySQL/MariaDB.
   - Login throttling is per session.
   - Orders, POS sales, inventory, payments, users, and reports have no APIs.

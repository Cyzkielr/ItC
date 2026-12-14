# Janet Store — Hero Update and UI Polish (2026-12-07, third pass)

Scope: **frontend only**. A folder comparison against the previous package confirms that `backend/`, `database/`, and `public/api/` are unchanged.

Labels: **PASS** = executed here and passed · **NOT TESTED** = not executed (manual steps below).

## Changed files

| File | Change |
|---|---|
| `public/assets/data/site-content.json` | Hero defaults: badge emptied (`""`). New heading "Your neighborhood store, just a click away." with the highlight "just a click away". New description. |
| `public/index.html` | Hero fallback: badge element removed; heading and description replaced with the same new text |
| `public/assets/js/content-editor.js` | "Badge" field removed from Website Content → Homepage → Hero, so it cannot be set again |
| `public/assets/js/site.js` | Visit Us shows a short "address and opening hours are coming soon" panel when no store details exist, instead of an empty column |
| `public/visit.html` | Markup for that panel |
| `public/assets/css/styles.css` | Hero heading size and wrapping; footer spacing above the bottom bar (phones only); scroll padding for the bottom bar; current-page marker in the bottom bar; long category labels on narrow cards; Visit Us empty panel |
| `public/sw.js` | Cache v10, so phones fetch the new hero and styles |
| `docs/*`, `README.md` | This report, manual, handoff |

## Hero

- The **"Bukas na po" badge** is gone from:
  - the page;
  - the default content;
  - the HTML fallback;
  - the editor.

  There is no badge element left for the renderer to fill, so an old badge saved in the database before this change can never appear. This was tested by publishing a hero that still contains "Bukas na po": it was not shown.
- **Heading and description** use your wording.
  - "Just a click away" is highlighted in teal, so the message is "online", not "phone only".
- **Fit:**
  - The heading scales with the screen width on phones, so "neighborhood" never pokes out of the glass panel. Before the fix it stuck out by 34 px at 320 px.
  - It uses balanced line breaks. On desktop the panel is slightly wider (600 px) and the heading slightly smaller (max 56 px). The hero keeps its original 570 px height at every tested width, including 1280 px; without this change it would have grown to 646 px.
- **Kept as they were:** the photo, glass panel, search box, Shop now button, and highlight colour.
- **About old content in the database:** if an admin had already *published* a hero with the old heading in Website Content, that published text stays until an admin changes it. That is how published content works; the backend was not touched. Fresh installs and unpublished sites use the new defaults.

## Bottom navigation

No screenshot came with this message, so I measured instead.

- **What happens:** while you scroll, content passes behind the floating, see-through bar. That is normal for a fixed bar, and on a 320×568 screen the bottom of the hero and the start of the next section sit behind the bar when the page first opens.
- **What matters:** whether anything stays hidden. It doesn't:
  - At the end of every public page the last line of content now stops 16 px above the bar.
  - On phones, keyboard focus and in-page links (`#categories`) are kept clear of the bar (`scroll-padding-bottom`).
  - The phone's gesture-bar safe area is included.
- **Desktop:** the footer used to keep 95 px of empty space for a bar that desktops never show; it now has 34 px.
- **Current page:** the bottom bar marks the page you are on with a tinted pill as well as colour.

## Other polish

- **Visit Us empty state.** Before the store adds its address and hours, the page shows "Store address and opening hours are coming soon. You can already browse our products and place an order for pickup." with a Browse products button, instead of a blank space. No details were invented.
- **Long category names.** Names such as "Seasonings & Cooking Ingredients" on 2-column phone cards use tighter letter spacing and at most 2 lines.

## Tests performed

| Test | Result |
|---|---|
| Responsive audit: 17 pages × 11 viewports (320, 360, 375, 390, 412, 480, 768, 1024, 1280 px, 740×360 landscape, 360×560 short), 462 page states including open menus, dialogs, cart with items, checkout errors, order status, and the POS receipt | **PASS**: 0 page overflow, 0 sideways scrolling, 0 clipped content (a new check for words wider than their box was added), 0 content left under the bottom bar, 0 console errors, 0 failed requests; no tap target under 40 px apart from the logo; no text under 11 px |
| Hero at 10 sizes without PHP: wording, no badge, heading fits, everything inside the glass panel, photo, search, and button present, height | **PASS** 60/60 |
| Hero with the PHP server and the editor: defaults, no badge field, an old published badge not shown, save, preview, publish | **PASS** 12/12 |
| Very long product name, unit, and price (120-character name) on Products, Cart, Checkout, Admin Products (list, edit, delete), and POS at 320–1280 px | **PASS** 35/35, no overflow |
| Catalogue: 34 products with the right photos, names, and categories; whole photos; equal tiles; aligned prices; search; filters; missing photo fallback; demo price labels | **PASS** 46/46 |
| Product Add/Edit/Delete (browser-local prototype) at 390, 320, 1280, landscape, and keyboard-open heights | **PASS** 180/180 |
| Regression suite with the PHP server and a SQLite stand-in (branding, notices, security, Website Content, hero image scenarios, navigation, cart, checkout, order status, sign-in, admin pages, POS) | **PASS** 135/135, 0 PHP warnings |
| Local references (links, images, scripts, styles) | **PASS**: 418 checked, 0 broken |
| Syntax and structure | **PASS**: JS syntax, JSON, HTML structure (tags, ids, labels, alt, button types), CSS braces |
| Backend and database files unchanged | **PASS** (folder comparison) |
| **SPCK Editor Preview on a physical Android phone** | **NOT TESTED** |
| **Physical Android keyboard over dialogs** | **NOT TESTED** (emulated keyboard heights PASS) |

Browser emulation is not a real phone. SPCK Preview's own toolbar, the Android browser's address bar, and system font-size settings can change the visible height and text size.

### Manual steps for SPCK Preview

1. Clear the preview's site data once, or reload twice, so the service worker updates to v10.
2. **Home, at the top:** the hero shows no badge, reads "Your neighborhood store, just a click away." with "just a click away" in teal, and the word "neighborhood" stays inside the glass panel.
3. **Home, scrolled:** scroll to the very bottom. The last footer line should sit clearly above the bottom bar, and the "Home" item in the bar should be highlighted.
4. **Products:** scroll the whole list; every photo is whole and every price says "Demo price". Open Cart, Checkout, and Visit Us and scroll each to the end.
5. **Admin:** open `admin/products.html` and `admin/content.html`. In Website Content → Homepage the hero form should have no "Badge" field.
6. **Landscape:** turn the phone sideways and repeat steps 2 and 4.
7. **Bigger text:** set Android's font size to large and check the hero and the bottom bar again.

Note any screen where something is cut off, overlaps, or sits behind the bottom bar, along with the phone model.

## Remaining notes

- The "Convenience" highlight on the home page still says "Browse from your phone, place a pickup order, and collect it at the counter." It was not part of this request, so it was left alone. If you want the same "any device" message there, change it in Website Content → Highlights; no code change is needed.
- Backend items are unchanged from the previous report: the database seed still has the old 9 products, SKUs are required in the database, there is no product API, and the SQL has never been run on MySQL/MariaDB.

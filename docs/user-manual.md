# Janet Store — User Manual

## Public website

1. **Home**: search box (opens Products with your search), the store highlights, category tiles, and featured products.
2. **Products**: search by name, filter by category, sort (A–Z, Z–A, price low–high, high–low), and clear filters. Filters stay in the address bar, so refresh and Back keep them. Items with no available stock show "Out of stock".
3. **Cart**: change quantities (1–99 per product), remove items, or clear the cart. The cart is saved in this browser.
4. **Checkout**: name and a PH mobile number (09XXXXXXXXX), then Cash on Pickup or GCash. Pickup only, no delivery. The store never asks for a GCash MPIN, OTP, or password. Placing an order creates a `WEB-` reference on this device. Online orders are not sent to the store's system yet, and the page says so.
5. **Order Status**: shows the last order placed on this device, with pickup status and payment status shown separately.
6. **Visit Us**: store details, opening hours, storefront photos, and nearby landmarks, as entered in Website Content. Empty details are hidden. There are intentionally no maps.

## Signing in (staff)

Open **Staff Login** (`login.html`). Admins go to the admin overview; cashiers go to the POS. After 5 wrong passwords, wait one minute. Use **Sign out** in the top bar when you finish, especially on a shared phone.

## Admin guide: Website Content

**Admin → Website Content** controls what visitors see. Only administrators can open it, and it needs the PHP server and database to be running.

### How changes go live

1. Edit a tab and press **Save draft**. The draft is stored in the database, but visitors do not see it yet.
2. Press **Preview** to open the homepage with your draft. A dark bar at the top says it is a preview. Only signed-in admins can see previews.
3. Press **Publish** and confirm. Visitors see the new content right away.
4. **Discard draft** throws away all unpublished changes and brings back the published content.

The status bar always says whether there are unpublished changes. If you try to leave the page with unsaved edits, the browser warns you. Each Save draft saves only that form; other sections are not touched.

### Tabs

| Tab | What you can change |
|---|---|
| **Store Identity** | Store name (header, footer, browser tab), tagline, logo letter, optional logo image, short description. |
| **Store Information** | Area/barangay, full address, phone, email, open days, closed days, opening and closing time. Leave a field empty to hide it on the website; nothing is made up. Opening and closing time must both be set or both empty. |
| **Homepage** | Hero section: heading, highlighted words (must appear in the heading), description, hero image, image description, search box hint, button label, and where the button goes. Also the small label, heading, and description of the Highlights, Categories, and Featured products sections, and whether each section is shown. |
| **Highlights** | The three "Why shop with us" cards: title, text, icon (from the built-in set), order, and visibility. |
| **Categories** | Each category's name, description, image, order, and visibility. **These save immediately** (no draft). Hiding a category also hides its products on the website. Two categories cannot have the same name. |
| **Store Section** | The "Visit us" block on the homepage and the Visit Us page: headings, text, storefront photos, and landmarks. |
| **Footer** | Footer description, copyright line, whether to show the store's contact details, and which footer links appear (Visit Us, Products, Staff Login). |
| **Navigation** | Menu labels, order, and visibility. Home and Products are always shown so visitors can always reach the shop. |
| **Appearance** | Highlight color (from the approved palette) and the woven stripe accent. |

### Images

- Press **Upload image**, choose a JPG, PNG, or WebP up to **2 MB**. A preview appears in the form.
- Press **Save draft** to keep it, then Publish.
- **Remove** clears the image. For the hero, removing brings back the original store photo.
- Uploading a new image replaces the old one. Old files are cleaned up automatically after you publish or discard.
- Fill in the image description so screen readers can describe the picture.

### If something goes wrong

| Message | Meaning |
|---|---|
| A red message under a field | The value is not allowed (too long, wrong format). Fix it and save again. Nothing was saved. |
| "Someone else changed the content at the same time" | Another admin saved at the same moment. Reload the page and redo your change. |
| "The store server is not running" | Start PHP and the database, then reload. |
| "Administrator access required" | You are signed in as a cashier. Sign in with an admin account. |

## Admin guide: Products (prototype)

**Admin → Products** lists every product with its photo, SKU, category, unit, price, and availability. On a phone each product is a card; on a computer it is a table. Use the search box and the category list to find a product.

> **Prototype:** changes on this page are saved only in the browser you are using. They show up on this browser's store pages, POS, and dashboard, but they are **not** sent to the store's system, and other phones or computers will not see them.

- **Add a product:** press **Add product**. Fill in the fields marked with an asterisk (*): name, category, selling unit (for example "Per pack"), and price (for example 18 or 18.50, without ₱ or commas). The SKU (product code) is optional; when you enter one, no other product may use it. Choose In stock or Out of stock and, if you like, a photo (JPG, PNG, or WebP up to 5 MB). Press **Add product**.
- **Edit a product:** press **Edit** on its card or row, change what you need, and press **Save changes**. **Cancel** (or the × or the Escape key) closes the form without changing anything.
- **Delete a product:** press **Delete**, check the product's name in the confirmation, then press **Delete product**. Press **Cancel** to keep it. If the product is in this device's cart, it is removed from the cart too.
- **Undo all product changes:** brings back the original catalogue in this browser, after a confirmation.

Prices marked **demo** are placeholders, not the store's real prices. The label goes away when you enter a different price. On the public pages the same products show "Demo price".

If a message appears under a field, follow it (for example "Each product needs its own SKU") and press the button again.

## POS and other admin pages

- **POS** (`pos.html`): search and filter products, tap to add, use − / + for quantities, choose Cash or GCash, then preview the receipt. Sales are **not recorded yet**: the receipt says so, and no stock changes.
- **Admin** (`admin/`): overview, products, inventory, orders, transactions, payment verification, users, and reports. On phones and tablets, tap the **Sections** bar at the top to move between admin pages, and every list is shown as cards, so there is no sideways scrolling. Lists show records from the server when those features exist; until then they are empty. Forms other than Products check their fields, then report that nothing was saved.

## After updating the website files

Refresh the page once. The service worker loads new files from the network first, so the phone does not keep showing an old version.

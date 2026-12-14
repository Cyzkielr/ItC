# Janet Store — User Manual

## Public website

1. **Home**: search box (opens Products with your search), the store highlights, category tiles, and featured products.
2. **Products**: tap or click a product to see its details (photo, price, unit, availability) and add any quantity; the small **Add** button on a card adds one straight away. Search by name, filter by category, sort (A–Z, Z–A, price low–high, high–low), and clear filters. Filters stay in the address bar, so refresh and Back keep them. Items with no available stock show "Out of stock".
3. **Cart**: each item shows its product photo; change quantities (up to the stock the store has, at most 99 per product), remove items, or clear the cart. The cart is saved in this browser. If the store has fewer than you chose, the line says so and checkout waits until you lower it.
4. **Checkout**: guests enter their name and a PH mobile number (09XXXXXXXXX); signed-in customers use their account details. Add a note if you like, choose **Cash on pickup** or **GCash at pickup**, and place the order. Your items are set aside for you (the store's stock is reserved), and you get a reference like `ORD-261214-7K3QX`. Pickup only, no delivery. You pay at the counter when you collect; for GCash, staff check the payment in the store's own GCash account. The store never asks for a GCash MPIN, OTP, or password.
5. **Order Status**: enter the reference and the mobile number used for the order (your own orders open without the number when you are signed in). You see each step (Pending → Confirmed → Ready for pickup → Completed) and the payment status separately. While an order is not paid and not picked up, you can **Cancel this order**; the items go back on the shelf.
6. **My account** (`account.html`): create an account (name, email, mobile number, password of at least 8 characters), see all your orders, change your name, mobile number, or password, and sign out. Ordering without an account still works.
7. **Visit Us**: store details, opening hours, storefront photos, and nearby landmarks, as entered in Website Content. Empty details are hidden. There are intentionally no maps.

## Signing in

Everyone signs in on `login.html` (the footer's **Staff Login** link, or **My account → Sign in**). Admins go to the admin overview, cashiers to the POS, customers to their account. After 5 wrong passwords for one email, sign-in for that email is blocked for 15 minutes. You are signed out automatically after a while without activity (admins 4 hours, cashiers 12 hours, customers 7 days). Use **Sign out** when you finish, especially on a shared phone.

**Who can do what**

| | Customer | Cashier | Admin |
|---|---|---|---|
| Order, track and cancel own unpaid orders, account | ✓ | | |
| POS sales, receipts | | ✓ | ✓ |
| Orders: confirm, ready, take payment, hand over, cancel unpaid | | ✓ | ✓ |
| Sales & Payments: verify or reject payments | | ✓ | ✓ |
| Inventory: record stock and corrections, history | | ✓ | ✓ |
| Low-stock levels, Products, Users, Reports, Overview, Website Content | | | ✓ |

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

## First steps after installing

1. Give the admin account a password (README step 2) and sign in.
2. **Inventory → Record stock** for every product you have (stock starts at 0, so nothing can be ordered or sold until you do).
3. **Products**: replace the demo prices with your real prices (the "demo" label disappears), and change the placeholder codes JS-001 … if you use your own.
4. **Users → Add staff user** for each cashier. Give them their temporary password in person.
5. **Website Content**: replace the temporary test address and hours.

## Orders (cashiers and admins)

**Admin → Orders** lists pickup orders, newest first. Filter by status (**Open** = not picked up yet) or date, search by reference, name or number, and press **Refresh** to see new orders. **Open** shows the items, the customer's note, payments and the history.

1. **Confirm order** when you start preparing it, **Mark ready for pickup** when it is packed (you can skip Confirm).
2. When the customer arrives, press **Take payment…**:
   - **Cash**: take the cash, then **Record payment**.
   - **GCash**: open the store's own GCash account, find the payment for exactly the order total, type its **reference number**, then **Record payment**. A screenshot from the customer is not proof. Never ask for an MPIN, OTP, or password.
   - Paid with the other method than they chose online? Just pick the method they actually used.
   - Leave **The customer is taking the order now** ticked to finish the pickup in the same step (the stock is deducted then).
3. **Hand over (picked up)** is available once the order is paid.
4. **Cancel order** only works while the order is **not paid**; the reserved items go back on the shelf. A paid order cannot be cancelled in the system (there are no refunds); talk to the owner.

Reserved items never expire on their own: cancel orders that are never collected.

## Point of sale (cashiers and admins)

`pos.html`: search or filter, tap a product to add it (each shows how many are available; items reserved for pickup orders cannot be sold), use − / + for quantities, then choose the payment:

- **Cash**: optionally type the cash received to see the change.
- **GCash (checked by staff)**: type the reference number and tick **I found this exact amount in the store's GCash account**. If you cannot check yet, leave it unticked: the sale is saved as **awaiting verification** and appears in Sales & Payments.

**Complete sale** records the sale, deducts the stock and shows the receipt (reference `TXN-…`, cashier, items, total, payment, change). **Print** prints just the receipt. If another device sold the last units first, the POS says which products are short and refreshes the stock.

## Sales & Payments (cashiers and admins)

One row per sale (POS or online pickup) with its payment state: **Paid**, **Unpaid** (cash not collected yet), **Awaiting verification** (GCash), **Rejected**, or **Not needed (cancelled)**. Filter by channel, method, status and date; search by any reference, customer or order. **Details** shows the items and every payment attempt with who recorded it and when.

**Review payment** (pending payments): check the store's own GCash history for the exact amount, type the reference number if it is not shown yet, then **Mark as verified** or **Reject**. A payment can be reviewed only once, a reference number can be used only once, and a sale can have only one verified payment.

## Inventory (cashiers and admins)

Each product shows **On hand** (on the shelf), **Reserved** (set aside for pickup orders), and **Available** (what can still be sold). **Low** means available is at or below the product's low-stock level.

- **Record stock → Stock received**: deliveries (a positive number; the reason is optional).
- **Record stock → Correction after a count**: add or remove units (for example -2) with a reason ("damaged", "count"). Stock can never go below 0 or below what is reserved.
- **History**: every change with the time, who did it, and why — including sales, pickups and reservations. Filter by product, kind of change and dates.
- **Low at N** (admins): change a product's low-stock level.

## Products and categories (admins)

- **Add product**: name, category, selling unit, price (like 18 or 18.50). Leave the SKU empty for the next automatic code (JS-035, …). Optional: low-stock level, description, photo (JPG, PNG or WebP up to 2 MB, uploaded when you choose it and used once you save). New products start with 0 in stock.
- **Edit**: change any field. Saving a different price removes the "demo" label.
- **Remove**: a product that was never ordered, sold or stocked is deleted; any other product is **archived** (hidden from the store and the POS, kept for receipts and reports). **Restore** brings an archived product back.
- **Categories**: **Add category** (the link name is made from the name), **Delete** only when the category has no products. Pictures, descriptions, order and visibility are edited in Website Content.

## Users (admins)

Lists staff and customer accounts. **Add staff user** creates a cashier or admin with a temporary password (at least 8 characters). **Deactivate** signs a person out at once and blocks sign-in (records stay); **Activate** undoes it. **Set password** gives an account a new password. **Orders (N)** on a customer shows their order history. You cannot deactivate your own account or the last active admin.

## Reports and Overview (admins)

- **Overview**: today's sales (POS and online), open orders, GCash payments to verify, low stock, recent orders, and the last 7 days.
- **Reports → Sales**: by day, week (Monday–Sunday) or month, with POS, online, cash, GCash and "awaiting verification" amounts, products sold and sales by category. POS sales count on the day of the sale; online orders count on the day they are picked up. Pending and cancelled orders are not sales.
- **Reports → Inventory**: stock now, stock value at current prices, and stock changes in the period.
- **Reports → Transactions**: every transaction in the period with its payment state.

## Store address and hours (testing values)

Website Content → Store Information starts with a **temporary test address**, "124 Conch Street, Bikini Bottom" (a fictional place), and opening hours **07:00–22:00**, shown as "7:00 AM – 10:00 PM". Wherever that address appears, the site adds "Temporary test address, not the real store location". The note disappears once you enter the real address. Open days and closed days are left empty until the store confirms them.

## After updating the website files

Refresh the page once. The service worker loads new files from the network first, so the phone does not keep showing an old version.

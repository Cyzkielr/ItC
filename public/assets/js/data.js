/*
 * Fallback data for when the PHP API is not running (for example a static preview).
 * With the API running, the catalogue comes from the database instead
 * (products, categories and inventory), so admins manage it there.
 *
 * Store details and page text are NOT here: they live in Website Content
 * (Admin > Website Content; defaults in assets/data/site-content.json).
 * Staff records (orders, payments, users, sales) are never invented: those
 * lists stay empty until their server endpoints exist.
 *
 * Pages read this only through StoreApp.api (core.js).
 */
window.STORE_FALLBACK_DATA = {
  // The only approved payment methods.
  paymentMethods: [
    {
      id: 'cash',
      label: 'Cash on pickup',
      posLabel: 'Cash',
      note: 'Pay the cashier when you collect your order. Your order stays unpaid until then.',
    },
    {
      id: 'gcash',
      label: 'GCash (manual verification)',
      posLabel: 'GCash (manual verification)',
      note: 'Store staff verify every GCash payment by hand. Your order stays unpaid until a staff member confirms it. Never share your MPIN, OTP, or password with anyone.',
    },
  ],

  // [id (slug), name, icon] — the icon is also used when the API provides the category.
  categories: [
    ['snacks', 'Snacks & Biscuits', 'cookie'],
    ['beverages', 'Soft Drinks & Beverages', 'cup-soda'],
    ['noodles', 'Instant Noodles', 'soup'],
    ['canned', 'Canned Goods', 'package-open'],
    ['rice', 'Rice & Basic Necessities', 'wheat'],
    ['personal-care', 'Toiletries & Personal Care', 'bubbles'],
    ['household', 'Household Essentials', 'spray-can'],
    ['condiments', 'Condiments & Seasonings', 'flask-conical'],
    ['candies', 'Candies & Sweets', 'candy'],
  ].map(([id, name, icon], index) => ({ id, name, icon, description: '', image: '', sortOrder: index + 1 })),

  // Same products as database/seed.sql. [id, sku, name, unit, price, categoryId, image, inStock]
  products: [
    ['p-chips', 'SKU-001', 'Potato Chips', 'Small pack', 18, 'snacks', 'snack-chips.webp', true],
    ['p-soda', 'SKU-002', 'Soft Drink', 'Glass bottle', 25, 'beverages', 'soft-drink.webp', true],
    ['p-noodles', 'SKU-003', 'Instant Noodles', '1 pack', 16, 'noodles', 'instant-noodles.webp', true],
    ['p-canned', 'SKU-004', 'Canned Sardines', '1 can', 28, 'canned', 'canned-goods.webp', true],
    ['p-rice', 'SKU-005', 'Well-milled Rice', 'Per kilo', 58, 'rice', 'rice.webp', true],
    ['p-soap', 'SKU-006', 'Bath Soap', '1 bar', 22, 'personal-care', 'soap.webp', true],
    ['p-detergent', 'SKU-007', 'Detergent Sachet', '1 sachet', 9, 'household', 'detergent.webp', true],
    ['p-soy', 'SKU-008', 'Soy Sauce', 'Small bottle', 12, 'condiments', 'soy-sauce.webp', true],
    ['p-candy', 'SKU-009', 'Hard Candy', 'Per piece', 1, 'candies', 'candies.webp', true],
  ].map(([id, sku, name, unit, price, categoryId, image, inStock]) => ({
    id,
    sku,
    name,
    unit,
    price,
    categoryId,
    image: 'assets/images/products/' + image,
    inStock,
  })),

  // Staff records have no server endpoints yet. Nothing is invented here.
  inventory: [],
  orders: [],
  transactions: [],
  payments: [],
  users: [],
  salesSummary: [],
};

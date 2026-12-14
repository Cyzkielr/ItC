/*
 * Frontend catalogue data, used when the PHP API is not running (for example
 * SPCK Preview or a plain static preview). With the API running, the catalogue
 * comes from the database instead (database/seed.sql has not been updated to
 * these products yet: that is backend-phase work).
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
      label: 'GCash at pickup',
      posLabel: 'GCash (checked by staff)',
      note: 'Pay with GCash at the counter when you collect your order. Staff check the payment in the store\'s GCash account before handing it over. Never share your MPIN, OTP, or password with anyone.',
    },
  ],

  // [id (slug), name, icon]. Slugs match the database categories where one exists.
  categories: [
    ['canned', 'Canned Goods', 'package-open'],
    ['noodles', 'Instant Noodles', 'soup'],
    ['snacks', 'Snacks & Biscuits', 'cookie'],
    ['beverages', 'Beverages', 'cup-soda'],
    ['coffee', 'Coffee & Other Drinks', 'coffee'],
    ['household', 'Household & Personal Care', 'spray-can'],
    ['condiments', 'Seasonings & Cooking Ingredients', 'utensils'],
  ].map(([id, name, icon], index) => ({ id, name, icon, description: '', image: '', sortOrder: index + 1 })),

  // Icons for category slugs that only exist in the database seed (used when the API is running).
  categoryIcons: {
    rice: 'wheat',
    'personal-care': 'bubbles',
    candies: 'candy',
  },

  /*
   * Catalogue products, using the store's supplied product photos
   * (assets/images/products/<id>.webp).
   *
   * DEMO VALUES — not Janet Store's real data:
   *   - price: placeholder amounts so the cart, checkout, and POS can be tried.
   *     Every product has demoPrice: true, and the pages label these prices as demo prices.
   *   - inStock: true for all; the photos do not mean the item is in stock.
   *   - sku: left empty; the store has not assigned product codes yet.
   * Replace with the store's real prices, codes, and stock in the backend phase.
   *
   * [id, name, unit (packaging shown in the photo), demo price, categoryId]
   */
  products: [
    ['argentina-corned-beef', 'Argentina Corned Beef', 'Per can', 40, 'canned'],
    ['argentina-meatloaf', 'Argentina Meatloaf', 'Per can', 25, 'canned'],
    ['cdo-karne-norte', 'CDO Karne Norte', 'Per can', 35, 'canned'],
    ['cdo-meatloaf', 'CDO Meatloaf', 'Per can', 25, 'canned'],
    ['lucky-me-beef', 'Lucky Me Beef', 'Per pack', 12, 'noodles'],
    ['lucky-me-chicken', 'Lucky Me Chicken', 'Per pack', 12, 'noodles'],
    ['pancit-canton-calamansi', 'Pancit Canton Calamansi', 'Per pack', 17, 'noodles'],
    ['pancit-canton-chilimansi', 'Pancit Canton Chilimansi', 'Per pack', 17, 'noodles'],
    ['pancit-canton-extra-hot', 'Pancit Canton Extra Hot', 'Per pack', 17, 'noodles'],
    ['pancit-canton-original', 'Pancit Canton Original', 'Per pack', 17, 'noodles'],
    ['pancit-canton-sweet-spicy', 'Pancit Canton Sweet & Spicy', 'Per pack', 17, 'noodles'],
    ['clover-chips', 'Clover Chips', 'Per pack', 10, 'snacks'],
    ['flat-tops', 'Flat Tops', 'Per piece', 2, 'snacks'],
    ['nova', 'Nova', 'Per pack', 10, 'snacks'],
    ['piattos', 'Piattos', 'Per pack', 20, 'snacks'],
    ['rebisco-chocolate', 'Rebisco Chocolate', 'Per pack', 8, 'snacks'],
    ['rebisco-combi', 'Rebisco Combi', 'Per pack', 8, 'snacks'],
    ['rebisco-extreme', 'Rebisco Extreme', 'Per pack', 8, 'snacks'],
    ['rebisco-wafer-time', 'Rebisco Wafer Time', 'Per pack', 8, 'snacks'],
    ['coca-cola', 'Coca-Cola', 'Per bottle', 20, 'beverages'],
    ['sprite', 'Sprite', 'Per bottle', 20, 'beverages'],
    ['zest-o-apple', 'Zest-O Apple', 'Per pouch', 12, 'beverages'],
    ['zest-o-choc-o', 'Zest-O Choc-O', 'Per pouch', 12, 'beverages'],
    ['zest-o-orange', 'Zest-O Orange', 'Per pouch', 12, 'beverages'],
    ['bear-brand-swak', 'Bear Brand Swak', 'Per sachet', 12, 'coffee'],
    ['kopiko-brown-twin-pack', 'Kopiko Brown Twin Pack', 'Twin pack', 15, 'coffee'],
    ['milo-sachet', 'Milo Sachet', 'Per sachet', 10, 'coffee'],
    ['nescafe-stick', 'Nescafe Stick', 'Per stick', 8, 'coffee'],
    ['clear-men-shampoo', 'Clear Men Shampoo', 'Per sachet', 8, 'household'],
    ['colgate-green', 'Colgate Green', 'Per pack', 25, 'household'],
    ['downy-antibac', 'Downy Antibac', 'Per sachet', 8, 'household'],
    ['ginisa-mix', 'Ginisa Mix', 'Per sachet', 5, 'condiments'],
    ['magic-sarap', 'Magic Sarap', 'Per sachet', 5, 'condiments'],
    ['star-margarine', 'Star Margarine', 'Twin pack', 20, 'condiments'],
  ].map(([id, name, unit, price, categoryId]) => ({
    id,
    sku: '',
    name,
    unit,
    price,
    demoPrice: true,
    categoryId,
    image: `assets/images/products/${id}.webp`,
    inStock: true,
  })),

  // Staff records have no server endpoints yet. Nothing is invented here.
  inventory: [],
  orders: [],
  transactions: [],
  payments: [],
  users: [],
  salesSummary: [],
};

/*
 * SAMPLE DATA — static preview only.
 *
 * Every name, price, stock level, person and record below is a placeholder.
 * None of it is real store data, and nothing here is saved anywhere.
 *
 * Pages do not read this object directly. They go through Tindahan.api
 * (core.js), which is the single place to change when the PHP API is ready.
 * Field names follow database/schema.sql, written in camelCase.
 */
window.TINDAHAN_SAMPLE = {
  // Bracketed values are placeholders until the owner confirms the real details.
  store: {
    name: 'Tindahan',
    address: '[Street / Block & Lot], [Barangay], [City / Municipality]',
    phone: '[0900 000 0000]',
    email: '[hello@yourstore.ph]',
    hours: '[Opening] – [Closing]',
  },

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

  // [id (slug), name, icon]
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
  ].map(([id, name, icon]) => ({ id, name, icon })),

  // [id, sku, name, unit, price, categoryId, image, inStock]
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
    image,
    inStock,
  })),

  inventory: [
    { productId: 'p-chips', onHand: 42, reserved: 3, lowStockThreshold: 5 },
    { productId: 'p-soda', onHand: 8, reserved: 2, lowStockThreshold: 10 },
    { productId: 'p-noodles', onHand: 56, reserved: 5, lowStockThreshold: 10 },
    { productId: 'p-canned', onHand: 4, reserved: 1, lowStockThreshold: 5 },
  ],

  // status: pending | confirmed | ready | completed | cancelled (orders.status)
  // paymentStatus: unpaid | pending | verified | rejected (kept separate from status)
  orders: [
    { reference: 'ORD-1048', customer: 'Maria Santos', itemCount: 6, total: 385, status: 'pending', paymentMethod: 'cash', paymentStatus: 'unpaid', createdAt: '2026-11-24T10:42:00+08:00' },
    { reference: 'ORD-1047', customer: 'Juan Dela Cruz', itemCount: 4, total: 214, status: 'ready', paymentMethod: 'cash', paymentStatus: 'unpaid', createdAt: '2026-11-24T10:18:00+08:00' },
    { reference: 'ORD-1046', customer: 'Angela Reyes', itemCount: 9, total: 562, status: 'completed', paymentMethod: 'cash', paymentStatus: 'verified', createdAt: '2026-11-24T09:56:00+08:00' },
    { reference: 'ORD-1045', customer: 'Carlo Mendoza', itemCount: null, total: 148, status: 'pending', paymentMethod: 'gcash', paymentStatus: 'pending', createdAt: '2026-11-24T09:31:00+08:00' },
  ],

  transactions: [
    { reference: 'TXN-2081', channel: 'pos', cashier: 'A. Rivera', total: 385, status: 'completed' },
    { reference: 'TXN-2080', channel: 'online', cashier: null, total: 214, status: 'completed' },
    { reference: 'TXN-2079', channel: 'pos', cashier: 'M. Cruz', total: 562, status: 'completed' },
  ],

  // status: pending | verified | rejected (payments.status)
  payments: [
    { reference: 'GC-728419', orderReference: 'ORD-1045', method: 'gcash', amount: 148, status: 'pending' },
    { reference: 'GC-982144', orderReference: 'ORD-1042', method: 'gcash', amount: 326, status: 'verified' },
    { reference: 'GC-501773', orderReference: 'ORD-1039', method: 'gcash', amount: 215, status: 'rejected' },
  ],

  users: [
    { name: 'Store Admin', email: 'admin@tindahan.test', role: 'admin', createdAt: '2026-11-02', active: true },
    { name: 'Alex Rivera', email: 'cashier@tindahan.test', role: 'cashier', createdAt: '2026-11-05', active: true },
    { name: 'Maria Santos', email: 'customer@example.test', role: 'customer', createdAt: '2026-11-12', active: true },
  ],

  salesSummary: [
    { period: 'Today', pos: 2740, online: 1540, orders: 12 },
    { period: 'This week', pos: 16280, online: 8450, orders: 78 },
    { period: 'This month', pos: 61400, online: 32100, orders: 296 },
  ],
};

-- =====================================================================
-- Janet Store — starting seed data
-- Run after schema.sql, on the database you selected:
--   mariadb sari_sari_store < database/seed.sql
--
-- * Safe to run again: each block inserts only rows that are missing
--   (matched by slug, SKU, email or setting key), so nothing is duplicated
--   and nothing you changed later is overwritten.
-- * All records are SAMPLE data. Bracketed values are placeholders.
-- * Products, prices and units match public/assets/js/data.js.
-- * Inventory starts with nothing reserved: reserved stock must always
--   come from real rows in inventory_reservations.
-- * The two staff accounts CANNOT log in. Their password hashes are real
--   bcrypt hashes of random throwaway values that were never stored.
--   To use an account, set your own password (see README.md).
-- =====================================================================

-- ---------- Store settings ----------
CREATE TEMPORARY TABLE seed_settings (
  setting_key VARCHAR(100) PRIMARY KEY,
  setting_value TEXT NULL
);
-- Store name, address, contact details, hours and other public text are website
-- content: they are edited in Admin > Website Content (defaults:
-- public/assets/data/site-content.json), so they are not duplicated here.
INSERT INTO seed_settings (setting_key, setting_value) VALUES
  ('currency', 'PHP'),
  ('fulfillment', 'pickup_only'),
  ('payment_methods', 'cash,gcash'),
  -- Used when a new product's inventory row is created; each product can then differ.
  ('default_low_stock_threshold', '5');

INSERT INTO store_settings (setting_key, setting_value)
SELECT s.setting_key, s.setting_value
FROM seed_settings s
LEFT JOIN store_settings t ON t.setting_key = s.setting_key
WHERE t.setting_key IS NULL;

-- ---------- Categories ----------
CREATE TEMPORARY TABLE seed_categories (
  slug VARCHAR(110) PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  sort_order INT NOT NULL
);
INSERT INTO seed_categories (slug, name, sort_order) VALUES
  ('snacks', 'Snacks & Biscuits', 1),
  ('beverages', 'Soft Drinks & Beverages', 2),
  ('noodles', 'Instant Noodles', 3),
  ('canned', 'Canned Goods', 4),
  ('rice', 'Rice & Basic Necessities', 5),
  ('personal-care', 'Toiletries & Personal Care', 6),
  ('household', 'Household Essentials', 7),
  ('condiments', 'Condiments & Seasonings', 8),
  ('candies', 'Candies & Sweets', 9);

INSERT INTO categories (name, slug, sort_order)
SELECT s.name, s.slug, s.sort_order
FROM seed_categories s
LEFT JOIN categories c ON c.slug = s.slug
WHERE c.id IS NULL;

-- ---------- Products and inventory ----------
CREATE TEMPORARY TABLE seed_products (
  sku VARCHAR(80) PRIMARY KEY,
  category_slug VARCHAR(110) NOT NULL,
  name VARCHAR(180) NOT NULL,
  unit VARCHAR(60) NOT NULL,
  selling_price DECIMAL(12,2) NOT NULL,
  image_path VARCHAR(255) NOT NULL,
  quantity_on_hand INT NOT NULL,
  low_stock_threshold INT NOT NULL
);
INSERT INTO seed_products
  (sku, category_slug, name, unit, selling_price, image_path, quantity_on_hand, low_stock_threshold)
VALUES
  ('SKU-001', 'snacks', 'Potato Chips', 'Small pack', 18.00, 'snack-chips.webp', 42, 5),
  ('SKU-002', 'beverages', 'Soft Drink', 'Glass bottle', 25.00, 'soft-drink.webp', 8, 10),
  ('SKU-003', 'noodles', 'Instant Noodles', '1 pack', 16.00, 'instant-noodles.webp', 56, 10),
  ('SKU-004', 'canned', 'Canned Sardines', '1 can', 28.00, 'canned-goods.webp', 4, 5),
  ('SKU-005', 'rice', 'Well-milled Rice', 'Per kilo', 58.00, 'rice.webp', 25, 5),
  ('SKU-006', 'personal-care', 'Bath Soap', '1 bar', 22.00, 'soap.webp', 30, 5),
  ('SKU-007', 'household', 'Detergent Sachet', '1 sachet', 9.00, 'detergent.webp', 60, 10),
  ('SKU-008', 'condiments', 'Soy Sauce', 'Small bottle', 12.00, 'soy-sauce.webp', 20, 5),
  ('SKU-009', 'candies', 'Hard Candy', 'Per piece', 1.00, 'candies.webp', 200, 20);

INSERT INTO products (category_id, sku, name, unit, selling_price, image_path)
SELECT c.id, s.sku, s.name, s.unit, s.selling_price, s.image_path
FROM seed_products s
JOIN categories c ON c.slug = s.category_slug
LEFT JOIN products p ON p.sku = s.sku
WHERE p.id IS NULL;

INSERT INTO inventory (product_id, quantity_on_hand, quantity_reserved, low_stock_threshold)
SELECT p.id, s.quantity_on_hand, 0, s.low_stock_threshold
FROM seed_products s
JOIN products p ON p.sku = s.sku
LEFT JOIN inventory i ON i.product_id = p.id
WHERE i.product_id IS NULL;

-- ---------- Staff accounts (cannot log in until you set a password) ----------
CREATE TEMPORARY TABLE seed_users (
  email VARCHAR(190) PRIMARY KEY,
  full_name VARCHAR(150) NOT NULL,
  role VARCHAR(20) NOT NULL,
  password_hash VARCHAR(255) NOT NULL
);
INSERT INTO seed_users (email, full_name, role, password_hash) VALUES
  ('admin@janetstore.test', 'Janet Store Admin', 'admin',
   '$2y$10$ILHkZkZ.gj/nxGmHQA/GsuW/8r7LzXxcx5Boa8O7K7S697Bc573ES'),
  ('cashier@janetstore.test', 'Janet Store Cashier', 'cashier',
   '$2y$10$eVSb5fNjZuSjFfVQAezh1u6hr4HLVVo2sSdMNHf.GU9TvIq6Xpw92');

INSERT INTO users (full_name, email, password_hash, role)
SELECT s.full_name, s.email, s.password_hash, s.role
FROM seed_users s
LEFT JOIN users u ON u.email = s.email
WHERE u.id IS NULL;

DROP TEMPORARY TABLE seed_settings, seed_categories, seed_products, seed_users;

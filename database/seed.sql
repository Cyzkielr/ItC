-- =====================================================================
-- Janet Store — starting seed data
-- Run after schema.sql, on the database you selected:
--   mariadb sari_sari_store < database/seed.sql
--
-- * Safe to run again: each block inserts only rows that are missing
--   (matched by slug, SKU, email or setting key), so nothing is duplicated
--   and nothing you changed later is overwritten.
-- * Categories and the 34 products match the website catalogue
--   (public/assets/js/data.js) and its product photos.
-- * PRICES ARE DEMO VALUES: Janet Store has not published its real prices.
--   Their SKUs are listed in the setting 'demo_price_skus'; the website shows
--   "Demo price" for them until an admin saves a different price.
-- * PRODUCT CODES JS-001 ... JS-034 are placeholder internal codes, not
--   barcodes. Admins can change them in Admin > Products.
-- * STOCK STARTS AT 0 for every product. Nothing can be ordered or sold until
--   staff record the real stock in Admin > Inventory ("Stock received").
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
  ('default_low_stock_threshold', '5'),
  -- Products whose price is still a demo value (removed per product when an admin changes its price).
  ('demo_price_skus', '["JS-001","JS-002","JS-003","JS-004","JS-005","JS-006","JS-007","JS-008","JS-009","JS-010","JS-011","JS-012","JS-013","JS-014","JS-015","JS-016","JS-017","JS-018","JS-019","JS-020","JS-021","JS-022","JS-023","JS-024","JS-025","JS-026","JS-027","JS-028","JS-029","JS-030","JS-031","JS-032","JS-033","JS-034"]');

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
  ('canned', 'Canned Goods', 1),
  ('noodles', 'Instant Noodles', 2),
  ('snacks', 'Snacks & Biscuits', 3),
  ('beverages', 'Beverages', 4),
  ('coffee', 'Coffee & Other Drinks', 5),
  ('household', 'Household & Personal Care', 6),
  ('condiments', 'Seasonings & Cooking Ingredients', 7);

INSERT INTO categories (name, slug, sort_order)
SELECT s.name, s.slug, s.sort_order
FROM seed_categories s
LEFT JOIN categories c ON c.slug = s.slug
WHERE c.id IS NULL;

-- ---------- Products and inventory (demo prices, 0 in stock) ----------
CREATE TEMPORARY TABLE seed_products (
  sku VARCHAR(80) PRIMARY KEY,
  category_slug VARCHAR(110) NOT NULL,
  name VARCHAR(180) NOT NULL,
  unit VARCHAR(60) NOT NULL,
  selling_price DECIMAL(12,2) NOT NULL,
  image_path VARCHAR(255) NOT NULL
);
INSERT INTO seed_products (sku, category_slug, name, unit, selling_price, image_path) VALUES
  ('JS-001', 'canned', 'Argentina Corned Beef', 'Per can', 40.00, 'argentina-corned-beef.webp'),
  ('JS-002', 'canned', 'Argentina Meatloaf', 'Per can', 25.00, 'argentina-meatloaf.webp'),
  ('JS-003', 'canned', 'CDO Karne Norte', 'Per can', 35.00, 'cdo-karne-norte.webp'),
  ('JS-004', 'canned', 'CDO Meatloaf', 'Per can', 25.00, 'cdo-meatloaf.webp'),
  ('JS-005', 'noodles', 'Lucky Me Beef', 'Per pack', 12.00, 'lucky-me-beef.webp'),
  ('JS-006', 'noodles', 'Lucky Me Chicken', 'Per pack', 12.00, 'lucky-me-chicken.webp'),
  ('JS-007', 'noodles', 'Pancit Canton Calamansi', 'Per pack', 17.00, 'pancit-canton-calamansi.webp'),
  ('JS-008', 'noodles', 'Pancit Canton Chilimansi', 'Per pack', 17.00, 'pancit-canton-chilimansi.webp'),
  ('JS-009', 'noodles', 'Pancit Canton Extra Hot', 'Per pack', 17.00, 'pancit-canton-extra-hot.webp'),
  ('JS-010', 'noodles', 'Pancit Canton Original', 'Per pack', 17.00, 'pancit-canton-original.webp'),
  ('JS-011', 'noodles', 'Pancit Canton Sweet & Spicy', 'Per pack', 17.00, 'pancit-canton-sweet-spicy.webp'),
  ('JS-012', 'snacks', 'Clover Chips', 'Per pack', 10.00, 'clover-chips.webp'),
  ('JS-013', 'snacks', 'Flat Tops', 'Per piece', 2.00, 'flat-tops.webp'),
  ('JS-014', 'snacks', 'Nova', 'Per pack', 10.00, 'nova.webp'),
  ('JS-015', 'snacks', 'Piattos', 'Per pack', 20.00, 'piattos.webp'),
  ('JS-016', 'snacks', 'Rebisco Chocolate', 'Per pack', 8.00, 'rebisco-chocolate.webp'),
  ('JS-017', 'snacks', 'Rebisco Combi', 'Per pack', 8.00, 'rebisco-combi.webp'),
  ('JS-018', 'snacks', 'Rebisco Extreme', 'Per pack', 8.00, 'rebisco-extreme.webp'),
  ('JS-019', 'snacks', 'Rebisco Wafer Time', 'Per pack', 8.00, 'rebisco-wafer-time.webp'),
  ('JS-020', 'beverages', 'Coca-Cola', 'Per bottle', 20.00, 'coca-cola.webp'),
  ('JS-021', 'beverages', 'Sprite', 'Per bottle', 20.00, 'sprite.webp'),
  ('JS-022', 'beverages', 'Zest-O Apple', 'Per pouch', 12.00, 'zest-o-apple.webp'),
  ('JS-023', 'beverages', 'Zest-O Choc-O', 'Per pouch', 12.00, 'zest-o-choc-o.webp'),
  ('JS-024', 'beverages', 'Zest-O Orange', 'Per pouch', 12.00, 'zest-o-orange.webp'),
  ('JS-025', 'coffee', 'Bear Brand Swak', 'Per sachet', 12.00, 'bear-brand-swak.webp'),
  ('JS-026', 'coffee', 'Kopiko Brown Twin Pack', 'Twin pack', 15.00, 'kopiko-brown-twin-pack.webp'),
  ('JS-027', 'coffee', 'Milo Sachet', 'Per sachet', 10.00, 'milo-sachet.webp'),
  ('JS-028', 'coffee', 'Nescafe Stick', 'Per stick', 8.00, 'nescafe-stick.webp'),
  ('JS-029', 'household', 'Clear Men Shampoo', 'Per sachet', 8.00, 'clear-men-shampoo.webp'),
  ('JS-030', 'household', 'Colgate Green', 'Per pack', 25.00, 'colgate-green.webp'),
  ('JS-031', 'household', 'Downy Antibac', 'Per sachet', 8.00, 'downy-antibac.webp'),
  ('JS-032', 'condiments', 'Ginisa Mix', 'Per sachet', 5.00, 'ginisa-mix.webp'),
  ('JS-033', 'condiments', 'Magic Sarap', 'Per sachet', 5.00, 'magic-sarap.webp'),
  ('JS-034', 'condiments', 'Star Margarine', 'Twin pack', 20.00, 'star-margarine.webp');

INSERT INTO products (category_id, sku, name, unit, selling_price, image_path)
SELECT c.id, s.sku, s.name, s.unit, s.selling_price, s.image_path
FROM seed_products s
JOIN categories c ON c.slug = s.category_slug
LEFT JOIN products p ON p.sku = s.sku
WHERE p.id IS NULL;

-- Every product gets one inventory row. Nothing is reserved and nothing is on
-- hand: real stock is recorded later as stock_in movements, so the audit trail
-- always adds up.
INSERT INTO inventory (product_id, quantity_on_hand, quantity_reserved, low_stock_threshold)
SELECT p.id, 0, 0, 5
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

DROP TEMPORARY TABLE seed_settings;
DROP TEMPORARY TABLE seed_categories;
DROP TEMPORARY TABLE seed_products;
DROP TEMPORARY TABLE seed_users;

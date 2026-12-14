-- =====================================================================
-- Migration 2026-12-14-001: move an EXISTING database to the 34-product
-- catalogue. Data only: the 13 tables and their columns do not change.
--
-- Only needed if you imported the OLD seed.sql (9 sample products SKU-001..009
-- and 9 categories). For a new database, run schema.sql + seed.sql instead.
--
--   1. Archives the 9 old sample products (is_active = 0). They are kept, not
--      deleted, in case any test order or sale refers to them.
--   2. Renames the 3 old sample categories whose website name changed, but
--      ONLY if they still have the original sample name (your own edits stay).
--   3. Hides the old sample categories that the new catalogue does not use
--      (rice, personal-care, candies) if they have no active products.
--   4. Sets the display order used by the website.
-- Then run seed.sql again: it adds the Coffee category, the 34 products
-- (JS-001..JS-034, demo prices, 0 in stock) and the demo-price list.
--
-- Note: the old seed put stock straight into inventory without stock
-- movements, so the archived sample products' history does not add up. They
-- are hidden everywhere; the new products start at 0 and do add up.
--
-- Status: written for MySQL 8 / MariaDB 10.5+, NOT yet run on MySQL/MariaDB.
-- Back up first:  mariadb-dump your_db > backup.sql
-- Rollback: restore that backup.
-- =====================================================================

UPDATE products SET is_active = 0
WHERE sku IN ('SKU-001','SKU-002','SKU-003','SKU-004','SKU-005','SKU-006','SKU-007','SKU-008','SKU-009');

UPDATE categories SET name = 'Beverages' WHERE slug = 'beverages' AND name = 'Soft Drinks & Beverages';
UPDATE categories SET name = 'Household & Personal Care' WHERE slug = 'household' AND name = 'Household Essentials';
UPDATE categories SET name = 'Seasonings & Cooking Ingredients' WHERE slug = 'condiments' AND name = 'Condiments & Seasonings';

UPDATE categories c
LEFT JOIN (SELECT category_id, COUNT(*) AS n FROM products WHERE is_active = 1 GROUP BY category_id) a
  ON a.category_id = c.id
SET c.is_active = 0
WHERE c.slug IN ('rice', 'personal-care', 'candies') AND COALESCE(a.n, 0) = 0;

UPDATE categories SET sort_order = 1 WHERE slug = 'canned';
UPDATE categories SET sort_order = 2 WHERE slug = 'noodles';
UPDATE categories SET sort_order = 3 WHERE slug = 'snacks';
UPDATE categories SET sort_order = 4 WHERE slug = 'beverages';
UPDATE categories SET sort_order = 6 WHERE slug = 'household';
UPDATE categories SET sort_order = 7 WHERE slug = 'condiments';

SELECT slug, name, sort_order, is_active FROM categories ORDER BY sort_order, name;

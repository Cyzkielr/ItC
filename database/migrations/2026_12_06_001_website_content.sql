-- =====================================================================
-- Migration 2026-12-06-001: Website Content Management (Janet Store)
--
-- Run ONCE on a database that already has the 2026-12-05 schema:
--   mariadb your_db < database/migrations/2026_12_06_001_website_content.sql
-- New databases: just run database/schema.sql + database/seed.sql instead.
--
-- What it does
--   1. categories: adds description, image_path, sort_order (+ index).
--      Existing rows and product links are untouched; is_active now means
--      "visible on the website".
--   2. Gives the 9 standard categories their default display order.
--   3. Removes the old seeded store_name/address/phone/email/hours rows from
--      store_settings ONLY if they still hold the original seed placeholder
--      text. Those details now live in Website Content (edited in Admin).
--      Anything you changed yourself is kept; step 4 lists it so you can copy
--      it into Admin > Website Content and then delete it by hand.
--
-- Status: written to match schema.sql; NOT yet executed against MySQL/MariaDB.
-- Back up first. Rollback: restore the backup.
-- =====================================================================

ALTER TABLE categories
  ADD COLUMN description TEXT NULL AFTER slug,
  ADD COLUMN image_path VARCHAR(255) NULL AFTER description,
  ADD COLUMN sort_order INT NOT NULL DEFAULT 0 AFTER image_path,
  ADD KEY idx_categories_sort (sort_order, name);

UPDATE categories
SET sort_order = FIELD(slug, 'snacks', 'beverages', 'noodles', 'canned', 'rice',
                       'personal-care', 'household', 'condiments', 'candies')
WHERE slug IN ('snacks', 'beverages', 'noodles', 'canned', 'rice',
               'personal-care', 'household', 'condiments', 'candies');

DELETE FROM store_settings
WHERE (setting_key, setting_value) IN (
  ('store_name', 'Tindahan'),
  ('store_address', '[Street / Block & Lot], [Barangay], [City / Municipality]'),
  ('store_phone', '[0900 000 0000]'),
  ('store_email', '[hello@yourstore.ph]'),
  ('store_hours', 'Monday - Saturday: [Opening] - [Closing]')
);

-- 4. Anything left here was edited by you: re-enter it in Admin > Website Content.
SELECT setting_key, setting_value AS move_this_to_website_content
FROM store_settings
WHERE setting_key IN ('store_name', 'store_address', 'store_phone', 'store_email', 'store_hours');

-- =====================================================================
-- Janet Store (sari-sari store system) — database schema
-- Target: MySQL 8.0.16+ or MariaDB 10.5+ (InnoDB, CHECK constraints enforced).
--
-- Run on an EMPTY database that you created and selected yourself, e.g.
--   mariadb sari_sari_store < database/schema.sql
-- This file intentionally has no CREATE DATABASE / USE, so the same script can
-- build the real database or a disposable *_test database.
--
-- Rules kept by the database itself (see docs/database-design.md):
--   * 0 <= quantity_reserved <= quantity_on_hand  (no overselling, no negative stock)
--   * Payments: cash or GCash only; one verified payment per transaction;
--     unique GCash reference; verifier and time required once finalized.
--   * Every stock movement states what moved (on-hand vs reserved) and why.
-- Workflow rules (who may do what, in which order) live in the PHP service
-- layer; database/tests/workflow_procedures.sql is the reference version.
--
-- Foreign keys without an ON DELETE clause behave as RESTRICT: a parent row
-- that is still referenced cannot be deleted. Staff users, orders and
-- transactions are therefore kept (deactivated or cancelled), so audit rows
-- never lose their references. (MySQL also forbids CHECK constraints on
-- columns whose foreign key uses CASCADE or SET NULL.)
-- =====================================================================

CREATE TABLE users (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 full_name VARCHAR(150) NOT NULL,
 email VARCHAR(190) NOT NULL UNIQUE,
 password_hash VARCHAR(255) NOT NULL,
 role ENUM('admin','cashier','customer') NOT NULL DEFAULT 'customer',
 -- Staff are deactivated, never deleted, so audit records keep their actor.
 is_active TINYINT(1) NOT NULL DEFAULT 1,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE customers (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 user_id BIGINT UNSIGNED NULL UNIQUE,
 phone VARCHAR(30) NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT fk_customers_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE categories (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 name VARCHAR(100) NOT NULL UNIQUE,
 slug VARCHAR(110) NOT NULL UNIQUE,
 description TEXT NULL,
 -- Path inside public/, e.g. 'uploads/site/category-....webp'. NULL = use the category icon.
 image_path VARCHAR(255) NULL,
 -- Lower numbers are shown first on the website.
 sort_order INT NOT NULL DEFAULT 0,
 -- 1 = visible on the website (category tiles, filters and its products); 0 = hidden.
 is_active TINYINT(1) NOT NULL DEFAULT 1,
 KEY idx_categories_sort (sort_order, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE products (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 category_id BIGINT UNSIGNED NOT NULL,
 sku VARCHAR(80) NOT NULL UNIQUE,
 name VARCHAR(180) NOT NULL,
 description TEXT NULL,
 unit VARCHAR(60) NOT NULL,
 selling_price DECIMAL(12,2) NOT NULL DEFAULT 0,
 -- File name inside public/assets/images/products/, e.g. 'rice.webp'.
 image_path VARCHAR(255) NULL,
 is_active TINYINT(1) NOT NULL DEFAULT 1,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
 CONSTRAINT fk_products_category FOREIGN KEY(category_id) REFERENCES categories(id),
 CONSTRAINT chk_products_price CHECK (selling_price >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per product. Available to sell = quantity_on_hand - quantity_reserved.
CREATE TABLE inventory (
 product_id BIGINT UNSIGNED PRIMARY KEY,
 quantity_on_hand INT NOT NULL DEFAULT 0,
 quantity_reserved INT NOT NULL DEFAULT 0,
 low_stock_threshold INT NOT NULL DEFAULT 5,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 CONSTRAINT fk_inventory_product FOREIGN KEY(product_id) REFERENCES products(id),
 CONSTRAINT chk_inventory_quantities CHECK (
   quantity_on_hand >= 0
   AND quantity_reserved >= 0
   AND quantity_reserved <= quantity_on_hand
 ),
 CONSTRAINT chk_inventory_threshold CHECK (low_stock_threshold >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- An online pickup request and its fulfillment lifecycle (never a sale by itself).
CREATE TABLE orders (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 order_reference VARCHAR(40) NOT NULL UNIQUE,
 customer_id BIGINT UNSIGNED NULL,
 guest_name VARCHAR(150) NULL,
 guest_phone VARCHAR(30) NULL,
 fulfillment_type ENUM('pickup') NOT NULL DEFAULT 'pickup',
 status ENUM('pending','confirmed','ready','completed','cancelled') NOT NULL DEFAULT 'pending',
 notes TEXT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT fk_orders_customer FOREIGN KEY(customer_id) REFERENCES customers(id) ON DELETE SET NULL,
 KEY idx_orders_status_created (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A financial sale. Online sales link to exactly one order; POS sales have no order.
-- A sale counts in reports when channel = 'pos', or when its order is 'completed'.
CREATE TABLE transactions (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 order_id BIGINT UNSIGNED NULL UNIQUE,
 channel ENUM('online','pos') NOT NULL,
 transaction_reference VARCHAR(40) NOT NULL UNIQUE,
 subtotal DECIMAL(12,2) NOT NULL,
 total DECIMAL(12,2) NOT NULL,
 cashier_user_id BIGINT UNSIGNED NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT fk_transactions_order FOREIGN KEY(order_id) REFERENCES orders(id),
 CONSTRAINT fk_transactions_cashier FOREIGN KEY(cashier_user_id) REFERENCES users(id),
 CONSTRAINT chk_transactions_amounts CHECK (subtotal >= 0 AND total >= 0),
 CONSTRAINT chk_transactions_channel CHECK (
   (channel = 'online' AND order_id IS NOT NULL)
   OR (channel = 'pos' AND order_id IS NULL AND cashier_user_id IS NOT NULL)
 ),
 KEY idx_transactions_channel_created (channel, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Shared by online and POS sales. Snapshots keep old receipts accurate after edits.
CREATE TABLE transaction_items (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 transaction_id BIGINT UNSIGNED NOT NULL,
 product_id BIGINT UNSIGNED NULL,
 sku_snapshot VARCHAR(80) NOT NULL,
 name_snapshot VARCHAR(180) NOT NULL,
 unit_price DECIMAL(12,2) NOT NULL,
 quantity INT NOT NULL,
 line_total DECIMAL(12,2) NOT NULL,
 CONSTRAINT fk_items_transaction FOREIGN KEY(transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,
 CONSTRAINT fk_items_product FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE SET NULL,
 CONSTRAINT chk_items_values CHECK (
   quantity > 0
   AND unit_price >= 0
   AND line_total = unit_price * quantity
 )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Stock held for an online order. One row per product per order, so it is
-- released or consumed exactly once (status moves away from 'reserved').
CREATE TABLE inventory_reservations (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 order_id BIGINT UNSIGNED NOT NULL,
 product_id BIGINT UNSIGNED NOT NULL,
 quantity INT NOT NULL,
 status ENUM('reserved','consumed','released') NOT NULL DEFAULT 'reserved',
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT fk_reservations_order FOREIGN KEY(order_id) REFERENCES orders(id),
 CONSTRAINT fk_reservations_product FOREIGN KEY(product_id) REFERENCES products(id),
 CONSTRAINT uq_reservations_order_product UNIQUE (order_id, product_id),
 CONSTRAINT chk_reservations_quantity CHECK (quantity > 0),
 KEY idx_reservations_product_status (product_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Payment attempts for a transaction. Approved methods: cash and GCash only.
--   cash  = Cash on pickup / POS cash. No reference number. 'verified' means a
--           staff member collected the cash (verified_by = the collector).
--   gcash = Manually verified by staff. A reference number alone is not proof;
--           verified_by / verified_at record who checked it and when.
-- A transaction may have several attempts, but only one can be 'verified'.
CREATE TABLE payments (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 transaction_id BIGINT UNSIGNED NOT NULL,
 method ENUM('cash','gcash') NOT NULL,
 amount DECIMAL(12,2) NOT NULL,
 reference_number VARCHAR(120) NULL,
 status ENUM('pending','verified','rejected') NOT NULL DEFAULT 'pending',
 verified_by BIGINT UNSIGNED NULL,
 verified_at DATETIME NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 -- Holds transaction_id only while status = 'verified'; the UNIQUE key below
 -- then allows at most one verified payment per transaction.
 verified_transaction_id BIGINT UNSIGNED
   GENERATED ALWAYS AS (IF(status = 'verified', transaction_id, NULL)) STORED,
 CONSTRAINT fk_payments_transaction FOREIGN KEY(transaction_id) REFERENCES transactions(id),
 CONSTRAINT fk_payments_verifier FOREIGN KEY(verified_by) REFERENCES users(id),
 CONSTRAINT uq_payments_reference UNIQUE (method, reference_number),
 CONSTRAINT uq_payments_one_verified UNIQUE (verified_transaction_id),
 CONSTRAINT chk_payments_amount CHECK (amount > 0),
 CONSTRAINT chk_payments_reference CHECK (
   (method = 'cash' AND reference_number IS NULL)
   OR (method = 'gcash' AND (status <> 'verified' OR reference_number IS NOT NULL))
 ),
 CONSTRAINT chk_payments_review CHECK (
   (status = 'pending' AND verified_by IS NULL AND verified_at IS NULL)
   OR (status IN ('verified','rejected') AND verified_by IS NOT NULL AND verified_at IS NOT NULL)
 ),
 KEY idx_payments_status_created (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Audit trail for every inventory change.
--   quantity_change = change to inventory.quantity_on_hand (physical stock)
--   reserved_change = change to inventory.quantity_reserved
-- The CHECK fixes the shape of each movement type and its required references.
CREATE TABLE stock_movements (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 product_id BIGINT UNSIGNED NOT NULL,
 user_id BIGINT UNSIGNED NULL,
 order_id BIGINT UNSIGNED NULL,
 transaction_id BIGINT UNSIGNED NULL,
 movement_type ENUM('stock_in','adjustment','pos_sale','pickup_sale','reservation','release') NOT NULL,
 quantity_change INT NOT NULL DEFAULT 0,
 reserved_change INT NOT NULL DEFAULT 0,
 notes VARCHAR(255) NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT fk_movements_product FOREIGN KEY(product_id) REFERENCES products(id),
 CONSTRAINT fk_movements_user FOREIGN KEY(user_id) REFERENCES users(id),
 CONSTRAINT fk_movements_order FOREIGN KEY(order_id) REFERENCES orders(id),
 CONSTRAINT fk_movements_transaction FOREIGN KEY(transaction_id) REFERENCES transactions(id),
 CONSTRAINT chk_movements_shape CHECK (
   (movement_type = 'stock_in' AND quantity_change > 0 AND reserved_change = 0
     AND user_id IS NOT NULL)
   OR (movement_type = 'adjustment' AND quantity_change <> 0 AND reserved_change = 0
     AND user_id IS NOT NULL AND notes IS NOT NULL)
   OR (movement_type = 'reservation' AND quantity_change = 0 AND reserved_change > 0
     AND order_id IS NOT NULL)
   OR (movement_type = 'release' AND quantity_change = 0 AND reserved_change < 0
     AND order_id IS NOT NULL)
   OR (movement_type = 'pickup_sale' AND quantity_change < 0 AND reserved_change = quantity_change
     AND order_id IS NOT NULL AND transaction_id IS NOT NULL AND user_id IS NOT NULL)
   OR (movement_type = 'pos_sale' AND quantity_change < 0 AND reserved_change = 0
     AND transaction_id IS NOT NULL AND user_id IS NOT NULL)
 ),
 KEY idx_movements_product_created (product_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Every order status change, including creation (old_status = NULL).
CREATE TABLE order_status_history (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 order_id BIGINT UNSIGNED NOT NULL,
 changed_by BIGINT UNSIGNED NULL,
 old_status ENUM('pending','confirmed','ready','completed','cancelled') NULL,
 new_status ENUM('pending','confirmed','ready','completed','cancelled') NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT fk_status_order FOREIGN KEY(order_id) REFERENCES orders(id),
 CONSTRAINT fk_status_user FOREIGN KEY(changed_by) REFERENCES users(id),
 CONSTRAINT chk_status_change CHECK (old_status IS NULL OR old_status <> new_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Store-wide settings as key/value pairs. Website content edited in Admin is kept
-- here as two JSON documents (see docs/database-design.md):
--   site_content_draft      saved in the editor, visible only in admin preview
--   site_content_published  what the public website shows
CREATE TABLE store_settings (
 setting_key VARCHAR(100) PRIMARY KEY,
 setting_value TEXT NULL,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

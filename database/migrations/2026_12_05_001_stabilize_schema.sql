-- =====================================================================
-- Migration 2026-12-05-001: bring an OLD imported schema up to the
-- stabilized database/schema.sql.
--
-- You only need this if you imported the previous schema.sql before
-- 2026-12-05. For a new database, run database/schema.sql instead.
--
-- Safety: it stops before changing anything unless the business tables are
-- still empty (orders, transactions, payments, reservations, stock movements,
-- status history). The project had no real data yet, so this is the expected
-- case. If it stops, back up the database and review the rows by hand.
--
-- Status: written to match schema.sql, NOT yet executed against MySQL/MariaDB.
-- Run it on a copy first:  mariadb your_db < database/migrations/2026_12_05_001_stabilize_schema.sql
-- Rollback: restore the backup taken before running it (no automatic down step).
-- =====================================================================

-- 1. Safety check. If any business table has rows, the prepared statement
--    below selects from a table that does not exist, which stops the script
--    with an error naming the reason.
SET @existing_rows = (SELECT
    (SELECT COUNT(*) FROM orders) + (SELECT COUNT(*) FROM transactions)
  + (SELECT COUNT(*) FROM payments) + (SELECT COUNT(*) FROM inventory_reservations)
  + (SELECT COUNT(*) FROM stock_movements) + (SELECT COUNT(*) FROM order_status_history));
SET @guard = IF(@existing_rows = 0, 'SELECT ''ok: business tables are empty'' AS safety_check',
  'SELECT 1 FROM migration_stopped__business_tables_are_not_empty__review_manually');
PREPARE guard_stmt FROM @guard;
EXECUTE guard_stmt;
DEALLOCATE PREPARE guard_stmt;

-- 2. products / inventory / orders
ALTER TABLE products ADD CONSTRAINT chk_products_price CHECK (selling_price >= 0);
-- The old unnamed inventory CHECK (on_hand >= 0, reserved >= 0, reserved <= on_hand)
-- is the same rule as chk_inventory_quantities in schema.sql, so it is kept as is.
ALTER TABLE inventory ADD CONSTRAINT chk_inventory_threshold CHECK (low_stock_threshold >= 0);
ALTER TABLE orders ADD KEY idx_orders_status_created (status, created_at);

-- 3. transactions: foreign keys become RESTRICT (no ON DELETE clause), add rules
ALTER TABLE transactions DROP FOREIGN KEY fk_transactions_order;
ALTER TABLE transactions DROP FOREIGN KEY fk_transactions_cashier;
ALTER TABLE transactions
  ADD CONSTRAINT fk_transactions_order FOREIGN KEY(order_id) REFERENCES orders(id),
  ADD CONSTRAINT fk_transactions_cashier FOREIGN KEY(cashier_user_id) REFERENCES users(id);
ALTER TABLE transactions
  ADD CONSTRAINT chk_transactions_amounts CHECK (subtotal >= 0 AND total >= 0),
  ADD CONSTRAINT chk_transactions_channel CHECK (
    (channel = 'online' AND order_id IS NOT NULL)
    OR (channel = 'pos' AND order_id IS NULL AND cashier_user_id IS NOT NULL)),
  ADD KEY idx_transactions_channel_created (channel, created_at);

-- 4. transaction_items and inventory_reservations
ALTER TABLE transaction_items ADD CONSTRAINT chk_items_values CHECK (
  quantity > 0 AND unit_price >= 0 AND line_total = unit_price * quantity);
ALTER TABLE inventory_reservations
  ADD CONSTRAINT uq_reservations_order_product UNIQUE (order_id, product_id),
  ADD CONSTRAINT chk_reservations_quantity CHECK (quantity > 0),
  ADD KEY idx_reservations_product_status (product_id, status);

-- 5. payments: cash and GCash only, no refunds, review rules
ALTER TABLE payments DROP FOREIGN KEY fk_payments_verifier;
ALTER TABLE payments
  MODIFY method ENUM('cash','gcash') NOT NULL,
  MODIFY status ENUM('pending','verified','rejected') NOT NULL DEFAULT 'pending',
  ADD COLUMN verified_transaction_id BIGINT UNSIGNED
    GENERATED ALWAYS AS (IF(status = 'verified', transaction_id, NULL)) STORED;
ALTER TABLE payments
  ADD CONSTRAINT fk_payments_verifier FOREIGN KEY(verified_by) REFERENCES users(id),
  ADD CONSTRAINT uq_payments_reference UNIQUE (method, reference_number),
  ADD CONSTRAINT uq_payments_one_verified UNIQUE (verified_transaction_id),
  ADD CONSTRAINT chk_payments_amount CHECK (amount > 0),
  ADD CONSTRAINT chk_payments_reference CHECK (
    (method = 'cash' AND reference_number IS NULL)
    OR (method = 'gcash' AND (status <> 'verified' OR reference_number IS NOT NULL))),
  ADD CONSTRAINT chk_payments_review CHECK (
    (status = 'pending' AND verified_by IS NULL AND verified_at IS NULL)
    OR (status IN ('verified','rejected') AND verified_by IS NOT NULL AND verified_at IS NOT NULL)),
  ADD KEY idx_payments_status_created (status, created_at);

-- 6. stock_movements: separate physical and reserved changes, add references
ALTER TABLE stock_movements DROP FOREIGN KEY fk_movements_user;
ALTER TABLE stock_movements
  ADD COLUMN order_id BIGINT UNSIGNED NULL AFTER user_id,
  ADD COLUMN transaction_id BIGINT UNSIGNED NULL AFTER order_id,
  MODIFY quantity_change INT NOT NULL DEFAULT 0,
  ADD COLUMN reserved_change INT NOT NULL DEFAULT 0 AFTER quantity_change;
ALTER TABLE stock_movements
  ADD CONSTRAINT fk_movements_user FOREIGN KEY(user_id) REFERENCES users(id),
  ADD CONSTRAINT fk_movements_order FOREIGN KEY(order_id) REFERENCES orders(id),
  ADD CONSTRAINT fk_movements_transaction FOREIGN KEY(transaction_id) REFERENCES transactions(id),
  ADD CONSTRAINT chk_movements_shape CHECK (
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
      AND transaction_id IS NOT NULL AND user_id IS NOT NULL)),
  ADD KEY idx_movements_product_created (product_id, created_at);

-- 7. order_status_history: valid status values only, history is never auto-deleted
ALTER TABLE order_status_history DROP FOREIGN KEY fk_status_order;
ALTER TABLE order_status_history DROP FOREIGN KEY fk_status_user;
ALTER TABLE order_status_history
  MODIFY old_status ENUM('pending','confirmed','ready','completed','cancelled') NULL,
  MODIFY new_status ENUM('pending','confirmed','ready','completed','cancelled') NOT NULL;
ALTER TABLE order_status_history
  ADD CONSTRAINT fk_status_order FOREIGN KEY(order_id) REFERENCES orders(id),
  ADD CONSTRAINT fk_status_user FOREIGN KEY(changed_by) REFERENCES users(id),
  ADD CONSTRAINT chk_status_change CHECK (old_status IS NULL OR old_status <> new_status);

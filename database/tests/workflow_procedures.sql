-- =====================================================================
-- Reference workflow procedures (TEST SUPPORT ONLY)
--
-- These show, in SQL, exactly what the future PHP service layer must do for
-- each business operation. The tests call them so the database rules can be
-- exercised end to end. They are loaded only into disposable *_test
-- databases by database/tests/run_tests.sh; they are NOT part of schema.sql.
--
-- Shared rules every workflow follows:
--   1. Validate input, then START TRANSACTION.
--   2. Lock the rows a decision depends on with SELECT ... FOR UPDATE, and read
--      the values used for that decision IN THE SAME locking read. (Under
--      REPEATABLE READ, a plain SELECT after the lock may return an older
--      snapshot and allow overselling.)
--   3. Write every related row (business rows + stock_movements +
--      order_status_history) inside the same transaction.
--   4. On any error: ROLLBACK and re-raise, so nothing is half-written.
--
-- Cart input: the caller fills a temporary table first:
--   CREATE TEMPORARY TABLE wf_cart (product_id BIGINT UNSIGNED PRIMARY KEY,
--                                   quantity INT NOT NULL);
-- The primary key keeps one line per product and makes InnoDB lock the
-- inventory rows in ascending product order, which avoids deadlocks.
--
-- Errors raised on purpose use SQLSTATE 45000 (MySQL/MariaDB errno 1644) and a
-- message that starts with an UPPER_CASE code, e.g. 'INSUFFICIENT_STOCK: ...'.
-- =====================================================================

DROP PROCEDURE IF EXISTS wf_require_staff;
DROP PROCEDURE IF EXISTS wf_lock_cart_stock;
DROP PROCEDURE IF EXISTS wf_adjust_stock;
DROP PROCEDURE IF EXISTS wf_place_order;
DROP PROCEDURE IF EXISTS wf_set_order_status;
DROP PROCEDURE IF EXISTS wf_cancel_order;
DROP PROCEDURE IF EXISTS wf_review_payment;
DROP PROCEDURE IF EXISTS wf_complete_pickup;
DROP PROCEDURE IF EXISTS wf_pos_sale;

DELIMITER //

-- Only active cashiers and admins may run staff operations.
CREATE PROCEDURE wf_require_staff(IN p_user_id BIGINT UNSIGNED)
BEGIN
  DECLARE v_ok INT DEFAULT 0;
  SELECT COUNT(*) INTO v_ok
  FROM users
  WHERE id = p_user_id AND is_active = 1 AND role IN ('admin', 'cashier');
  IF v_ok = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'NOT_AUTHORIZED: an active cashier or admin is required';
  END IF;
END //

-- Call INSIDE a transaction. Validates wf_cart, locks its inventory rows, and
-- checks available stock (on hand minus reserved) using the locked values.
CREATE PROCEDURE wf_lock_cart_stock()
BEGIN
  DECLARE v_lines INT DEFAULT 0;
  DECLARE v_bad INT DEFAULT 0;
  DECLARE v_active INT DEFAULT 0;
  DECLARE v_locked INT DEFAULT 0;
  DECLARE v_short INT DEFAULT 0;

  SELECT COUNT(*), COALESCE(SUM(quantity <= 0), 0) INTO v_lines, v_bad FROM wf_cart;
  IF v_lines = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'EMPTY_CART: add at least one product';
  END IF;
  IF v_bad > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'INVALID_QUANTITY: quantities must be whole numbers above 0';
  END IF;

  SELECT COUNT(*) INTO v_active
  FROM wf_cart c JOIN products p ON p.id = c.product_id AND p.is_active = 1;

  -- Lock + read in one statement, so the stock figures are the latest committed ones.
  SELECT COUNT(*), COALESCE(SUM(i.quantity_on_hand - i.quantity_reserved < c.quantity), 0)
    INTO v_locked, v_short
  FROM inventory i JOIN wf_cart c ON c.product_id = i.product_id
  FOR UPDATE;

  IF v_active <> v_lines OR v_locked <> v_lines THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'UNKNOWN_PRODUCT: a product is missing, inactive, or has no inventory row';
  END IF;
  IF v_short > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'INSUFFICIENT_STOCK: not enough available stock';
  END IF;
END //

-- Stock received (stock_in, positive) or a counted correction (adjustment, needs a reason).
-- The inventory CHECK stops stock going below 0 or below what is reserved.
CREATE PROCEDURE wf_adjust_stock(
  IN p_product_id BIGINT UNSIGNED,
  IN p_change INT,
  IN p_type VARCHAR(20),
  IN p_user_id BIGINT UNSIGNED,
  IN p_notes VARCHAR(255)
)
BEGIN
  DECLARE v_found INT DEFAULT 0;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  CALL wf_require_staff(p_user_id);
  IF p_type IS NULL OR p_type NOT IN ('stock_in', 'adjustment') OR p_change IS NULL OR p_change = 0
     OR (p_type = 'stock_in' AND p_change < 0) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'INVALID_ADJUSTMENT: stock_in must be positive; adjustments cannot be 0';
  END IF;

  START TRANSACTION;
  SELECT COUNT(*) INTO v_found FROM inventory WHERE product_id = p_product_id FOR UPDATE;
  IF v_found = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'UNKNOWN_PRODUCT: no inventory row for this product';
  END IF;
  UPDATE inventory SET quantity_on_hand = quantity_on_hand + p_change WHERE product_id = p_product_id;
  INSERT INTO stock_movements
    (product_id, user_id, order_id, transaction_id, movement_type, quantity_change, reserved_change, notes)
  VALUES (p_product_id, p_user_id, NULL, NULL, p_type, p_change, 0, p_notes);
  COMMIT;
END //

-- Online pickup order: order + status history + online transaction + item
-- snapshots + reservations + reservation movements + one pending payment.
-- Cash on pickup stays unpaid (pending) until staff record the collection.
-- GCash stays pending until staff verify it; the reference may be added later.
CREATE PROCEDURE wf_place_order(
  IN p_order_reference VARCHAR(40),
  IN p_transaction_reference VARCHAR(40),
  IN p_customer_id BIGINT UNSIGNED,
  IN p_guest_name VARCHAR(150),
  IN p_guest_phone VARCHAR(30),
  IN p_payment_method VARCHAR(10),
  IN p_gcash_reference VARCHAR(120),
  OUT p_order_id BIGINT UNSIGNED,
  OUT p_transaction_id BIGINT UNSIGNED
)
BEGIN
  DECLARE v_total DECIMAL(12,2) DEFAULT 0;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  SET p_order_id = NULL;
  SET p_transaction_id = NULL;
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('cash', 'gcash') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'INVALID_PAYMENT_METHOD: only cash and gcash are accepted';
  END IF;
  IF p_customer_id IS NULL
     AND (NULLIF(TRIM(p_guest_name), '') IS NULL OR NULLIF(TRIM(p_guest_phone), '') IS NULL) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'CONTACT_REQUIRED: guest orders need a name and phone number';
  END IF;

  START TRANSACTION;
  CALL wf_lock_cart_stock();

  -- Prices always come from the database, never from the browser.
  SELECT SUM(p.selling_price * c.quantity) INTO v_total
  FROM wf_cart c JOIN products p ON p.id = c.product_id;

  INSERT INTO orders (order_reference, customer_id, guest_name, guest_phone)
  VALUES (p_order_reference, p_customer_id, p_guest_name, p_guest_phone);
  SET p_order_id = LAST_INSERT_ID();

  INSERT INTO order_status_history (order_id, changed_by, old_status, new_status)
  VALUES (p_order_id, NULL, NULL, 'pending');

  INSERT INTO transactions (order_id, channel, transaction_reference, subtotal, total, cashier_user_id)
  VALUES (p_order_id, 'online', p_transaction_reference, v_total, v_total, NULL);
  SET p_transaction_id = LAST_INSERT_ID();

  INSERT INTO transaction_items
    (transaction_id, product_id, sku_snapshot, name_snapshot, unit_price, quantity, line_total)
  SELECT p_transaction_id, p.id, p.sku, p.name, p.selling_price, c.quantity, p.selling_price * c.quantity
  FROM wf_cart c JOIN products p ON p.id = c.product_id;

  INSERT INTO inventory_reservations (order_id, product_id, quantity)
  SELECT p_order_id, product_id, quantity FROM wf_cart;

  UPDATE inventory i JOIN wf_cart c ON c.product_id = i.product_id
  SET i.quantity_reserved = i.quantity_reserved + c.quantity;

  INSERT INTO stock_movements
    (product_id, user_id, order_id, transaction_id, movement_type, quantity_change, reserved_change, notes)
  SELECT product_id, NULL, p_order_id, p_transaction_id, 'reservation', 0, quantity, 'Online order placed'
  FROM wf_cart;

  INSERT INTO payments (transaction_id, method, amount, reference_number)
  VALUES (p_transaction_id, p_payment_method, v_total,
          IF(p_payment_method = 'gcash', NULLIF(TRIM(p_gcash_reference), ''), NULL));

  COMMIT;
END //

-- Staff moves an order forward: pending -> confirmed -> ready (or pending -> ready).
-- Completion and cancellation have their own procedures.
CREATE PROCEDURE wf_set_order_status(
  IN p_order_id BIGINT UNSIGNED,
  IN p_new_status VARCHAR(20),
  IN p_user_id BIGINT UNSIGNED
)
BEGIN
  DECLARE v_count INT DEFAULT 0;
  DECLARE v_status VARCHAR(20);
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  CALL wf_require_staff(p_user_id);
  START TRANSACTION;
  SELECT COUNT(*), MAX(status) INTO v_count, v_status FROM orders WHERE id = p_order_id FOR UPDATE;
  IF v_count = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ORDER_NOT_FOUND';
  END IF;
  IF NOT ((v_status = 'pending' AND p_new_status IN ('confirmed', 'ready'))
          OR (v_status = 'confirmed' AND p_new_status = 'ready')) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'INVALID_STATUS_CHANGE';
  END IF;
  UPDATE orders SET status = p_new_status WHERE id = p_order_id;
  INSERT INTO order_status_history (order_id, changed_by, old_status, new_status)
  VALUES (p_order_id, p_user_id, v_status, p_new_status);
  COMMIT;
END //

-- Cancel an active order and release each active reservation exactly once.
-- p_user_id may be NULL when the customer cancels. A paid order cannot be
-- cancelled here, because refunds are not part of the approved scope.
CREATE PROCEDURE wf_cancel_order(IN p_order_id BIGINT UNSIGNED, IN p_user_id BIGINT UNSIGNED)
BEGIN
  DECLARE v_count INT DEFAULT 0;
  DECLARE v_status VARCHAR(20);
  DECLARE v_paid INT DEFAULT 0;
  DECLARE v_locked INT DEFAULT 0;
  DECLARE v_transaction_id BIGINT UNSIGNED;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  START TRANSACTION;
  SELECT COUNT(*), MAX(status) INTO v_count, v_status FROM orders WHERE id = p_order_id FOR UPDATE;
  IF v_count = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ORDER_NOT_FOUND';
  END IF;
  IF v_status NOT IN ('pending', 'confirmed', 'ready') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ORDER_NOT_CANCELLABLE: only active orders can be cancelled';
  END IF;

  SELECT MAX(id) INTO v_transaction_id FROM transactions WHERE order_id = p_order_id;
  SELECT COUNT(*) INTO v_paid
  FROM payments WHERE transaction_id = v_transaction_id AND status = 'verified'
  FOR UPDATE;
  IF v_paid > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ORDER_ALREADY_PAID: refunds are not supported; resolve with the store owner';
  END IF;

  -- Lock this order's active reservations and their inventory rows.
  SELECT COUNT(*) INTO v_locked
  FROM inventory_reservations r JOIN inventory i ON i.product_id = r.product_id
  WHERE r.order_id = p_order_id AND r.status = 'reserved'
  FOR UPDATE;

  INSERT INTO stock_movements
    (product_id, user_id, order_id, transaction_id, movement_type, quantity_change, reserved_change, notes)
  SELECT r.product_id, p_user_id, p_order_id, v_transaction_id, 'release', 0, -r.quantity, 'Order cancelled'
  FROM inventory_reservations r
  WHERE r.order_id = p_order_id AND r.status = 'reserved';

  UPDATE inventory i JOIN inventory_reservations r ON r.product_id = i.product_id
  SET i.quantity_reserved = i.quantity_reserved - r.quantity
  WHERE r.order_id = p_order_id AND r.status = 'reserved';

  -- The status guard makes a repeated release change nothing.
  UPDATE inventory_reservations SET status = 'released'
  WHERE order_id = p_order_id AND status = 'reserved';

  UPDATE orders SET status = 'cancelled' WHERE id = p_order_id;
  INSERT INTO order_status_history (order_id, changed_by, old_status, new_status)
  VALUES (p_order_id, p_user_id, v_status, 'cancelled');
  COMMIT;
END //

-- Staff decision on one pending payment attempt.
--   'verified' for cash = the staff member collected the cash.
--   'verified' for GCash = the staff member checked the store's GCash records.
-- The amount must equal the transaction total (no partial payments).
CREATE PROCEDURE wf_review_payment(
  IN p_payment_id BIGINT UNSIGNED,
  IN p_user_id BIGINT UNSIGNED,
  IN p_decision VARCHAR(10)
)
BEGIN
  DECLARE v_count INT DEFAULT 0;
  DECLARE v_status VARCHAR(10);
  DECLARE v_method VARCHAR(10);
  DECLARE v_amount DECIMAL(12,2);
  DECLARE v_reference VARCHAR(120);
  DECLARE v_transaction_id BIGINT UNSIGNED;
  DECLARE v_total DECIMAL(12,2);
  DECLARE v_order_status VARCHAR(20);
  DECLARE v_paid INT DEFAULT 0;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  IF p_decision IS NULL OR p_decision NOT IN ('verified', 'rejected') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'INVALID_DECISION: use verified or rejected';
  END IF;
  CALL wf_require_staff(p_user_id);

  START TRANSACTION;
  SELECT COUNT(*), MAX(status), MAX(method), MAX(amount), MAX(reference_number), MAX(transaction_id)
    INTO v_count, v_status, v_method, v_amount, v_reference, v_transaction_id
  FROM payments WHERE id = p_payment_id
  FOR UPDATE;
  IF v_count = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'PAYMENT_NOT_FOUND';
  END IF;
  IF v_status <> 'pending' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'PAYMENT_ALREADY_REVIEWED';
  END IF;

  SELECT t.total, o.status INTO v_total, v_order_status
  FROM transactions t LEFT JOIN orders o ON o.id = t.order_id
  WHERE t.id = v_transaction_id
  FOR UPDATE;

  IF p_decision = 'verified' THEN
    IF v_order_status = 'cancelled' THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ORDER_CANCELLED: a cancelled order cannot be paid';
    END IF;
    IF v_amount <> v_total THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'AMOUNT_MISMATCH: payment must equal the transaction total';
    END IF;
    IF v_method = 'gcash' AND v_reference IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'REFERENCE_REQUIRED: a GCash payment needs its reference number';
    END IF;
    SELECT COUNT(*) INTO v_paid
    FROM payments WHERE transaction_id = v_transaction_id AND status = 'verified'
    FOR UPDATE;
    IF v_paid > 0 THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ALREADY_PAID: this transaction already has a verified payment';
    END IF;
  END IF;

  UPDATE payments
  SET status = p_decision, verified_by = p_user_id, verified_at = NOW()
  WHERE id = p_payment_id;
  COMMIT;
END //

-- Customer collects the order: requires a verified payment, deducts on-hand
-- and reserved stock together, consumes reservations, records history.
CREATE PROCEDURE wf_complete_pickup(IN p_order_id BIGINT UNSIGNED, IN p_user_id BIGINT UNSIGNED)
BEGIN
  DECLARE v_count INT DEFAULT 0;
  DECLARE v_status VARCHAR(20);
  DECLARE v_transaction_id BIGINT UNSIGNED;
  DECLARE v_paid INT DEFAULT 0;
  DECLARE v_locked INT DEFAULT 0;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  CALL wf_require_staff(p_user_id);
  START TRANSACTION;
  SELECT COUNT(*), MAX(status) INTO v_count, v_status FROM orders WHERE id = p_order_id FOR UPDATE;
  IF v_count = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ORDER_NOT_FOUND';
  END IF;
  IF v_status NOT IN ('pending', 'confirmed', 'ready') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ORDER_NOT_COMPLETABLE: order is already completed or cancelled';
  END IF;

  SELECT MAX(id) INTO v_transaction_id FROM transactions WHERE order_id = p_order_id;
  SELECT COUNT(*) INTO v_paid
  FROM payments WHERE transaction_id = v_transaction_id AND status = 'verified'
  FOR UPDATE;
  IF v_paid = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'PAYMENT_NOT_VERIFIED: record the cash collection or verify GCash first';
  END IF;

  SELECT COUNT(*) INTO v_locked
  FROM inventory_reservations r JOIN inventory i ON i.product_id = r.product_id
  WHERE r.order_id = p_order_id AND r.status = 'reserved'
  FOR UPDATE;
  IF v_locked = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'NO_ACTIVE_RESERVATION: nothing is reserved for this order';
  END IF;

  INSERT INTO stock_movements
    (product_id, user_id, order_id, transaction_id, movement_type, quantity_change, reserved_change, notes)
  SELECT r.product_id, p_user_id, p_order_id, v_transaction_id, 'pickup_sale', -r.quantity, -r.quantity, 'Order picked up'
  FROM inventory_reservations r
  WHERE r.order_id = p_order_id AND r.status = 'reserved';

  UPDATE inventory i JOIN inventory_reservations r ON r.product_id = i.product_id
  SET i.quantity_on_hand = i.quantity_on_hand - r.quantity,
      i.quantity_reserved = i.quantity_reserved - r.quantity
  WHERE r.order_id = p_order_id AND r.status = 'reserved';

  UPDATE inventory_reservations SET status = 'consumed'
  WHERE order_id = p_order_id AND status = 'reserved';

  UPDATE orders SET status = 'completed' WHERE id = p_order_id;
  INSERT INTO order_status_history (order_id, changed_by, old_status, new_status)
  VALUES (p_order_id, p_user_id, v_status, 'completed');
  COMMIT;
END //

-- Counter sale: no order, deducts on-hand stock immediately, cannot use
-- reserved units. Cash is recorded as paid (collected by the cashier);
-- GCash stays pending until staff verify it.
CREATE PROCEDURE wf_pos_sale(
  IN p_transaction_reference VARCHAR(40),
  IN p_cashier_id BIGINT UNSIGNED,
  IN p_payment_method VARCHAR(10),
  IN p_gcash_reference VARCHAR(120),
  OUT p_transaction_id BIGINT UNSIGNED
)
BEGIN
  DECLARE v_total DECIMAL(12,2) DEFAULT 0;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  SET p_transaction_id = NULL;
  CALL wf_require_staff(p_cashier_id);
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('cash', 'gcash') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'INVALID_PAYMENT_METHOD: only cash and gcash are accepted';
  END IF;

  START TRANSACTION;
  CALL wf_lock_cart_stock();

  SELECT SUM(p.selling_price * c.quantity) INTO v_total
  FROM wf_cart c JOIN products p ON p.id = c.product_id;

  INSERT INTO transactions (order_id, channel, transaction_reference, subtotal, total, cashier_user_id)
  VALUES (NULL, 'pos', p_transaction_reference, v_total, v_total, p_cashier_id);
  SET p_transaction_id = LAST_INSERT_ID();

  INSERT INTO transaction_items
    (transaction_id, product_id, sku_snapshot, name_snapshot, unit_price, quantity, line_total)
  SELECT p_transaction_id, p.id, p.sku, p.name, p.selling_price, c.quantity, p.selling_price * c.quantity
  FROM wf_cart c JOIN products p ON p.id = c.product_id;

  UPDATE inventory i JOIN wf_cart c ON c.product_id = i.product_id
  SET i.quantity_on_hand = i.quantity_on_hand - c.quantity;

  INSERT INTO stock_movements
    (product_id, user_id, order_id, transaction_id, movement_type, quantity_change, reserved_change, notes)
  SELECT product_id, p_cashier_id, NULL, p_transaction_id, 'pos_sale', -quantity, 0, 'POS sale'
  FROM wf_cart;

  IF p_payment_method = 'cash' THEN
    INSERT INTO payments (transaction_id, method, amount, reference_number, status, verified_by, verified_at)
    VALUES (p_transaction_id, 'cash', v_total, NULL, 'verified', p_cashier_id, NOW());
  ELSE
    INSERT INTO payments (transaction_id, method, amount, reference_number)
    VALUES (p_transaction_id, 'gcash', v_total, NULLIF(TRIM(p_gcash_reference), ''));
  END IF;
  COMMIT;
END //

DELIMITER ;

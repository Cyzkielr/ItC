-- =====================================================================
-- Janet Store — database workflow tests
--
-- DISPOSABLE DATABASES ONLY. The script refuses to run unless the selected
-- database name ends in "_test". Use the runner, which builds a fresh one:
--   sh database/tests/run_tests.sh
-- Manual order (all on the same *_test database):
--   schema.sql -> seed.sql -> tests/workflow_procedures.sql -> tests/test_workflows.sql
--
-- How it works
--   * Every fixture (category, products, users, orders) is created here with
--     a unique run id in its name, and IDs are captured with LAST_INSERT_ID().
--     Nothing depends on hard-coded IDs, and nothing is deleted globally.
--   * t_check records PASS/FAIL. t_expect_error runs a statement that MUST
--     fail and checks the error number (and message code, when given).
--   * The full PASS/FAIL list is printed at the end; if any check failed the
--     script ends with an error, so the runner exits with a failure code.
--
-- Error numbers used: 1644 = deliberate SIGNAL from a workflow procedure,
-- 3819 (MySQL) / 4025 (MariaDB) = CHECK constraint, 1062 = duplicate key,
-- 1265 = value not allowed by an ENUM (strict mode), 1451 = row still referenced.
-- =====================================================================

-- ---------- Safety guards ----------
SET @guard = IF(DATABASE() REGEXP '_test$',
  'SELECT ''ok: disposable test database'' AS safety_check',
  'SELECT 1 FROM refusing_to_run__database_name_must_end_in__test');
PREPARE guard_stmt FROM @guard;
EXECUTE guard_stmt;
DEALLOCATE PREPARE guard_stmt;

SET @wf_count = (SELECT COUNT(*) FROM information_schema.routines
                 WHERE routine_schema = DATABASE() AND routine_name LIKE 'wf\_%');
SET @guard = IF(@wf_count >= 9,
  'SELECT ''ok: workflow procedures loaded'' AS safety_check',
  'SELECT 1 FROM missing_workflow_procedures__load_tests_workflow_procedures_sql_first');
PREPARE guard_stmt FROM @guard;
EXECUTE guard_stmt;
DEALLOCATE PREPARE guard_stmt;

SELECT VERSION() AS server_version, @@sql_mode AS sql_mode,
       @@default_storage_engine AS storage_engine;

-- ---------- Test helpers ----------
DROP TEMPORARY TABLE IF EXISTS t_results;
CREATE TEMPORARY TABLE t_results (
  id INT AUTO_INCREMENT PRIMARY KEY,
  section VARCHAR(40) NOT NULL,
  test VARCHAR(160) NOT NULL,
  passed TINYINT(1) NOT NULL,
  detail VARCHAR(255) NULL
);
DROP TEMPORARY TABLE IF EXISTS wf_cart;
CREATE TEMPORARY TABLE wf_cart (
  product_id BIGINT UNSIGNED PRIMARY KEY,
  quantity INT NOT NULL
);

DROP PROCEDURE IF EXISTS t_check;
DROP PROCEDURE IF EXISTS t_expect_error;
DROP PROCEDURE IF EXISTS t_finish;

DELIMITER //

CREATE PROCEDURE t_check(IN p_test VARCHAR(160), IN p_ok BOOLEAN, IN p_detail VARCHAR(255))
BEGIN
  INSERT INTO t_results (section, test, passed, detail)
  VALUES (COALESCE(@t_section, '-'), p_test, COALESCE(p_ok, 0),
          IF(COALESCE(p_ok, 0), NULL, LEFT(p_detail, 255)));
END //

-- p_errnos: accepted error numbers, comma separated. p_code: text the error
-- message must contain (NULL = any message).
CREATE PROCEDURE t_expect_error(IN p_test VARCHAR(160), IN p_sql TEXT,
                                IN p_errnos VARCHAR(100), IN p_code VARCHAR(100))
BEGIN
  DECLARE v_errno INT DEFAULT 0;
  DECLARE v_message VARCHAR(512) DEFAULT '';
  DECLARE CONTINUE HANDLER FOR SQLEXCEPTION
    GET DIAGNOSTICS CONDITION 1 v_errno = MYSQL_ERRNO, v_message = MESSAGE_TEXT;

  SET @t_sql = p_sql;
  PREPARE t_stmt FROM @t_sql;
  IF v_errno = 0 THEN
    EXECUTE t_stmt;
    DEALLOCATE PREPARE t_stmt;
  END IF;

  CALL t_check(p_test,
    v_errno <> 0 AND FIND_IN_SET(v_errno, p_errnos) > 0
      AND (p_code IS NULL OR LOCATE(p_code, v_message) > 0),
    IF(v_errno = 0, 'statement succeeded, but an error was expected',
       CONCAT('got error ', v_errno, ': ', LEFT(v_message, 200))));
END //

CREATE PROCEDURE t_finish()
BEGIN
  DECLARE v_total INT DEFAULT 0;
  DECLARE v_failed INT DEFAULT 0;
  DECLARE v_message VARCHAR(128);
  SELECT COUNT(*), COALESCE(SUM(passed = 0), 0) INTO v_total, v_failed FROM t_results;
  IF v_total = 0 OR v_failed > 0 THEN
    SET v_message = CONCAT('WORKFLOW TESTS FAILED: ', v_failed, ' of ', v_total, ' checks failed');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_message;
  END IF;
END //

DELIMITER ;

SET @check_errnos = '3819,4025';
SET @run = CONCAT('T', UUID_SHORT());

-- =====================================================================
-- S. Seed data consistency (seed.sql must have been loaded, twice by the runner)
-- =====================================================================
SET @t_section = 'S seed';

SELECT COUNT(*) INTO @n FROM categories
WHERE slug IN ('canned','noodles','snacks','beverages','coffee','household','condiments');
CALL t_check('7 seeded categories exist once each', @n = 7, CONCAT('found ', @n));

SELECT COUNT(*), COALESCE(SUM(p.selling_price), 0), COALESCE(SUM(i.quantity_reserved), -1),
       COALESCE(SUM(i.quantity_on_hand), 0)
  INTO @n, @price_sum, @reserved_sum, @on_hand_sum
FROM products p JOIN inventory i ON i.product_id = p.id
WHERE p.sku REGEXP '^JS-0(0[1-9]|[12][0-9]|3[0-4])$';
CALL t_check('34 seeded products (JS-001..JS-034), each with one inventory row', @n = 34, CONCAT('found ', @n));
CALL t_check('seeded demo prices match the frontend catalog (sum 500.00)', @price_sum = 500.00, CONCAT('sum ', @price_sum));
CALL t_check('seeded inventory has nothing reserved', @reserved_sum = 0, CONCAT('reserved ', @reserved_sum));
CALL t_check('seeded on-hand stock is 0 (real stock is entered by staff)', @on_hand_sum = 0, CONCAT('on hand ', @on_hand_sum));
SELECT JSON_LENGTH(setting_value) INTO @n FROM store_settings WHERE setting_key = 'demo_price_skus';
CALL t_check('all 34 seeded prices are listed as demo prices', @n = 34, CONCAT('found ', @n));

SELECT COUNT(*) INTO @n FROM products p LEFT JOIN inventory i ON i.product_id = p.id WHERE i.product_id IS NULL;
CALL t_check('every product has an inventory row', @n = 0, CONCAT(@n, ' without inventory'));

SELECT COUNT(*) INTO @n FROM users
WHERE (email = 'admin@janetstore.test' AND role = 'admin')
   OR (email = 'cashier@janetstore.test' AND role = 'cashier');
CALL t_check('seeded admin and cashier exist with the right roles', @n = 2, CONCAT('found ', @n));

SELECT COUNT(*) INTO @n FROM users
WHERE email IN ('admin@janetstore.test', 'cashier@janetstore.test')
  AND password_hash LIKE '$2y$10$%' AND CHAR_LENGTH(password_hash) = 60;
CALL t_check('seeded staff passwords are bcrypt hashes', @n = 2, CONCAT('found ', @n));

SELECT COUNT(*) INTO @n FROM store_settings
WHERE setting_key IN ('currency','fulfillment','payment_methods','default_low_stock_threshold','demo_price_skus');
CALL t_check('5 store settings seeded', @n = 5, CONCAT('found ', @n));
SELECT COUNT(*) INTO @n FROM store_settings
WHERE setting_key IN ('store_name','store_address','store_phone','store_email','store_hours');
CALL t_check('public store details are not duplicated in store_settings', @n = 0, CONCAT('found ', @n));
SELECT COUNT(*) INTO @n FROM categories
WHERE slug IN ('canned','noodles','snacks','beverages','coffee','household','condiments')
  AND sort_order BETWEEN 1 AND 7 AND is_active = 1;
CALL t_check('seeded categories have display order 1-7 and are visible', @n = 7, CONCAT('found ', @n));
SELECT setting_value INTO @v FROM store_settings WHERE setting_key = 'payment_methods';
CALL t_check('payment_methods setting is cash,gcash only', @v = 'cash,gcash', CONCAT('value ', @v));

-- =====================================================================
-- Fixtures for this run (unique names, IDs captured)
-- =====================================================================
INSERT INTO users (full_name, email, password_hash, role)
VALUES ('Test Admin', CONCAT('admin.', @run, '@example.invalid'), '!test-fixture-cannot-login', 'admin');
SET @admin = LAST_INSERT_ID();
INSERT INTO users (full_name, email, password_hash, role)
VALUES ('Test Cashier', CONCAT('cashier.', @run, '@example.invalid'), '!test-fixture-cannot-login', 'cashier');
SET @cashier = LAST_INSERT_ID();
INSERT INTO users (full_name, email, password_hash, role, is_active)
VALUES ('Test Former Cashier', CONCAT('former.', @run, '@example.invalid'), '!test-fixture-cannot-login', 'cashier', 0);
SET @inactive = LAST_INSERT_ID();
INSERT INTO users (full_name, email, password_hash, role)
VALUES ('Test Customer', CONCAT('customer.', @run, '@example.invalid'), '!test-fixture-cannot-login', 'customer');
SET @customer_user = LAST_INSERT_ID();

-- =====================================================================
-- A. Products and inventory
-- =====================================================================
SET @t_section = 'A inventory';

INSERT INTO categories (name, slug) VALUES (CONCAT('Test category ', @run), LOWER(CONCAT('test-', @run)));
SET @cat = LAST_INSERT_ID();
INSERT INTO products (category_id, sku, name, unit, selling_price)
VALUES (@cat, CONCAT(@run, '-P1'), 'Test Product One', '1 pc', 10.00);
SET @p1 = LAST_INSERT_ID();
INSERT INTO products (category_id, sku, name, unit, selling_price)
VALUES (@cat, CONCAT(@run, '-P2'), 'Test Product Two', '1 pc', 25.50);
SET @p2 = LAST_INSERT_ID();
INSERT INTO products (category_id, sku, name, unit, selling_price)
VALUES (@cat, CONCAT(@run, '-P3'), 'Test Product Three', '1 pc', 7.25);
SET @p3 = LAST_INSERT_ID();
INSERT INTO products (category_id, sku, name, unit, selling_price, is_active)
VALUES (@cat, CONCAT(@run, '-P4'), 'Test Inactive Product', '1 pc', 5.00, 0);
SET @p4 = LAST_INSERT_ID();
INSERT INTO inventory (product_id, quantity_on_hand, quantity_reserved, low_stock_threshold) VALUES
  (@p1, 0, 0, 2), (@p2, 0, 0, 5), (@p3, 0, 0, 1), (@p4, 0, 0, 1);

SELECT COUNT(*) INTO @n FROM products p JOIN inventory i ON i.product_id = p.id WHERE p.category_id = @cat;
CALL t_check('A1 products and inventory rows created', @n = 4, CONCAT('found ', @n));

CALL wf_adjust_stock(@p1, 10, 'stock_in', @cashier, 'Initial delivery');
CALL wf_adjust_stock(@p2, 5, 'stock_in', @cashier, 'Initial delivery');
CALL wf_adjust_stock(@p3, 1, 'stock_in', @cashier, 'Initial delivery');
CALL wf_adjust_stock(@p4, 3, 'stock_in', @admin, 'Initial delivery');
SELECT quantity_on_hand INTO @n FROM inventory WHERE product_id = @p1;
CALL t_check('A2 stock_in raises on-hand stock', @n = 10, CONCAT('on hand ', @n));
SELECT COUNT(*) INTO @n FROM stock_movements
WHERE product_id = @p1 AND movement_type = 'stock_in' AND quantity_change = 10
  AND reserved_change = 0 AND user_id = @cashier;
CALL t_check('A2 stock_in recorded with actor', @n = 1, CONCAT('found ', @n));

CALL wf_adjust_stock(@p2, -1, 'adjustment', @admin, 'Damaged item');
SELECT quantity_on_hand INTO @n FROM inventory WHERE product_id = @p2;
CALL t_check('A3 adjustment with a reason lowers stock', @n = 4, CONCAT('on hand ', @n));

SELECT COUNT(*) INTO @moves_before FROM stock_movements WHERE product_id = @p1;
CALL t_expect_error('A4 adjustment below zero is rejected',
  CONCAT('CALL wf_adjust_stock(', @p1, ', -11, ''adjustment'', ', @admin, ', ''Recount'')'),
  @check_errnos, NULL);
CALL t_expect_error('A5 adjustment without a reason is rejected',
  CONCAT('CALL wf_adjust_stock(', @p1, ', -1, ''adjustment'', ', @admin, ', NULL)'),
  @check_errnos, NULL);
SELECT quantity_on_hand INTO @n FROM inventory WHERE product_id = @p1;
SELECT COUNT(*) INTO @m FROM stock_movements WHERE product_id = @p1;
CALL t_check('A4-A5 failed adjustments rolled back completely', @n = 10 AND @m = @moves_before,
  CONCAT('on hand ', @n, ', movements ', @m, ' (was ', @moves_before, ')'));

CALL t_expect_error('A6 stock_in must be positive',
  CONCAT('CALL wf_adjust_stock(', @p1, ', -5, ''stock_in'', ', @admin, ', NULL)'),
  '1644', 'INVALID_ADJUSTMENT');
CALL t_expect_error('A7 customers cannot adjust stock',
  CONCAT('CALL wf_adjust_stock(', @p1, ', 1, ''stock_in'', ', @customer_user, ', NULL)'),
  '1644', 'NOT_AUTHORIZED');
CALL t_expect_error('A8 inactive staff cannot adjust stock',
  CONCAT('CALL wf_adjust_stock(', @p1, ', 1, ''stock_in'', ', @inactive, ', NULL)'),
  '1644', 'NOT_AUTHORIZED');
CALL t_expect_error('A9 on-hand stock cannot be set negative directly',
  CONCAT('UPDATE inventory SET quantity_on_hand = -1 WHERE product_id = ', @p1),
  @check_errnos, NULL);
CALL t_expect_error('A10 reserved cannot exceed on-hand directly',
  CONCAT('UPDATE inventory SET quantity_reserved = quantity_on_hand + 1 WHERE product_id = ', @p1),
  @check_errnos, NULL);
CALL t_expect_error('A11 negative selling price is rejected',
  CONCAT('INSERT INTO products (category_id, sku, name, unit, selling_price) VALUES (',
         @cat, ', ', QUOTE(CONCAT(@run, '-BAD')), ', ''Bad'', ''1 pc'', -1)'),
  @check_errnos, NULL);

SELECT quantity_on_hand - quantity_reserved INTO @n FROM inventory WHERE product_id = @p2;
CALL t_check('A12 available stock = on hand - reserved', @n = 4, CONCAT('available ', @n));

-- =====================================================================
-- B. Online orders
-- =====================================================================
SET @t_section = 'B orders';

DELETE FROM wf_cart;
INSERT INTO wf_cart VALUES (@p1, 3), (@p2, 2);
CALL wf_place_order(CONCAT('ORD-', @run, '-B1'), CONCAT('TXN-', @run, '-B1'),
                    NULL, 'Test Guest', '09170000001', 'cash', NULL, @order_b1, @txn_b1);

SELECT COUNT(*) INTO @n FROM orders WHERE id = @order_b1 AND status = 'pending' AND fulfillment_type = 'pickup';
CALL t_check('B1 order created as pending pickup', @n = 1, CONCAT('found ', @n));
SELECT COUNT(*), MAX(total) INTO @n, @v FROM transactions
WHERE id = @txn_b1 AND order_id = @order_b1 AND channel = 'online';
CALL t_check('B1 online transaction linked to the order, total 81.00', @n = 1 AND @v = 81.00,
  CONCAT('found ', @n, ', total ', @v));
SELECT COUNT(*), COALESCE(SUM(line_total), 0) INTO @n, @v FROM transaction_items ti JOIN products p ON p.id = ti.product_id
WHERE ti.transaction_id = @txn_b1 AND ti.name_snapshot = p.name AND ti.sku_snapshot = p.sku
  AND ti.unit_price = p.selling_price AND ti.line_total = ti.unit_price * ti.quantity;
CALL t_check('B1 item snapshots match products and add up to the total', @n = 2 AND @v = 81.00,
  CONCAT(@n, ' items, sum ', @v));
SELECT COUNT(*) INTO @n FROM inventory_reservations
WHERE order_id = @order_b1 AND status = 'reserved'
  AND ((product_id = @p1 AND quantity = 3) OR (product_id = @p2 AND quantity = 2));
CALL t_check('B1 one reservation per product', @n = 2, CONCAT('found ', @n));
SELECT quantity_on_hand, quantity_reserved INTO @on_hand, @reserved FROM inventory WHERE product_id = @p1;
CALL t_check('B1 reservation holds stock without reducing on-hand', @on_hand = 10 AND @reserved = 3,
  CONCAT('on hand ', @on_hand, ', reserved ', @reserved));
SELECT COUNT(*) INTO @n FROM payments
WHERE transaction_id = @txn_b1 AND method = 'cash' AND status = 'pending'
  AND amount = 81.00 AND verified_by IS NULL AND reference_number IS NULL;
CALL t_check('B1 cash on pickup starts unpaid (pending, no collector yet)', @n = 1, CONCAT('found ', @n));

SELECT COUNT(*) INTO @n FROM orders WHERE order_reference LIKE CONCAT('ORD-', @run, '%');
SET @orders_before = @n;
SELECT quantity_reserved INTO @reserved_p1_before FROM inventory WHERE product_id = @p1;

DELETE FROM wf_cart;
INSERT INTO wf_cart VALUES (@p2, 3);
CALL t_expect_error('B2 insufficient stock prevents the order',
  CONCAT('CALL wf_place_order(', QUOTE(CONCAT('ORD-', @run, '-B2')), ', ', QUOTE(CONCAT('TXN-', @run, '-B2')),
         ', NULL, ''Guest'', ''09170000002'', ''cash'', NULL, @o, @t)'),
  '1644', 'INSUFFICIENT_STOCK');

DELETE FROM wf_cart;
INSERT INTO wf_cart VALUES (@p1, 1), (@p2, 10);
CALL t_expect_error('B3 one short product fails the whole multi-product order',
  CONCAT('CALL wf_place_order(', QUOTE(CONCAT('ORD-', @run, '-B3')), ', ', QUOTE(CONCAT('TXN-', @run, '-B3')),
         ', NULL, ''Guest'', ''09170000003'', ''cash'', NULL, @o, @t)'),
  '1644', 'INSUFFICIENT_STOCK');

-- Fails AFTER the order row and history were written (duplicate transaction reference).
DELETE FROM wf_cart;
INSERT INTO wf_cart VALUES (@p1, 1);
CALL t_expect_error('B4 failure midway raises the database error',
  CONCAT('CALL wf_place_order(', QUOTE(CONCAT('ORD-', @run, '-B4')), ', ', QUOTE(CONCAT('TXN-', @run, '-B1')),
         ', NULL, ''Guest'', ''09170000004'', ''cash'', NULL, @o, @t)'),
  '1062', NULL);
SELECT COUNT(*) INTO @n FROM orders WHERE order_reference LIKE CONCAT('ORD-', @run, '%');
SELECT quantity_reserved INTO @reserved FROM inventory WHERE product_id = @p1;
CALL t_check('B2-B4 failed orders left no order rows and no reservations',
  @n = @orders_before AND @reserved = @reserved_p1_before,
  CONCAT('orders ', @n, ' (was ', @orders_before, '), reserved ', @reserved));

DELETE FROM wf_cart;
INSERT INTO wf_cart VALUES (@p4, 1);
CALL t_expect_error('B5 inactive products cannot be ordered',
  CONCAT('CALL wf_place_order(', QUOTE(CONCAT('ORD-', @run, '-B5')), ', ', QUOTE(CONCAT('TXN-', @run, '-B5')),
         ', NULL, ''Guest'', ''09170000005'', ''cash'', NULL, @o, @t)'),
  '1644', 'UNKNOWN_PRODUCT');

DELETE FROM wf_cart;
INSERT INTO wf_cart VALUES (@p1, 0);
CALL t_expect_error('B6 zero quantity is rejected',
  CONCAT('CALL wf_place_order(', QUOTE(CONCAT('ORD-', @run, '-B6')), ', ', QUOTE(CONCAT('TXN-', @run, '-B6')),
         ', NULL, ''Guest'', ''09170000006'', ''cash'', NULL, @o, @t)'),
  '1644', 'INVALID_QUANTITY');

DELETE FROM wf_cart;
CALL t_expect_error('B7 empty cart is rejected',
  CONCAT('CALL wf_place_order(', QUOTE(CONCAT('ORD-', @run, '-B7')), ', ', QUOTE(CONCAT('TXN-', @run, '-B7')),
         ', NULL, ''Guest'', ''09170000007'', ''cash'', NULL, @o, @t)'),
  '1644', 'EMPTY_CART');

INSERT INTO wf_cart VALUES (@p1, 1);
CALL t_expect_error('B8 Maya is not an accepted payment method',
  CONCAT('CALL wf_place_order(', QUOTE(CONCAT('ORD-', @run, '-B8')), ', ', QUOTE(CONCAT('TXN-', @run, '-B8')),
         ', NULL, ''Guest'', ''09170000008'', ''maya'', NULL, @o, @t)'),
  '1644', 'INVALID_PAYMENT_METHOD');
CALL t_expect_error('B9 guest orders need contact details',
  CONCAT('CALL wf_place_order(', QUOTE(CONCAT('ORD-', @run, '-B9')), ', ', QUOTE(CONCAT('TXN-', @run, '-B9')),
         ', NULL, ''Guest'', NULL, ''cash'', NULL, @o, @t)'),
  '1644', 'CONTACT_REQUIRED');

-- GCash order with a reference number (used again in sections D and F)
DELETE FROM wf_cart;
INSERT INTO wf_cart VALUES (@p1, 2);
CALL wf_place_order(CONCAT('ORD-', @run, '-G'), CONCAT('TXN-', @run, '-G'),
                    NULL, 'Test GCash Guest', '09170000010', 'gcash', CONCAT('GC-', @run, '-1'),
                    @order_g, @txn_g);
SELECT id INTO @pay_g FROM payments WHERE transaction_id = @txn_g;
SELECT COUNT(*) INTO @n FROM payments
WHERE id = @pay_g AND method = 'gcash' AND status = 'pending' AND amount = 20.00
  AND reference_number = CONCAT('GC-', @run, '-1');
CALL t_check('B10 GCash order starts pending with its reference', @n = 1, CONCAT('found ', @n));

SELECT quantity_reserved INTO @reserved_p1_before FROM inventory WHERE product_id = @p1;
DELETE FROM wf_cart;
INSERT INTO wf_cart VALUES (@p1, 1);
CALL t_expect_error('B11 a GCash reference cannot be used twice',
  CONCAT('CALL wf_place_order(', QUOTE(CONCAT('ORD-', @run, '-B11')), ', ', QUOTE(CONCAT('TXN-', @run, '-B11')),
         ', NULL, ''Guest'', ''09170000011'', ''gcash'', ', QUOTE(CONCAT('GC-', @run, '-1')), ', @o, @t)'),
  '1062', NULL);
SELECT COUNT(*) INTO @n FROM orders WHERE order_reference = CONCAT('ORD-', @run, '-B11');
SELECT quantity_reserved INTO @reserved FROM inventory WHERE product_id = @p1;
CALL t_check('B11 rejected duplicate rolled back the whole order', @n = 0 AND @reserved = @reserved_p1_before,
  CONCAT('orders ', @n, ', reserved ', @reserved, ' (was ', @reserved_p1_before, ')'));

-- =====================================================================
-- C. Order cancellation
-- =====================================================================
SET @t_section = 'C cancel';

SELECT quantity_reserved INTO @reserved_p1_before FROM inventory WHERE product_id = @p1;
CALL wf_cancel_order(@order_b1, @cashier);

SELECT COUNT(*) INTO @n FROM orders WHERE id = @order_b1 AND status = 'cancelled';
CALL t_check('C1 order is cancelled', @n = 1, CONCAT('found ', @n));
SELECT COUNT(*) INTO @n FROM inventory_reservations WHERE order_id = @order_b1 AND status = 'released';
CALL t_check('C1 both reservations released', @n = 2, CONCAT('found ', @n));
SELECT quantity_reserved INTO @reserved FROM inventory WHERE product_id = @p1;
SELECT quantity_reserved INTO @reserved_p2 FROM inventory WHERE product_id = @p2;
CALL t_check('C1 reserved stock returned (P1 -3, P2 back to 0)',
  @reserved = @reserved_p1_before - 3 AND @reserved_p2 = 0,
  CONCAT('P1 reserved ', @reserved, ', P2 reserved ', @reserved_p2));
SELECT COUNT(*) INTO @n FROM stock_movements
WHERE order_id = @order_b1 AND transaction_id = @txn_b1 AND movement_type = 'release'
  AND quantity_change = 0 AND reserved_change < 0 AND user_id = @cashier;
CALL t_check('C1 release movements reference the order, transaction and actor', @n = 2, CONCAT('found ', @n));
SELECT COUNT(*) INTO @n FROM order_status_history
WHERE order_id = @order_b1 AND old_status = 'pending' AND new_status = 'cancelled' AND changed_by = @cashier;
CALL t_check('C1 status history records pending -> cancelled', @n = 1, CONCAT('found ', @n));

CALL t_expect_error('C2 an order cannot be cancelled twice',
  CONCAT('CALL wf_cancel_order(', @order_b1, ', ', @cashier, ')'), '1644', 'ORDER_NOT_CANCELLABLE');
SELECT quantity_reserved INTO @n FROM inventory WHERE product_id = @p1;
CALL t_check('C2 repeated cancellation released nothing more', @n = @reserved, CONCAT('reserved ', @n));

UPDATE inventory_reservations SET status = 'released' WHERE order_id = @order_b1 AND status = 'reserved';
SET @n = ROW_COUNT();
CALL t_check('C3 the guarded release update matches no rows the second time', @n = 0, CONCAT('rows ', @n));

SELECT id INTO @pay_b1 FROM payments WHERE transaction_id = @txn_b1;
CALL t_expect_error('C4 a cancelled order cannot be marked paid',
  CONCAT('CALL wf_review_payment(', @pay_b1, ', ', @cashier, ', ''verified'')'), '1644', 'ORDER_CANCELLED');

-- =====================================================================
-- D. Pickup completion (cash on pickup)
-- =====================================================================
SET @t_section = 'D pickup';

DELETE FROM wf_cart;
INSERT INTO wf_cart VALUES (@p1, 2);
CALL wf_place_order(CONCAT('ORD-', @run, '-D'), CONCAT('TXN-', @run, '-D'),
                    NULL, 'Test Pickup Guest', '09170000020', 'cash', NULL, @order_d, @txn_d);
SELECT id INTO @pay_d FROM payments WHERE transaction_id = @txn_d;
SELECT quantity_on_hand, quantity_reserved INTO @on_hand_before, @reserved_before FROM inventory WHERE product_id = @p1;

CALL t_expect_error('D1 pickup requires a verified payment first',
  CONCAT('CALL wf_complete_pickup(', @order_d, ', ', @cashier, ')'), '1644', 'PAYMENT_NOT_VERIFIED');

CALL wf_set_order_status(@order_d, 'ready', @cashier);
CALL wf_review_payment(@pay_d, @cashier, 'verified');
SELECT COUNT(*) INTO @n FROM payments
WHERE id = @pay_d AND status = 'verified' AND verified_by = @cashier AND verified_at IS NOT NULL;
CALL t_check('D2 cash collection recorded with the collecting cashier', @n = 1, CONCAT('found ', @n));
SELECT status INTO @v FROM orders WHERE id = @order_d;
CALL t_check('D2 payment status did not change the order status', @v = 'ready', CONCAT('status ', @v));

CALL wf_complete_pickup(@order_d, @cashier);
SELECT status INTO @v FROM orders WHERE id = @order_d;
CALL t_check('D3 order completed', @v = 'completed', CONCAT('status ', @v));
SELECT quantity_on_hand, quantity_reserved INTO @on_hand, @reserved FROM inventory WHERE product_id = @p1;
CALL t_check('D3 pickup deducted on-hand and reserved stock together',
  @on_hand = @on_hand_before - 2 AND @reserved = @reserved_before - 2,
  CONCAT('on hand ', @on_hand, ' (was ', @on_hand_before, '), reserved ', @reserved, ' (was ', @reserved_before, ')'));
SELECT COUNT(*) INTO @n FROM inventory_reservations WHERE order_id = @order_d AND status = 'consumed';
CALL t_check('D3 reservation consumed', @n = 1, CONCAT('found ', @n));
SELECT COUNT(*) INTO @n FROM stock_movements
WHERE order_id = @order_d AND transaction_id = @txn_d AND movement_type = 'pickup_sale'
  AND quantity_change = -2 AND reserved_change = -2 AND user_id = @cashier;
CALL t_check('D3 pickup_sale movement with order, transaction and actor', @n = 1, CONCAT('found ', @n));
SELECT COUNT(*) INTO @n FROM order_status_history WHERE order_id = @order_d;
SELECT COUNT(*) INTO @m FROM order_status_history
WHERE order_id = @order_d AND old_status = 'ready' AND new_status = 'completed' AND changed_by = @cashier;
CALL t_check('D3 history: created, ready, completed', @n = 3 AND @m = 1, CONCAT(@n, ' rows, completion rows ', @m));

CALL t_expect_error('D4 an order cannot be completed twice',
  CONCAT('CALL wf_complete_pickup(', @order_d, ', ', @cashier, ')'), '1644', 'ORDER_NOT_COMPLETABLE');
SELECT quantity_on_hand INTO @n FROM inventory WHERE product_id = @p1;
CALL t_check('D4 repeated completion deducted nothing more', @n = @on_hand, CONCAT('on hand ', @n));
CALL t_expect_error('D5 a completed order cannot be cancelled',
  CONCAT('CALL wf_cancel_order(', @order_d, ', ', @cashier, ')'), '1644', 'ORDER_NOT_CANCELLABLE');
CALL t_expect_error('D6 customers cannot complete pickups',
  CONCAT('CALL wf_complete_pickup(', @order_g, ', ', @customer_user, ')'), '1644', 'NOT_AUTHORIZED');
CALL t_expect_error('D7 invalid status change is rejected',
  CONCAT('CALL wf_set_order_status(', @order_d, ', ''ready'', ', @cashier, ')'), '1644', 'INVALID_STATUS_CHANGE');

-- =====================================================================
-- E. POS transactions
-- =====================================================================
SET @t_section = 'E pos';

SELECT quantity_on_hand, quantity_reserved INTO @p1_on_hand, @p1_reserved FROM inventory WHERE product_id = @p1;
SELECT quantity_on_hand INTO @p2_on_hand FROM inventory WHERE product_id = @p2;
DELETE FROM wf_cart;
INSERT INTO wf_cart VALUES (@p1, 1), (@p2, 1);
CALL wf_pos_sale(CONCAT('POS-', @run, '-E1'), @cashier, 'cash', NULL, @txn_e1);

SELECT COUNT(*), MAX(total) INTO @n, @v FROM transactions
WHERE id = @txn_e1 AND channel = 'pos' AND order_id IS NULL AND cashier_user_id = @cashier;
CALL t_check('E1 POS sale recorded without an order, total 35.50', @n = 1 AND @v = 35.50,
  CONCAT('found ', @n, ', total ', @v));
SELECT quantity_on_hand, quantity_reserved INTO @on_hand, @reserved FROM inventory WHERE product_id = @p1;
SELECT quantity_on_hand INTO @m FROM inventory WHERE product_id = @p2;
CALL t_check('E1 POS deducted on-hand stock immediately, reservations untouched',
  @on_hand = @p1_on_hand - 1 AND @reserved = @p1_reserved AND @m = @p2_on_hand - 1,
  CONCAT('P1 on hand ', @on_hand, ', P1 reserved ', @reserved, ', P2 on hand ', @m));
SELECT COUNT(*) INTO @n FROM stock_movements
WHERE transaction_id = @txn_e1 AND movement_type = 'pos_sale' AND quantity_change = -1
  AND reserved_change = 0 AND user_id = @cashier AND order_id IS NULL;
CALL t_check('E1 pos_sale movements reference the transaction and cashier', @n = 2, CONCAT('found ', @n));
SELECT COUNT(*) INTO @n FROM payments
WHERE transaction_id = @txn_e1 AND method = 'cash' AND status = 'verified' AND verified_by = @cashier;
CALL t_check('E1 POS cash is recorded as paid by the cashier', @n = 1, CONCAT('found ', @n));

-- POS must not sell units that are reserved for an online order.
DELETE FROM wf_cart;
INSERT INTO wf_cart VALUES (@p3, 1);
CALL wf_place_order(CONCAT('ORD-', @run, '-E2'), CONCAT('TXN-', @run, '-E2'),
                    NULL, 'Test Guest E2', '09170000030', 'cash', NULL, @order_e2, @txn_e2);
CALL t_expect_error('E2 POS cannot sell the last unit if it is reserved',
  CONCAT('CALL wf_pos_sale(', QUOTE(CONCAT('POS-', @run, '-E2')), ', ', @cashier, ', ''cash'', NULL, @t)'),
  '1644', 'INSUFFICIENT_STOCK');
SELECT quantity_on_hand, quantity_reserved INTO @on_hand, @reserved FROM inventory WHERE product_id = @p3;
CALL t_check('E2 reserved last unit untouched', @on_hand = 1 AND @reserved = 1,
  CONCAT('on hand ', @on_hand, ', reserved ', @reserved));

DELETE FROM wf_cart;
INSERT INTO wf_cart VALUES (@p2, 100);
CALL t_expect_error('E3 POS cannot sell more than available',
  CONCAT('CALL wf_pos_sale(', QUOTE(CONCAT('POS-', @run, '-E3')), ', ', @cashier, ', ''cash'', NULL, @t)'),
  '1644', 'INSUFFICIENT_STOCK');
SELECT COUNT(*) INTO @n FROM transactions WHERE transaction_reference IN
  (CONCAT('POS-', @run, '-E2'), CONCAT('POS-', @run, '-E3'));
CALL t_check('E2-E3 failed sales left no transaction rows', @n = 0, CONCAT('found ', @n));

DELETE FROM wf_cart;
INSERT INTO wf_cart VALUES (@p2, 1);
CALL t_expect_error('E4 only staff can ring up POS sales',
  CONCAT('CALL wf_pos_sale(', QUOTE(CONCAT('POS-', @run, '-E4')), ', ', @customer_user, ', ''cash'', NULL, @t)'),
  '1644', 'NOT_AUTHORIZED');
CALL t_expect_error('E5 a POS transaction must name its cashier',
  CONCAT('INSERT INTO transactions (channel, transaction_reference, subtotal, total) VALUES (''pos'', ',
         QUOTE(CONCAT('POS-', @run, '-E5')), ', 1, 1)'),
  @check_errnos, NULL);
CALL t_expect_error('E5b an online transaction must link to an order',
  CONCAT('INSERT INTO transactions (channel, transaction_reference, subtotal, total) VALUES (''online'', ',
         QUOTE(CONCAT('TXN-', @run, '-E5')), ', 1, 1)'),
  @check_errnos, NULL);

-- Snapshots keep receipts accurate after a product is renamed or repriced.
UPDATE products SET name = 'Renamed Test Product', selling_price = 11.00 WHERE id = @p1;
SELECT COUNT(*) INTO @n FROM transaction_items
WHERE transaction_id = @txn_e1 AND product_id = @p1
  AND name_snapshot = 'Test Product One' AND unit_price = 10.00;
CALL t_check('E6 receipt snapshot unchanged after rename and reprice', @n = 1, CONCAT('found ', @n));
CALL t_expect_error('E7 item quantity must be above zero',
  CONCAT('INSERT INTO transaction_items (transaction_id, product_id, sku_snapshot, name_snapshot, unit_price, quantity, line_total) VALUES (',
         @txn_e1, ', ', @p2, ', ''X'', ''X'', 1.00, 0, 0.00)'),
  @check_errnos, NULL);
CALL t_expect_error('E8 line total must equal price x quantity',
  CONCAT('INSERT INTO transaction_items (transaction_id, product_id, sku_snapshot, name_snapshot, unit_price, quantity, line_total) VALUES (',
         @txn_e1, ', ', @p2, ', ''X'', ''X'', 1.00, 2, 5.00)'),
  @check_errnos, NULL);

DELETE FROM wf_cart;
INSERT INTO wf_cart VALUES (@p2, 1);
CALL wf_pos_sale(CONCAT('POS-', @run, '-E9'), @cashier, 'gcash', CONCAT('GC-', @run, '-POS'), @txn_e9);
SELECT id INTO @pay_e9 FROM payments WHERE transaction_id = @txn_e9;
SELECT COUNT(*) INTO @n FROM payments
WHERE id = @pay_e9 AND method = 'gcash' AND status = 'pending' AND verified_by IS NULL;
CALL t_check('E9 POS GCash stays pending until staff verify it', @n = 1, CONCAT('found ', @n));

-- =====================================================================
-- F. Payments
-- =====================================================================
SET @t_section = 'F payments';

CALL t_expect_error('F1 Maya is rejected by the schema',
  CONCAT('INSERT INTO payments (transaction_id, method, amount) VALUES (', @txn_e1, ', ''maya'', 1.00)'),
  '1265', NULL);
CALL t_expect_error('F2 refunded is not a payment status',
  CONCAT('INSERT INTO payments (transaction_id, method, amount, status) VALUES (', @txn_e1, ', ''cash'', 1.00, ''refunded'')'),
  '1265', NULL);
CALL t_expect_error('F3 duplicate GCash reference is rejected',
  CONCAT('INSERT INTO payments (transaction_id, method, amount, reference_number) VALUES (',
         @txn_e9, ', ''gcash'', 25.50, ', QUOTE(CONCAT('GC-', @run, '-1')), ')'),
  '1062', NULL);
CALL t_expect_error('F4 cash payments carry no reference number',
  CONCAT('INSERT INTO payments (transaction_id, method, amount, reference_number) VALUES (',
         @txn_e1, ', ''cash'', 1.00, ''CASH-REF'')'),
  @check_errnos, NULL);
CALL t_expect_error('F5 payment amount must be above zero',
  CONCAT('INSERT INTO payments (transaction_id, method, amount) VALUES (', @txn_e1, ', ''cash'', 0)'),
  @check_errnos, NULL);
CALL t_expect_error('F6 a verified payment must record who verified it',
  CONCAT('INSERT INTO payments (transaction_id, method, amount, reference_number, status) VALUES (',
         @txn_e9, ', ''gcash'', 25.50, ', QUOTE(CONCAT('GC-', @run, '-F6')), ', ''verified'')'),
  @check_errnos, NULL);

-- A second, wrong-amount attempt on the GCash order: cannot be verified, can be rejected.
INSERT INTO payments (transaction_id, method, amount, reference_number)
VALUES (@txn_g, 'gcash', 15.00, CONCAT('GC-', @run, '-2'));
SET @pay_g_wrong = LAST_INSERT_ID();
CALL t_expect_error('F7 amount must equal the transaction total',
  CONCAT('CALL wf_review_payment(', @pay_g_wrong, ', ', @cashier, ', ''verified'')'), '1644', 'AMOUNT_MISMATCH');
CALL wf_review_payment(@pay_g_wrong, @cashier, 'rejected');
SELECT COUNT(*) INTO @n FROM payments
WHERE id = @pay_g_wrong AND status = 'rejected' AND verified_by = @cashier AND verified_at IS NOT NULL;
CALL t_check('F7 rejected attempt records the reviewer', @n = 1, CONCAT('found ', @n));

CALL wf_review_payment(@pay_g, @admin, 'verified');
SELECT COUNT(*) INTO @n FROM payments WHERE id = @pay_g AND status = 'verified' AND verified_by = @admin;
CALL t_check('F8 GCash payment verified by staff', @n = 1, CONCAT('found ', @n));
SELECT status INTO @v FROM orders WHERE id = @order_g;
CALL t_check('F8 verifying payment does not change the pickup status', @v = 'pending', CONCAT('status ', @v));
SELECT COUNT(*) INTO @n FROM payments WHERE transaction_id = @txn_g;
SELECT COUNT(*) INTO @m FROM payments WHERE transaction_id = @txn_g AND status = 'verified';
CALL t_check('F8 several attempts, exactly one counts as paid', @n = 2 AND @m = 1, CONCAT(@n, ' attempts, ', @m, ' verified'));

CALL t_expect_error('F9 a payment cannot be reviewed twice',
  CONCAT('CALL wf_review_payment(', @pay_g, ', ', @admin, ', ''verified'')'), '1644', 'PAYMENT_ALREADY_REVIEWED');
CALL t_expect_error('F10 a transaction cannot have two verified payments',
  CONCAT('INSERT INTO payments (transaction_id, method, amount, reference_number, status, verified_by, verified_at) VALUES (',
         @txn_g, ', ''gcash'', 20.00, ', QUOTE(CONCAT('GC-', @run, '-3')), ', ''verified'', ', @admin, ', NOW())'),
  '1062', NULL);

-- GCash order whose reference has not been submitted yet.
DELETE FROM wf_cart;
INSERT INTO wf_cart VALUES (@p2, 1);
CALL wf_place_order(CONCAT('ORD-', @run, '-F11'), CONCAT('TXN-', @run, '-F11'),
                    NULL, 'Test Guest F11', '09170000040', 'gcash', NULL, @order_f11, @txn_f11);
SELECT id INTO @pay_f11 FROM payments WHERE transaction_id = @txn_f11;
CALL t_expect_error('F11 GCash cannot be verified without a reference number',
  CONCAT('CALL wf_review_payment(', @pay_f11, ', ', @cashier, ', ''verified'')'), '1644', 'REFERENCE_REQUIRED');
CALL t_expect_error('F11b the schema also blocks a verified GCash row without a reference',
  CONCAT('UPDATE payments SET status = ''verified'', verified_by = ', @cashier, ', verified_at = NOW() WHERE id = ', @pay_f11),
  @check_errnos, NULL);
CALL t_expect_error('F12 customers cannot verify payments',
  CONCAT('CALL wf_review_payment(', @pay_f11, ', ', @customer_user, ', ''verified'')'), '1644', 'NOT_AUTHORIZED');
CALL t_expect_error('F13 a paid order cannot be cancelled (no refunds)',
  CONCAT('CALL wf_cancel_order(', @order_g, ', ', @admin, ')'), '1644', 'ORDER_ALREADY_PAID');
CALL t_expect_error('F14 refund is not a review decision',
  CONCAT('CALL wf_review_payment(', @pay_f11, ', ', @admin, ', ''refunded'')'), '1644', 'INVALID_DECISION');
CALL wf_review_payment(@pay_e9, @cashier, 'verified');
SELECT COUNT(*) INTO @n FROM payments WHERE id = @pay_e9 AND status = 'verified' AND verified_by = @cashier;
CALL t_check('F15 POS GCash payment verified manually', @n = 1, CONCAT('found ', @n));

-- =====================================================================
-- G. Audit records
-- =====================================================================
SET @t_section = 'G audit';

-- Every unit of stock is explained: movements add up to the current inventory.
SELECT COUNT(*) INTO @n FROM (
  SELECT i.product_id
  FROM inventory i
  JOIN products p ON p.id = i.product_id AND p.category_id = @cat
  LEFT JOIN stock_movements m ON m.product_id = i.product_id
  GROUP BY i.product_id, i.quantity_on_hand, i.quantity_reserved
  HAVING COALESCE(SUM(m.quantity_change), 0) <> i.quantity_on_hand
      OR COALESCE(SUM(m.reserved_change), 0) <> i.quantity_reserved
) AS unexplained;
CALL t_check('G1 stock movements add up to on-hand and reserved stock', @n = 0, CONCAT(@n, ' products do not add up'));

SELECT quantity_on_hand, quantity_reserved INTO @on_hand, @reserved FROM inventory WHERE product_id = @p1;
CALL t_check('G1 P1 final stock: 7 on hand, 2 reserved', @on_hand = 7 AND @reserved = 2,
  CONCAT('on hand ', @on_hand, ', reserved ', @reserved));
SELECT quantity_on_hand, quantity_reserved INTO @on_hand, @reserved FROM inventory WHERE product_id = @p2;
CALL t_check('G1 P2 final stock: 2 on hand, 1 reserved', @on_hand = 2 AND @reserved = 1,
  CONCAT('on hand ', @on_hand, ', reserved ', @reserved));

SELECT COUNT(*) INTO @n FROM inventory_reservations r
JOIN orders o ON o.id = r.order_id AND o.order_reference LIKE CONCAT('ORD-', @run, '%')
WHERE NOT EXISTS (SELECT 1 FROM stock_movements m
                  WHERE m.order_id = r.order_id AND m.product_id = r.product_id
                    AND m.movement_type = 'reservation' AND m.reserved_change = r.quantity);
CALL t_check('G2 every reservation has its reservation movement', @n = 0, CONCAT(@n, ' missing'));

SELECT COUNT(*) INTO @n FROM orders o
WHERE o.order_reference LIKE CONCAT('ORD-', @run, '%')
  AND (NOT EXISTS (SELECT 1 FROM order_status_history h
                   WHERE h.order_id = o.id AND h.old_status IS NULL AND h.new_status = 'pending')
       OR o.status <> (SELECT h2.new_status FROM order_status_history h2
                       WHERE h2.order_id = o.id ORDER BY h2.id DESC LIMIT 1));
CALL t_check('G3 every order history starts at pending and ends at its current status', @n = 0,
  CONCAT(@n, ' orders inconsistent'));

CALL t_expect_error('G4 a reservation movement must name its order',
  CONCAT('INSERT INTO stock_movements (product_id, movement_type, quantity_change, reserved_change) VALUES (',
         @p1, ', ''reservation'', 0, 1)'),
  @check_errnos, NULL);
CALL t_expect_error('G5 a POS sale movement must name its transaction and cashier',
  CONCAT('INSERT INTO stock_movements (product_id, movement_type, quantity_change, reserved_change) VALUES (',
         @p1, ', ''pos_sale'', -1, 0)'),
  @check_errnos, NULL);
CALL t_expect_error('G6 history only accepts real order statuses',
  CONCAT('INSERT INTO order_status_history (order_id, old_status, new_status) VALUES (', @order_d, ', ''ready'', ''shipped'')'),
  '1265', NULL);
CALL t_expect_error('G7 staff referenced by audit rows cannot be deleted',
  CONCAT('DELETE FROM users WHERE id = ', @cashier), '1451', NULL);
CALL t_expect_error('G8 orders with history cannot be deleted',
  CONCAT('DELETE FROM orders WHERE id = ', @order_d), '1451', NULL);
CALL t_expect_error('G9 products with stock history cannot be deleted',
  CONCAT('DELETE FROM products WHERE id = ', @p1), '1451', NULL);

-- =====================================================================
-- R. Rollback and reports
-- =====================================================================
SET @t_section = 'R rollback+reports';

START TRANSACTION;
INSERT INTO orders (order_reference, guest_name, guest_phone)
VALUES (CONCAT('ORD-', @run, '-RB'), 'Rollback Guest', '09170000099');
UPDATE inventory SET quantity_on_hand = quantity_on_hand + 50 WHERE product_id = @p4;
ROLLBACK;
SELECT COUNT(*) INTO @n FROM orders WHERE order_reference = CONCAT('ORD-', @run, '-RB');
SELECT quantity_on_hand INTO @m FROM inventory WHERE product_id = @p4;
CALL t_check('R1 explicit ROLLBACK undoes order and stock writes', @n = 0 AND @m = 3,
  CONCAT('orders ', @n, ', P4 on hand ', @m));

-- Sales that count: every POS sale, and online sales whose order is completed.
SELECT COALESCE(SUM(CASE WHEN t.channel = 'pos' THEN t.total END), 0),
       COALESCE(SUM(CASE WHEN t.channel = 'online' THEN t.total END), 0)
  INTO @pos_sales, @online_sales
FROM transactions t
LEFT JOIN orders o ON o.id = t.order_id
WHERE (t.channel = 'pos' OR o.status = 'completed')
  AND (t.transaction_reference LIKE CONCAT('POS-', @run, '%')
       OR t.transaction_reference LIKE CONCAT('TXN-', @run, '%'));
CALL t_check('R2 sales by channel: POS 61.00, online pickup 20.00', @pos_sales = 61.00 AND @online_sales = 20.00,
  CONCAT('POS ', @pos_sales, ', online ', @online_sales));

SELECT COALESCE(SUM(ti.line_total), 0) INTO @v
FROM transaction_items ti
JOIN transactions t ON t.id = ti.transaction_id
LEFT JOIN orders o ON o.id = t.order_id
JOIN products p ON p.id = ti.product_id
WHERE p.category_id = @cat AND (t.channel = 'pos' OR o.status = 'completed');
CALL t_check('R3 sales by category add up (81.00)', @v = 81.00, CONCAT('total ', @v));

SELECT COUNT(*) INTO @n FROM inventory i JOIN products p ON p.id = i.product_id
WHERE p.category_id = @cat AND i.quantity_on_hand - i.quantity_reserved <= i.low_stock_threshold;
CALL t_check('R4 low-stock list finds the 2 low fixtures', @n = 2, CONCAT('found ', @n));

-- =====================================================================
-- Results
-- =====================================================================
SELECT section, test, IF(passed, 'PASS', 'FAIL') AS result, detail FROM t_results ORDER BY id;
SELECT COUNT(*) AS checks, SUM(passed) AS passed, COUNT(*) - SUM(passed) AS failed, @run AS run_id
FROM t_results;

CALL t_finish();

DROP PROCEDURE t_check;
DROP PROCEDURE t_expect_error;
DROP PROCEDURE t_finish;

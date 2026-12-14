<?php
/*
 * Online pickup orders.
 *
 * Life cycle (approved rules):
 *   place     -> pending. Stock is RESERVED (not deducted). One online transaction
 *                with item snapshots and one pending payment (cash or GCash) are
 *                created. Prices come from the database, never from the browser.
 *   staff     -> confirmed -> ready (or pending -> ready).
 *   cancel    -> cancelled. Allowed while pending/confirmed/ready and NOT paid
 *                (no refunds). Reservations are released exactly once.
 *   complete  -> completed (customer picked up). Requires a verified payment;
 *                deducts on-hand and reserved stock together, consumes reservations.
 * Payment at pickup is recorded by PaymentService (cash collected, or GCash
 * checked by staff in the store's GCash account).
 *
 * Lock order (all services): orders -> transactions -> payments -> inventory
 * (ascending product id). Reservations do not expire on their own.
 */
declare(strict_types=1);

final class OrderService
{
    public const ACTIVE = ['pending', 'confirmed', 'ready'];
    public const STATUSES = ['pending', 'confirmed', 'ready', 'completed', 'cancelled'];

    // ------------------------------------------------------------------ place

    /** Places an order for a signed-in customer ($user) or a guest. Returns the customer view. */
    public static function place(array $input, ?array $user): array
    {
        $errors = [];
        $cart = Input::cart($input['items'] ?? null, $errors);
        $method = Input::choice($input, 'paymentMethod', $errors, ['cash', 'gcash'], 'Choose Cash on pickup or GCash.');
        $notes = Input::longText($input, 'notes', $errors, 300);

        $customerId = null;
        $guestName = null;
        $guestPhone = null;
        if ($user !== null && $user['role'] === 'customer' && $user['customerId'] !== null) {
            $customerId = $user['customerId'];
            $phone = $user['phone'];
        } else {
            $guestName = Input::text($input, 'name', $errors, 150, 2);
            $guestPhone = Input::phone($input, 'phone', $errors);
            $phone = $guestPhone;
        }
        if ($errors) {
            throw AppError::validation($errors);
        }

        [$limit, $window] = app_config()['limits']['orders_per_ip'];
        if (RateLimit::tooMany('orders-ip', RateLimit::ip(), $limit, $window)) {
            throw new AppError(429, 'TOO_MANY_ORDERS', 'Too many orders from this connection. Please try again later or call the store.');
        }
        $maxActive = app_config()['limits']['active_orders_per_phone'];
        if (self::activeUnpaidCount((string) $phone) >= $maxActive) {
            throw AppError::conflict('TOO_MANY_ACTIVE_ORDERS',
                "This mobile number already has $maxActive open orders. Pick them up or cancel one before ordering again.");
        }

        for ($try = 1; ; $try++) {
            try {
                $orderId = Db::transaction(static function () use ($cart, $method, $notes, $customerId, $guestName, $guestPhone): int {
                    $lines = self::lockCart($cart, true);
                    $total = array_sum(array_column($lines, 'lineCents'));
                    $now = Db::now();

                    $orderId = Db::insert(
                        'INSERT INTO orders (order_reference, customer_id, guest_name, guest_phone, notes, created_at)
                         VALUES (?, ?, ?, ?, ?, ?)',
                        [References::order(), $customerId, $guestName, $guestPhone, $notes === '' ? null : $notes, $now]
                    );
                    Db::insert(
                        "INSERT INTO order_status_history (order_id, changed_by, old_status, new_status, created_at)
                         VALUES (?, NULL, NULL, 'pending', ?)",
                        [$orderId, $now]
                    );
                    $transactionId = Db::insert(
                        "INSERT INTO transactions (order_id, channel, transaction_reference, subtotal, total, cashier_user_id, created_at)
                         VALUES (?, 'online', ?, ?, ?, NULL, ?)",
                        [$orderId, References::transaction(), Money::toDecimal($total), Money::toDecimal($total), $now]
                    );
                    foreach ($lines as $line) {
                        self::insertItem($transactionId, $line);
                        Db::insert('INSERT INTO inventory_reservations (order_id, product_id, quantity, created_at) VALUES (?, ?, ?, ?)',
                            [$orderId, $line['id'], $line['quantity'], $now]);
                        Db::run('UPDATE inventory SET quantity_reserved = quantity_reserved + ?, updated_at = ? WHERE product_id = ?',
                            [$line['quantity'], $now, $line['id']]);
                        Db::insert(
                            "INSERT INTO stock_movements (product_id, user_id, order_id, transaction_id, movement_type, quantity_change,
                                reserved_change, notes, created_at)
                             VALUES (?, NULL, ?, ?, 'reservation', 0, ?, 'Online order placed', ?)",
                            [$line['id'], $orderId, $transactionId, $line['quantity'], $now]
                        );
                    }
                    // Cash on pickup and GCash both start unpaid (pending) until staff record or verify them.
                    Db::insert('INSERT INTO payments (transaction_id, method, amount, reference_number, created_at) VALUES (?, ?, ?, NULL, ?)',
                        [$transactionId, $method, Money::toDecimal($total), $now]);
                    return $orderId;
                });
                break;
            } catch (PDOException $error) {
                // A generated reference collided with an existing one (very unlikely): try new references.
                if ($try < 3 && Db::isDuplicate($error)) {
                    continue;
                }
                throw $error;
            }
        }
        RateLimit::hit('orders-ip', RateLimit::ip(), $window);
        return self::customerView($orderId);
    }

    /**
     * Locks the inventory (and product) rows of a cart in ascending product id
     * order, checks every product is sellable and has enough AVAILABLE stock,
     * and returns the lines with database prices.
     * $publicOnly: online orders also require the product's category to be visible.
     */
    public static function lockCart(array $cart, bool $publicOnly): array
    {
        $ids = array_keys($cart); // already sorted ascending by Input::cart()
        // 1. Lock ONLY the inventory rows, in ascending product id order (same order everywhere),
        //    and read the stock figures in that same locking read.
        $stockRows = Db::all(
            'SELECT product_id, quantity_on_hand, quantity_reserved FROM inventory
             WHERE product_id IN (' . Db::marks(count($ids)) . ') ORDER BY product_id' . Db::forUpdate(),
            $ids
        );
        // 2. Product details and prices (plain read; product rows are not locked).
        $details = Db::all(
            'SELECT p.id, p.sku, p.name, p.selling_price, p.is_active, c.is_active AS category_visible
             FROM products p JOIN categories c ON c.id = p.category_id
             WHERE p.id IN (' . Db::marks(count($ids)) . ')',
            $ids
        );
        $byId = [];
        foreach ($details as $row) {
            $byId[(int) $row['id']] = $row;
        }
        foreach ($stockRows as $row) {
            if (isset($byId[(int) $row['product_id']])) {
                $byId[(int) $row['product_id']] += $row;
            }
        }
        foreach ($byId as $id => $row) {
            if (!isset($row['quantity_on_hand'])) {
                unset($byId[$id]); // a product without an inventory row cannot be sold
            }
        }
        $fields = [];
        $lines = [];
        foreach ($cart as $id => $quantity) {
            $row = $byId[$id] ?? null;
            if ($row === null || (int) $row['is_active'] !== 1 || ($publicOnly && (int) $row['category_visible'] !== 1)) {
                $fields[(string) $id] = 'This product is no longer sold.';
                continue;
            }
            $available = (int) $row['quantity_on_hand'] - (int) $row['quantity_reserved'];
            if ($available < $quantity) {
                $fields[(string) $id] = $available > 0
                    ? "Only $available left of {$row['name']}."
                    : "{$row['name']} is out of stock.";
                continue;
            }
            $price = Money::toCents($row['selling_price']);
            $lines[] = [
                'id' => $id, 'quantity' => $quantity, 'sku' => $row['sku'], 'name' => $row['name'],
                'priceCents' => $price, 'lineCents' => $price * $quantity,
            ];
        }
        if ($fields) {
            $outOfStock = array_filter($fields, static fn ($m) => !str_starts_with($m, 'This product'));
            throw AppError::conflict(
                $outOfStock ? 'INSUFFICIENT_STOCK' : 'PRODUCT_UNAVAILABLE',
                $outOfStock ? 'Some items do not have enough stock. Update your cart and try again.'
                    : 'Some items are no longer sold. Remove them from your cart and try again.',
                $fields
            );
        }
        return $lines;
    }

    public static function insertItem(int $transactionId, array $line): void
    {
        Db::insert(
            'INSERT INTO transaction_items (transaction_id, product_id, sku_snapshot, name_snapshot, unit_price, quantity, line_total)
             VALUES (?, ?, ?, ?, ?, ?, ?)',
            [$transactionId, $line['id'], $line['sku'], $line['name'], Money::toDecimal($line['priceCents']),
                $line['quantity'], Money::toDecimal($line['lineCents'])]
        );
    }

    // ------------------------------------------------------------------ status changes (staff)

    /** pending -> confirmed | ready, confirmed -> ready. */
    public static function setStatus(int $orderId, string $status, array $staff): array
    {
        if (!in_array($status, ['confirmed', 'ready'], true)) {
            throw AppError::validation(['status' => 'Use "complete" or "cancel" for those changes.']);
        }
        Db::transaction(static function () use ($orderId, $status, $staff): void {
            $order = self::lockOrder($orderId);
            $allowed = ($order['status'] === 'pending' && in_array($status, ['confirmed', 'ready'], true))
                || ($order['status'] === 'confirmed' && $status === 'ready');
            if (!$allowed) {
                throw AppError::conflict('INVALID_STATUS_CHANGE',
                    'This order is ' . $order['status'] . ', so it cannot be marked ' . $status . '. Refresh to see its current status.');
            }
            self::changeStatus($orderId, $order['status'], $status, $staff['id']);
        });
        return self::staffView($orderId);
    }

    /**
     * Cancels an active, unpaid order and releases its reservations exactly once.
     * $actorId = staff user id, or null when the customer cancels.
     */
    public static function cancel(int $orderId, ?int $actorId): void
    {
        Db::transaction(static function () use ($orderId, $actorId): void {
            $order = self::lockOrder($orderId);
            if (!in_array($order['status'], self::ACTIVE, true)) {
                throw AppError::conflict('ORDER_NOT_CANCELLABLE', 'This order is already ' . $order['status'] . '.');
            }
            $transactionId = (int) Db::value('SELECT id FROM transactions WHERE order_id = ?' . Db::forUpdate(), [$orderId]);
            $paid = (int) Db::value("SELECT COUNT(*) FROM payments WHERE transaction_id = ? AND status = 'verified'" . Db::forUpdate(),
                [$transactionId]);
            if ($paid > 0) {
                throw AppError::conflict('ORDER_ALREADY_PAID',
                    'This order is already paid. Refunds are not handled by the system; please talk to the store owner.');
            }
            $now = Db::now();
            foreach (self::activeReservations($orderId) as $reservation) {
                Db::run('UPDATE inventory SET quantity_reserved = quantity_reserved - ?, updated_at = ? WHERE product_id = ?',
                    [$reservation['quantity'], $now, $reservation['product_id']]);
                Db::run("UPDATE inventory_reservations SET status = 'released' WHERE id = ? AND status = 'reserved'", [$reservation['id']]);
                Db::insert(
                    "INSERT INTO stock_movements (product_id, user_id, order_id, transaction_id, movement_type, quantity_change,
                        reserved_change, notes, created_at)
                     VALUES (?, ?, ?, ?, 'release', 0, ?, ?, ?)",
                    [$reservation['product_id'], $actorId, $orderId, $transactionId, -(int) $reservation['quantity'],
                        $actorId === null ? 'Cancelled by customer' : 'Cancelled by staff', $now]
                );
            }
            self::changeStatus($orderId, $order['status'], 'cancelled', $actorId);
        });
    }

    /** Customer collected the order. Requires a verified payment. Call inside or outside a transaction via $inTransaction. */
    public static function complete(int $orderId, array $staff): array
    {
        Db::transaction(static function () use ($orderId, $staff): void {
            self::completeLocked($orderId, $staff);
        });
        return self::staffView($orderId);
    }

    /** The completion steps; the caller must already be inside Db::transaction(). */
    public static function completeLocked(int $orderId, array $staff, ?array $lockedOrder = null): void
    {
        $order = $lockedOrder ?? self::lockOrder($orderId);
        if (!in_array($order['status'], self::ACTIVE, true)) {
            throw AppError::conflict('ORDER_NOT_COMPLETABLE', 'This order is already ' . $order['status'] . '.');
        }
        $transactionId = (int) Db::value('SELECT id FROM transactions WHERE order_id = ?' . Db::forUpdate(), [$orderId]);
        $paid = (int) Db::value("SELECT COUNT(*) FROM payments WHERE transaction_id = ? AND status = 'verified'" . Db::forUpdate(),
            [$transactionId]);
        if ($paid === 0) {
            throw AppError::conflict('PAYMENT_NOT_VERIFIED',
                'Record the cash payment or verify the GCash payment before handing over the order.');
        }
        $reservations = self::activeReservations($orderId);
        if (!$reservations) {
            throw AppError::conflict('NO_ACTIVE_RESERVATION', 'Nothing is reserved for this order.');
        }
        $now = Db::now();
        foreach ($reservations as $reservation) {
            $quantity = (int) $reservation['quantity'];
            Db::run(
                'UPDATE inventory SET quantity_on_hand = quantity_on_hand - ?, quantity_reserved = quantity_reserved - ?, updated_at = ?
                 WHERE product_id = ?',
                [$quantity, $quantity, $now, $reservation['product_id']]
            );
            Db::run("UPDATE inventory_reservations SET status = 'consumed' WHERE id = ? AND status = 'reserved'", [$reservation['id']]);
            Db::insert(
                "INSERT INTO stock_movements (product_id, user_id, order_id, transaction_id, movement_type, quantity_change,
                    reserved_change, notes, created_at)
                 VALUES (?, ?, ?, ?, 'pickup_sale', ?, ?, 'Order picked up', ?)",
                [$reservation['product_id'], $staff['id'], $orderId, $transactionId, -$quantity, -$quantity, $now]
            );
        }
        self::changeStatus($orderId, $order['status'], 'completed', $staff['id']);
    }

    /** Locks one order row and returns it (404 if missing). */
    public static function lockOrder(int $orderId): array
    {
        $order = Db::one('SELECT id, status, customer_id, guest_phone FROM orders WHERE id = ?' . Db::forUpdate(), [$orderId]);
        if ($order === null) {
            throw AppError::notFound('This order no longer exists.');
        }
        return $order;
    }

    private static function changeStatus(int $orderId, string $old, string $new, ?int $actorId): void
    {
        Db::run('UPDATE orders SET status = ? WHERE id = ?', [$new, $orderId]);
        Db::insert('INSERT INTO order_status_history (order_id, changed_by, old_status, new_status, created_at) VALUES (?, ?, ?, ?, ?)',
            [$orderId, $actorId, $old, $new, Db::now()]);
    }

    /** Active reservations with their inventory rows locked, in product id order. */
    private static function activeReservations(int $orderId): array
    {
        $reservations = Db::all(
            "SELECT id, product_id, quantity FROM inventory_reservations
             WHERE order_id = ? AND status = 'reserved' ORDER BY product_id" . Db::forUpdate(),
            [$orderId]
        );
        if ($reservations && !Db::isSqlite()) {
            $ids = array_map(static fn ($r) => (int) $r['product_id'], $reservations);
            Db::all('SELECT product_id FROM inventory WHERE product_id IN (' . Db::marks(count($ids)) . ') ORDER BY product_id FOR UPDATE', $ids);
        }
        return $reservations;
    }

    private static function activeUnpaidCount(string $phone): int
    {
        return (int) Db::value(
            "SELECT COUNT(*) FROM orders o
             LEFT JOIN customers c ON c.id = o.customer_id
             WHERE (o.guest_phone = ? OR c.phone = ?) AND o.status IN ('pending', 'confirmed', 'ready')
               AND NOT EXISTS (SELECT 1 FROM transactions t JOIN payments p ON p.transaction_id = t.id
                               WHERE t.order_id = o.id AND p.status = 'verified')",
            [$phone, $phone]
        );
    }

    // ------------------------------------------------------------------ lookups

    /** Order id for a reference that the visitor may see: own order, or guest reference + phone. */
    public static function findForVisitor(string $reference, ?string $phone, ?array $user): ?int
    {
        $order = Db::one(
            'SELECT o.id, o.customer_id, o.guest_phone, c.phone AS customer_phone
             FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.order_reference = ?',
            [$reference]
        );
        if ($order === null) {
            return null;
        }
        if ($user !== null && $user['customerId'] !== null && (int) $order['customer_id'] === $user['customerId']) {
            return (int) $order['id'];
        }
        $orderPhone = $order['guest_phone'] ?? $order['customer_phone'];
        if ($phone !== null && $orderPhone !== null && hash_equals($orderPhone, $phone)) {
            return (int) $order['id'];
        }
        return null;
    }

    /** What the customer sees on the order status page. */
    public static function customerView(int $orderId): array
    {
        $order = self::load($orderId);
        $payment = $order['payment'];
        return [
            'reference' => $order['reference'],
            'status' => $order['status'],
            'createdAt' => $order['createdAt'],
            'name' => $order['customer'],
            'phone' => self::maskPhone($order['phone']),
            'items' => $order['items'],
            'total' => $order['total'],
            'paymentMethod' => $payment['method'],
            'paymentStatus' => $order['paymentStatus'],
            'history' => array_map(static fn ($h) => ['status' => $h['status'], 'at' => $h['at']], $order['history']),
            'canCancel' => in_array($order['status'], self::ACTIVE, true) && $order['paymentStatus'] !== 'verified',
            'notes' => $order['notes'],
        ];
    }

    /** Full record for staff. */
    public static function staffView(int $orderId): array
    {
        return self::load($orderId);
    }

    /** Staff list. Filters: status, q (reference, name, phone), from, to (YYYY-MM-DD). */
    public static function staffList(array $filters): array
    {
        $where = [];
        $params = [];
        if (in_array($filters['status'] ?? null, self::STATUSES, true)) {
            $where[] = 'o.status = ?';
            $params[] = $filters['status'];
        } elseif (($filters['status'] ?? '') === 'active') {
            $where[] = "o.status IN ('pending', 'confirmed', 'ready')";
        }
        if ($from = Input::date($filters['from'] ?? null)) {
            $where[] = 'o.created_at >= ?';
            $params[] = $from . ' 00:00:00';
        }
        if ($to = Input::date($filters['to'] ?? null)) {
            $where[] = 'o.created_at < ?';
            $params[] = (new DateTimeImmutable($to))->modify('+1 day')->format('Y-m-d') . ' 00:00:00';
        }
        $q = is_string($filters['q'] ?? null) ? trim($filters['q']) : '';
        if ($q !== '') {
            $where[] = '(o.order_reference LIKE ? OR o.guest_name LIKE ? OR o.guest_phone LIKE ? OR u.full_name LIKE ? OR c.phone LIKE ?)';
            $like = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], mb_substr($q, 0, 60)) . '%';
            array_push($params, $like, $like, $like, $like, $like);
        }
        $limit = min(Input::id($filters['limit'] ?? null) ?? 300, 1000);
        $rows = Db::all(
            'SELECT o.id, o.order_reference, o.status, o.created_at, o.guest_name, o.guest_phone,
                    u.full_name AS customer_name, c.phone AS customer_phone, t.id AS transaction_id, t.total,
                    (SELECT COALESCE(SUM(quantity), 0) FROM transaction_items ti WHERE ti.transaction_id = t.id) AS item_count
             FROM orders o
             JOIN transactions t ON t.order_id = o.id
             LEFT JOIN customers c ON c.id = o.customer_id
             LEFT JOIN users u ON u.id = c.user_id'
            . ($where ? ' WHERE ' . implode(' AND ', $where) : '')
            . ' ORDER BY o.created_at DESC, o.id DESC LIMIT ' . $limit,
            $params
        );
        $payments = self::paymentsFor(array_map(static fn ($r) => (int) $r['transaction_id'], $rows));
        return array_map(static function (array $r) use ($payments): array {
            $attempts = $payments[(int) $r['transaction_id']] ?? [];
            [$main, $status] = self::paymentSummary($attempts, $r['status']);
            return [
                'id' => (int) $r['id'],
                'reference' => $r['order_reference'],
                'customer' => $r['customer_name'] ?? $r['guest_name'],
                'customerType' => $r['customer_name'] !== null ? 'registered' : 'guest',
                'phone' => $r['customer_phone'] ?? $r['guest_phone'],
                'itemCount' => (int) $r['item_count'],
                'total' => Money::fromDb($r['total']),
                'status' => $r['status'],
                'paymentMethod' => $main['method'] ?? null,
                'paymentStatus' => $status,
                'createdAt' => $r['created_at'],
            ];
        }, $rows);
    }

    /** Orders of one registered customer, newest first. */
    public static function forCustomer(int $customerId): array
    {
        $ids = Db::all('SELECT id FROM orders WHERE customer_id = ? ORDER BY created_at DESC, id DESC LIMIT 100', [$customerId]);
        return array_map(static fn ($r) => self::customerView((int) $r['id']), $ids);
    }

    /**
     * Payment state of an order/transaction from its attempts:
     *   verified  a verified payment exists (paid)
     *   unpaid    cash on pickup not collected yet
     *   pending   GCash waiting for staff verification
     *   rejected  every attempt was rejected
     *   void      the order was cancelled before it was paid (no payment expected)
     */
    public static function paymentSummary(array $attempts, ?string $orderStatus = null): array
    {
        foreach ($attempts as $p) {
            if ($p['status'] === 'verified') {
                return [$p, 'verified'];
            }
        }
        if ($orderStatus === 'cancelled') {
            return [$attempts ? end($attempts) : null, 'void'];
        }
        $pending = array_values(array_filter($attempts, static fn ($p) => $p['status'] === 'pending'));
        if ($pending) {
            $latest = end($pending);
            return [$latest, $latest['method'] === 'cash' ? 'unpaid' : 'pending'];
        }
        if ($attempts) {
            return [end($attempts), 'rejected'];
        }
        return [null, 'unpaid'];
    }

    /** transaction id => [payment attempts, oldest first]. */
    public static function paymentsFor(array $transactionIds): array
    {
        if (!$transactionIds) {
            return [];
        }
        $rows = Db::all(
            'SELECT p.id, p.transaction_id, p.method, p.amount, p.reference_number, p.status, p.verified_at, p.created_at,
                    u.full_name AS verified_by_name
             FROM payments p LEFT JOIN users u ON u.id = p.verified_by
             WHERE p.transaction_id IN (' . Db::marks(count($transactionIds)) . ') ORDER BY p.created_at, p.id',
            $transactionIds
        );
        $out = [];
        foreach ($rows as $p) {
            $out[(int) $p['transaction_id']][] = [
                'id' => (int) $p['id'],
                'method' => $p['method'],
                'amount' => Money::fromDb($p['amount']),
                'reference' => $p['reference_number'],
                'status' => $p['status'],
                'reviewedBy' => $p['verified_by_name'],
                'reviewedAt' => $p['verified_at'],
                'createdAt' => $p['created_at'],
            ];
        }
        return $out;
    }

    private static function load(int $orderId): array
    {
        $o = Db::one(
            'SELECT o.id, o.order_reference, o.status, o.created_at, o.notes, o.guest_name, o.guest_phone,
                    u.full_name AS customer_name, u.email AS customer_email, c.phone AS customer_phone,
                    t.id AS transaction_id, t.transaction_reference, t.total
             FROM orders o
             JOIN transactions t ON t.order_id = o.id
             LEFT JOIN customers c ON c.id = o.customer_id
             LEFT JOIN users u ON u.id = c.user_id
             WHERE o.id = ?',
            [$orderId]
        );
        if ($o === null) {
            throw AppError::notFound('This order no longer exists.');
        }
        $transactionId = (int) $o['transaction_id'];
        $attempts = self::paymentsFor([$transactionId])[$transactionId] ?? [];
        [$main, $status] = self::paymentSummary($attempts, $o['status']);
        $history = Db::all(
            'SELECT h.new_status, h.created_at, u.full_name FROM order_status_history h
             LEFT JOIN users u ON u.id = h.changed_by WHERE h.order_id = ? ORDER BY h.created_at, h.id',
            [$orderId]
        );
        return [
            'id' => (int) $o['id'],
            'reference' => $o['order_reference'],
            'status' => $o['status'],
            'createdAt' => $o['created_at'],
            'notes' => $o['notes'] ?? '',
            'customer' => $o['customer_name'] ?? $o['guest_name'],
            'customerType' => $o['customer_name'] !== null ? 'registered' : 'guest',
            'email' => $o['customer_email'],
            'phone' => $o['customer_phone'] ?? $o['guest_phone'],
            'transactionId' => $transactionId,
            'transactionReference' => $o['transaction_reference'],
            'total' => Money::fromDb($o['total']),
            'items' => SalesService::items($transactionId),
            'payment' => $main ?? ['method' => null, 'status' => null],
            'payments' => $attempts,
            'paymentStatus' => $status,
            'history' => array_map(static fn ($h) => [
                'status' => $h['new_status'], 'at' => $h['created_at'], 'by' => $h['full_name'],
            ], $history),
        ];
    }

    private static function maskPhone(?string $phone): string
    {
        if ($phone === null || strlen($phone) < 7) {
            return '';
        }
        return substr($phone, 0, 4) . str_repeat('•', strlen($phone) - 7) . substr($phone, -3);
    }
}

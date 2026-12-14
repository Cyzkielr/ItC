<?php
/*
 * Inventory (Admin > Inventory): stock levels, stock received, counted
 * corrections, low-stock thresholds and the movement history.
 *
 *   available = quantity_on_hand - quantity_reserved
 *   low stock  = available <= low_stock_threshold
 *
 * Every change to quantity_on_hand or quantity_reserved, anywhere in the
 * system, writes one stock_movements row in the same transaction. So the
 * sum of quantity_change for a product always equals its on-hand stock, and
 * the sum of reserved_change equals its reserved stock (checked by the tests).
 */
declare(strict_types=1);

final class InventoryService
{
    public const MOVEMENT_TYPES = ['stock_in', 'adjustment', 'pos_sale', 'pickup_sale', 'reservation', 'release'];

    /** Stock for every product (archived ones too, flagged). */
    public static function levels(): array
    {
        return array_map(static fn (array $p): array => [
            'productId' => $p['id'],
            'dbId' => $p['dbId'],
            'sku' => $p['sku'],
            'name' => $p['name'],
            'unit' => $p['unit'],
            'categoryName' => $p['categoryName'],
            'active' => $p['active'],
            'image' => $p['image'],
            'price' => $p['price'],
            'onHand' => $p['onHand'],
            'reserved' => $p['reserved'],
            'available' => $p['available'],
            'lowStockThreshold' => $p['lowStockThreshold'],
            'lowStock' => $p['lowStock'],
        ], ProductService::adminList());
    }

    /**
     * Stock received (type stock_in, quantity > 0) or a counted correction
     * (type adjustment, quantity +/- , reason required). On-hand stock can never
     * go below 0 or below what is reserved for open orders.
     */
    public static function adjust(array $input, array $user): array
    {
        $errors = [];
        $productId = Input::id($input['productId'] ?? null);
        if ($productId === null) {
            $errors['productId'] = 'Choose a product.';
        }
        $type = Input::choice($input, 'type', $errors, ['stock_in', 'adjustment'], 'Choose "Stock received" or "Correction".');
        $quantity = Input::int($input, 'quantity', $errors, -100000, 100000);
        $reason = Input::text($input, 'reason', $errors, 255, 0);
        if ($quantity === 0) {
            $errors['quantity'] = 'Enter a number that is not 0.';
        }
        if ($type === 'stock_in' && $quantity !== null && $quantity < 0) {
            $errors['quantity'] = 'Stock received must be more than 0. Use a correction to remove stock.';
        }
        if ($type === 'adjustment' && ($reason === null || mb_strlen((string) $reason) < 3)) {
            $errors['reason'] = 'Say why the stock changed (at least 3 characters).';
        }
        if ($errors) {
            throw AppError::validation($errors);
        }

        Db::transaction(static function () use ($productId, $type, $quantity, $reason, $user): void {
            $row = Db::one(
                'SELECT i.quantity_on_hand, i.quantity_reserved FROM inventory i WHERE i.product_id = ?' . Db::forUpdate(),
                [$productId]
            );
            if ($row === null) {
                throw AppError::notFound('This product has no stock record. Refresh the list.');
            }
            $onHand = (int) $row['quantity_on_hand'] + $quantity;
            if ($onHand < 0) {
                throw AppError::conflict('NEGATIVE_STOCK', 'Stock cannot go below 0. Only ' . $row['quantity_on_hand'] . ' on hand.',
                    ['quantity' => 'Too many to remove.']);
            }
            if ($onHand < (int) $row['quantity_reserved']) {
                throw AppError::conflict('RESERVED_STOCK',
                    $row['quantity_reserved'] . ' units are reserved for pickup orders. Cancel or complete those orders before removing them.',
                    ['quantity' => 'Would remove reserved stock.']);
            }
            $now = Db::now();
            Db::run('UPDATE inventory SET quantity_on_hand = ?, updated_at = ? WHERE product_id = ?', [$onHand, $now, $productId]);
            Db::insert(
                'INSERT INTO stock_movements (product_id, user_id, movement_type, quantity_change, reserved_change, notes, created_at)
                 VALUES (?, ?, ?, ?, 0, ?, ?)',
                [$productId, $user['id'], $type, $quantity, $reason === '' ? null : $reason, $now]
            );
        });
        return self::level($productId);
    }

    public static function setThreshold(int $productId, $threshold): array
    {
        $errors = [];
        $value = Input::int(['t' => $threshold], 't', $errors, 0, 100000);
        if ($errors) {
            throw AppError::validation(['lowStockThreshold' => $errors['t']]);
        }
        if (Db::run('UPDATE inventory SET low_stock_threshold = ?, updated_at = ? WHERE product_id = ?',
            [$value, Db::now(), $productId]) === 0 && self::level($productId) === null) {
            throw AppError::notFound('This product has no stock record.');
        }
        return self::level($productId);
    }

    public static function level(int $productId): ?array
    {
        foreach (self::levels() as $level) {
            if ($level['dbId'] === $productId) {
                return $level;
            }
        }
        return null;
    }

    /** Movement history, newest first. Filters: productId, type, from, to (YYYY-MM-DD), limit. */
    public static function movements(array $filters): array
    {
        $where = [];
        $params = [];
        $productId = Input::id($filters['productId'] ?? null);
        if ($productId !== null) {
            $where[] = 'm.product_id = ?';
            $params[] = $productId;
        }
        if (in_array($filters['type'] ?? null, self::MOVEMENT_TYPES, true)) {
            $where[] = 'm.movement_type = ?';
            $params[] = $filters['type'];
        }
        if ($from = Input::date($filters['from'] ?? null)) {
            $where[] = 'm.created_at >= ?';
            $params[] = $from . ' 00:00:00';
        }
        if ($to = Input::date($filters['to'] ?? null)) {
            $where[] = 'm.created_at < ?';
            $params[] = (new DateTimeImmutable($to))->modify('+1 day')->format('Y-m-d') . ' 00:00:00';
        }
        $limit = Input::id($filters['limit'] ?? null) ?? 200;
        $limit = min($limit, 1000);
        $rows = Db::all(
            'SELECT m.id, m.movement_type, m.quantity_change, m.reserved_change, m.notes, m.created_at,
                    p.id AS product_id, p.sku, p.name, u.full_name AS user_name,
                    o.order_reference, t.transaction_reference
             FROM stock_movements m
             JOIN products p ON p.id = m.product_id
             LEFT JOIN users u ON u.id = m.user_id
             LEFT JOIN orders o ON o.id = m.order_id
             LEFT JOIN transactions t ON t.id = m.transaction_id'
            . ($where ? ' WHERE ' . implode(' AND ', $where) : '')
            . ' ORDER BY m.created_at DESC, m.id DESC LIMIT ' . $limit,
            $params
        );
        return array_map(static fn (array $m): array => [
            'id' => (int) $m['id'],
            'type' => $m['movement_type'],
            'quantityChange' => (int) $m['quantity_change'],
            'reservedChange' => (int) $m['reserved_change'],
            'notes' => $m['notes'] ?? '',
            'createdAt' => $m['created_at'],
            'productId' => (string) $m['product_id'],
            'sku' => $m['sku'],
            'productName' => $m['name'],
            'userName' => $m['user_name'],
            'orderReference' => $m['order_reference'],
            'transactionReference' => $m['transaction_reference'],
        ], $rows);
    }
}

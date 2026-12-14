<?php
/*
 * Sales records (Admin > Sales & Payments, receipts).
 * A transaction is the sale (online pickup or POS) with its item snapshots;
 * its payments are separate attempts (cash or GCash) with their own status.
 *
 * "Counts as a sale" (approved rule): every POS transaction, and an online
 * transaction once its order is completed (picked up).
 */
declare(strict_types=1);

final class SalesService
{
    public static function items(int $transactionId): array
    {
        return array_map(static fn (array $i): array => [
            'productId' => $i['product_id'] === null ? null : (string) $i['product_id'],
            'sku' => $i['sku_snapshot'],
            'name' => $i['name_snapshot'],
            'unitPrice' => Money::fromDb($i['unit_price']),
            'quantity' => (int) $i['quantity'],
            'lineTotal' => Money::fromDb($i['line_total']),
        ], Db::all(
            'SELECT product_id, sku_snapshot, name_snapshot, unit_price, quantity, line_total
             FROM transaction_items WHERE transaction_id = ? ORDER BY id',
            [$transactionId]
        ));
    }

    /** One transaction with items and payments (receipt / details view). */
    public static function detail(int $transactionId): array
    {
        $rows = self::query('t.id = ?', [$transactionId], 1);
        if (!$rows) {
            throw AppError::notFound('This sale no longer exists.');
        }
        $row = $rows[0];
        $row['items'] = self::items($transactionId);
        return $row;
    }

    public static function idForReference(string $reference): ?int
    {
        $id = Db::value('SELECT id FROM transactions WHERE transaction_reference = ?', [$reference]);
        return $id === null ? null : (int) $id;
    }

    /**
     * Sales & Payments list. Filters: channel (pos|online), method (cash|gcash),
     * status (verified|pending|rejected|unpaid|void), from, to (YYYY-MM-DD), q, limit.
     */
    public static function list(array $filters): array
    {
        $where = [];
        $params = [];
        if (in_array($filters['channel'] ?? null, ['pos', 'online'], true)) {
            $where[] = 't.channel = ?';
            $params[] = $filters['channel'];
        }
        if ($from = Input::date($filters['from'] ?? null)) {
            $where[] = 't.created_at >= ?';
            $params[] = $from . ' 00:00:00';
        }
        if ($to = Input::date($filters['to'] ?? null)) {
            $where[] = 't.created_at < ?';
            $params[] = (new DateTimeImmutable($to))->modify('+1 day')->format('Y-m-d') . ' 00:00:00';
        }
        $q = is_string($filters['q'] ?? null) ? trim($filters['q']) : '';
        if ($q !== '') {
            $like = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], mb_substr($q, 0, 60)) . '%';
            $where[] = '(t.transaction_reference LIKE ? OR o.order_reference LIKE ? OR o.guest_name LIKE ? OR cu.full_name LIKE ?
                         OR EXISTS (SELECT 1 FROM payments px WHERE px.transaction_id = t.id AND px.reference_number LIKE ?))';
            array_push($params, $like, $like, $like, $like, $like);
        }
        $limit = min(Input::id($filters['limit'] ?? null) ?? 500, 2000);
        $rows = self::query($where ? implode(' AND ', $where) : '1 = 1', $params, $limit);

        $method = $filters['method'] ?? null;
        $status = $filters['status'] ?? null;
        return array_values(array_filter($rows, static function (array $r) use ($method, $status): bool {
            if (in_array($method, ['cash', 'gcash'], true) && ($r['payment']['method'] ?? null) !== $method) {
                return false;
            }
            if (in_array($status, ['verified', 'pending', 'rejected', 'unpaid', 'void'], true) && $r['paymentStatus'] !== $status) {
                return false;
            }
            return true;
        }));
    }

    private static function query(string $where, array $params, int $limit): array
    {
        $rows = Db::all(
            "SELECT t.id, t.transaction_reference, t.channel, t.subtotal, t.total, t.created_at,
                    o.id AS order_id, o.order_reference, o.status AS order_status, o.guest_name,
                    cu.full_name AS customer_name, ca.full_name AS cashier_name,
                    (SELECT COALESCE(SUM(quantity), 0) FROM transaction_items ti WHERE ti.transaction_id = t.id) AS item_count
             FROM transactions t
             LEFT JOIN orders o ON o.id = t.order_id
             LEFT JOIN customers c ON c.id = o.customer_id
             LEFT JOIN users cu ON cu.id = c.user_id
             LEFT JOIN users ca ON ca.id = t.cashier_user_id
             WHERE $where
             ORDER BY t.created_at DESC, t.id DESC LIMIT $limit",
            $params
        );
        $payments = OrderService::paymentsFor(array_map(static fn ($r) => (int) $r['id'], $rows));
        return array_map(static function (array $t) use ($payments): array {
            $attempts = $payments[(int) $t['id']] ?? [];
            [$main, $status] = OrderService::paymentSummary($attempts, $t['order_status']);
            $countsAsSale = $t['channel'] === 'pos' || $t['order_status'] === 'completed';
            return [
                'id' => (int) $t['id'],
                'reference' => $t['transaction_reference'],
                'channel' => $t['channel'],
                'subtotal' => Money::fromDb($t['subtotal']),
                'total' => Money::fromDb($t['total']),
                'createdAt' => $t['created_at'],
                'itemCount' => (int) $t['item_count'],
                'orderId' => $t['order_id'] === null ? null : (int) $t['order_id'],
                'orderReference' => $t['order_reference'],
                'orderStatus' => $t['order_status'],
                'customer' => $t['customer_name'] ?? $t['guest_name'] ?? ($t['channel'] === 'pos' ? 'Walk-in customer' : null),
                'cashier' => $t['cashier_name'],
                'payment' => $main,
                'payments' => $attempts,
                'paymentStatus' => $status,
                'countsAsSale' => $countsAsSale,
            ];
        }, $rows);
    }
}

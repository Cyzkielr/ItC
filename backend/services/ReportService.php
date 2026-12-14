<?php
/*
 * Reports and the admin dashboard. All periods use store time (Asia/Manila).
 *
 * Sales counted (approved rule): every POS transaction on its sale time, and
 * every online transaction whose order was completed, on its pickup
 * (completion) time. Pending, ready and cancelled online orders are not sales.
 * "Paid" amounts come from verified payments; a POS GCash sale that is still
 * waiting for verification is shown separately as "awaiting verification".
 */
declare(strict_types=1);

final class ReportService
{
    private const PERIODS = ['daily', 'weekly', 'monthly'];

    /** Sales report grouped by day, week (Mon-Sun) or month. */
    public static function sales(array $filters): array
    {
        $period = in_array($filters['period'] ?? null, self::PERIODS, true) ? $filters['period'] : 'daily';
        [$from, $to] = self::range($filters, $period);
        $sales = self::saleRows($from, $to);

        $buckets = [];
        foreach (self::bucketKeys($period, $from, $to) as $key => $label) {
            $buckets[$key] = ['period' => $key, 'label' => $label, 'pos' => 0, 'online' => 0, 'total' => 0,
                'posCount' => 0, 'onlineCount' => 0, 'transactions' => 0, 'cash' => 0, 'gcash' => 0, 'awaiting' => 0];
        }
        $totals = ['pos' => 0, 'online' => 0, 'total' => 0, 'posCount' => 0, 'onlineCount' => 0, 'transactions' => 0,
            'cash' => 0, 'gcash' => 0, 'awaiting' => 0, 'items' => 0];
        foreach ($sales as $sale) {
            $key = self::bucketKey($period, $sale['saleAt']);
            if (!isset($buckets[$key])) {
                continue;
            }
            foreach ([&$buckets[$key], &$totals] as &$target) {
                $target[$sale['channel']] += $sale['cents'];
                $target['total'] += $sale['cents'];
                $target[$sale['channel'] . 'Count']++;
                $target['transactions']++;
                if ($sale['paidMethod'] !== null) {
                    $target[$sale['paidMethod']] += $sale['cents'];
                } else {
                    $target['awaiting'] += $sale['cents'];
                }
            }
            unset($target);
        }

        // Products and categories sold in the period.
        $products = [];
        $categories = [];
        $ids = array_map(static fn ($s) => $s['id'], $sales);
        foreach (array_chunk($ids, 500) as $chunk) {
            $items = Db::all(
                'SELECT ti.product_id, ti.sku_snapshot, ti.name_snapshot, ti.quantity, ti.line_total,
                        c.name AS category_name
                 FROM transaction_items ti
                 LEFT JOIN products p ON p.id = ti.product_id
                 LEFT JOIN categories c ON c.id = p.category_id
                 WHERE ti.transaction_id IN (' . Db::marks(count($chunk)) . ')',
                $chunk
            );
            foreach ($items as $item) {
                $key = $item['product_id'] ?? ('sku:' . $item['sku_snapshot']);
                $products[$key] ??= ['name' => $item['name_snapshot'], 'sku' => $item['sku_snapshot'], 'quantity' => 0, 'total' => 0];
                $products[$key]['quantity'] += (int) $item['quantity'];
                $products[$key]['total'] += Money::toCents($item['line_total']);
                $category = $item['category_name'] ?? 'Deleted products';
                $categories[$category] ??= ['name' => $category, 'quantity' => 0, 'total' => 0];
                $categories[$category]['quantity'] += (int) $item['quantity'];
                $categories[$category]['total'] += Money::toCents($item['line_total']);
                $totals['items'] += (int) $item['quantity'];
            }
        }
        $byTotal = static fn ($a, $b) => $b['total'] <=> $a['total'] ?: strcmp($a['name'], $b['name']);
        usort($products, $byTotal);
        usort($categories, $byTotal);

        return [
            'period' => $period,
            'from' => $from,
            'to' => $to,
            'rows' => array_map([self::class, 'pesos'], array_values($buckets)),
            'totals' => self::pesos($totals),
            'products' => array_map([self::class, 'pesos'], $products),
            'categories' => array_map([self::class, 'pesos'], $categories),
        ];
    }

    /** Stock report: current levels plus movement totals in the period. */
    public static function inventory(array $filters): array
    {
        [$from, $to] = self::range($filters, 'daily');
        $levels = InventoryService::levels();
        $active = array_values(array_filter($levels, static fn ($l) => $l['active']));
        $value = 0;
        foreach ($active as $l) {
            $value += $l['onHand'] * Money::toCents($l['price']);
        }
        $movements = [];
        foreach (InventoryService::MOVEMENT_TYPES as $type) {
            $movements[$type] = ['type' => $type, 'count' => 0, 'quantityChange' => 0, 'reservedChange' => 0];
        }
        foreach (Db::all(
            'SELECT movement_type, COUNT(*) AS n, COALESCE(SUM(quantity_change), 0) AS q, COALESCE(SUM(reserved_change), 0) AS r
             FROM stock_movements WHERE created_at >= ? AND created_at < ? GROUP BY movement_type',
            [$from . ' 00:00:00', self::dayAfter($to)]
        ) as $row) {
            $movements[$row['movement_type']] = ['type' => $row['movement_type'], 'count' => (int) $row['n'],
                'quantityChange' => (int) $row['q'], 'reservedChange' => (int) $row['r']];
        }
        return [
            'from' => $from,
            'to' => $to,
            'summary' => [
                'products' => count($active),
                'lowStock' => count(array_filter($active, static fn ($l) => $l['lowStock'] && $l['available'] > 0)),
                'outOfStock' => count(array_filter($active, static fn ($l) => $l['available'] <= 0)),
                'unitsOnHand' => array_sum(array_column($active, 'onHand')),
                'unitsReserved' => array_sum(array_column($active, 'reserved')),
                // At current selling prices (demo prices where not yet set).
                'stockValue' => Money::toNumber($value),
            ],
            'levels' => $levels,
            'movements' => array_values($movements),
        ];
    }

    /** Transactions in the period (all channels, every payment state). */
    public static function transactions(array $filters): array
    {
        [$from, $to] = self::range($filters, 'daily');
        return ['from' => $from, 'to' => $to, 'rows' => SalesService::list(['from' => $from, 'to' => $to, 'limit' => 2000])];
    }

    /** Admin dashboard figures, all from the database. */
    public static function dashboard(): array
    {
        $today = (new DateTimeImmutable('now'))->format('Y-m-d');
        $weekStart = (new DateTimeImmutable($today))->modify('-6 days')->format('Y-m-d');
        $todaySales = self::sales(['period' => 'daily', 'from' => $today, 'to' => $today])['totals'];
        $week = self::sales(['period' => 'daily', 'from' => $weekStart, 'to' => $today]);

        $statusCounts = array_fill_keys(OrderService::STATUSES, 0);
        foreach (Db::all('SELECT status, COUNT(*) AS n FROM orders GROUP BY status') as $row) {
            $statusCounts[$row['status']] = (int) $row['n'];
        }
        $pendingGcash = (int) Db::value(
            "SELECT COUNT(*) FROM payments p JOIN transactions t ON t.id = p.transaction_id
             LEFT JOIN orders o ON o.id = t.order_id
             WHERE p.method = 'gcash' AND p.status = 'pending' AND (o.id IS NULL OR o.status <> 'cancelled')
               AND NOT EXISTS (SELECT 1 FROM payments v WHERE v.transaction_id = t.id AND v.status = 'verified')"
        );
        $levels = array_values(array_filter(InventoryService::levels(), static fn ($l) => $l['active']));
        $low = array_values(array_filter($levels, static fn ($l) => $l['lowStock']));
        usort($low, static fn ($a, $b) => $a['available'] <=> $b['available'] ?: strcmp($a['name'], $b['name']));

        return [
            'today' => $today,
            'sales' => $todaySales,
            'week' => $week['rows'],
            'orders' => [
                'byStatus' => $statusCounts,
                'active' => $statusCounts['pending'] + $statusCounts['confirmed'] + $statusCounts['ready'],
            ],
            'payments' => ['pendingGcash' => $pendingGcash],
            'products' => [
                'active' => count($levels),
                'categories' => (int) Db::value('SELECT COUNT(*) FROM categories'),
                'lowStock' => count($low),
                'outOfStock' => count(array_filter($levels, static fn ($l) => $l['available'] <= 0)),
                'lowList' => array_slice($low, 0, 6),
            ],
            'recentOrders' => OrderService::staffList(['limit' => 8]),
        ];
    }

    // ------------------------------------------------------------------ helpers

    /** Sales in [from, to] (dates, inclusive) with their sale time and paid method. */
    private static function saleRows(string $from, string $to): array
    {
        $start = $from . ' 00:00:00';
        $end = self::dayAfter($to);
        $rows = Db::all(
            "SELECT t.id, t.channel, t.total, t.created_at AS sale_at
             FROM transactions t WHERE t.channel = 'pos' AND t.created_at >= ? AND t.created_at < ?
             UNION ALL
             SELECT t.id, t.channel, t.total, h.created_at AS sale_at
             FROM transactions t
             JOIN orders o ON o.id = t.order_id AND o.status = 'completed'
             JOIN order_status_history h ON h.order_id = o.id AND h.new_status = 'completed'
             WHERE t.channel = 'online' AND h.created_at >= ? AND h.created_at < ?",
            [$start, $end, $start, $end]
        );
        $paid = [];
        $ids = array_map(static fn ($r) => (int) $r['id'], $rows);
        foreach (array_chunk($ids, 500) as $chunk) {
            foreach (Db::all("SELECT transaction_id, method FROM payments WHERE status = 'verified' AND transaction_id IN ("
                . Db::marks(count($chunk)) . ')', $chunk) as $p) {
                $paid[(int) $p['transaction_id']] = $p['method'];
            }
        }
        return array_map(static fn (array $r): array => [
            'id' => (int) $r['id'],
            'channel' => $r['channel'],
            'cents' => Money::toCents($r['total']),
            'saleAt' => (string) $r['sale_at'],
            'paidMethod' => $paid[(int) $r['id']] ?? null,
        ], $rows);
    }

    /** [from, to] as YYYY-MM-DD, defaulting to a sensible recent window, at most ~2 years. */
    private static function range(array $filters, string $period): array
    {
        $today = new DateTimeImmutable('today');
        $to = Input::date($filters['to'] ?? null) ?? $today->format('Y-m-d');
        $defaultFrom = match ($period) {
            'weekly' => (new DateTimeImmutable($to))->modify('monday this week')->modify('-7 weeks'),
            'monthly' => (new DateTimeImmutable($to))->modify('first day of this month')->modify('-5 months'),
            default => (new DateTimeImmutable($to))->modify('-13 days'),
        };
        $from = Input::date($filters['from'] ?? null) ?? $defaultFrom->format('Y-m-d');
        if ($from > $to) {
            throw AppError::validation(['from' => 'The start date must be on or before the end date.']);
        }
        if ((new DateTimeImmutable($from))->diff(new DateTimeImmutable($to))->days > 731) {
            throw AppError::validation(['from' => 'Choose a period of two years or less.']);
        }
        return [$from, $to];
    }

    private static function dayAfter(string $date): string
    {
        return (new DateTimeImmutable($date))->modify('+1 day')->format('Y-m-d') . ' 00:00:00';
    }

    private static function bucketKey(string $period, string $dateTime): string
    {
        $date = new DateTimeImmutable(substr($dateTime, 0, 10));
        return match ($period) {
            'weekly' => $date->modify('monday this week')->format('Y-m-d'),
            'monthly' => $date->format('Y-m'),
            default => $date->format('Y-m-d'),
        };
    }

    /** Every bucket in the range (so days without sales show 0), newest first. */
    private static function bucketKeys(string $period, string $from, string $to): array
    {
        $keys = [];
        $cursor = new DateTimeImmutable(self::bucketKey($period, $from) . ($period === 'monthly' ? '-01' : ''));
        $end = new DateTimeImmutable($to);
        $step = ['daily' => '+1 day', 'weekly' => '+1 week', 'monthly' => '+1 month'][$period];
        while ($cursor <= $end) {
            $key = $period === 'monthly' ? $cursor->format('Y-m') : $cursor->format('Y-m-d');
            $keys[$key] = match ($period) {
                'weekly' => 'Week of ' . $cursor->format('M j, Y'),
                'monthly' => $cursor->format('F Y'),
                default => $cursor->format('D, M j, Y'),
            };
            $cursor = $cursor->modify($step);
        }
        return array_reverse($keys, true);
    }

    /** Converts centavo fields of a report row to peso numbers. */
    private static function pesos(array $row): array
    {
        foreach (['pos', 'online', 'total', 'cash', 'gcash', 'awaiting'] as $key) {
            if (isset($row[$key]) && is_int($row[$key])) {
                $row[$key] = Money::toNumber($row[$key]);
            }
        }
        return $row;
    }
}

<?php
/*
 * Point of sale (counter sales by a cashier or admin).
 *
 * A POS sale has no order. In one transaction it:
 *   1. locks the inventory rows (ascending product id) and checks AVAILABLE
 *      stock (on hand minus units reserved for pickup orders, which the
 *      counter must not sell),
 *   2. records the transaction with item snapshots and database prices,
 *   3. deducts on-hand stock with one pos_sale movement per product,
 *   4. records the payment:
 *        cash  -> verified by the cashier (cash received at the counter);
 *        GCash -> verified now only if the cashier confirms they checked it in
 *                 the store's GCash and enters the reference number;
 *                 otherwise it stays pending until staff verify it.
 * The change for cash is calculated for the receipt only (not stored).
 */
declare(strict_types=1);

final class PosService
{
    /** Active products with stock, for the POS screen (hidden categories included). */
    public static function products(): array
    {
        $demo = ProductService::demoSkus();
        $rows = Db::all(
            'SELECT p.id, p.sku, p.name, p.unit, p.selling_price, p.image_path, c.slug AS category_slug,
                    COALESCE(i.quantity_on_hand, 0) AS on_hand, COALESCE(i.quantity_reserved, 0) AS reserved
             FROM products p
             JOIN categories c ON c.id = p.category_id
             LEFT JOIN inventory i ON i.product_id = p.id
             WHERE p.is_active = 1
             ORDER BY c.sort_order, p.name'
        );
        return array_map(static function (array $p) use ($demo): array {
            $available = (int) $p['on_hand'] - (int) $p['reserved'];
            return [
                'id' => (string) $p['id'],
                'sku' => $p['sku'],
                'name' => $p['name'],
                'unit' => $p['unit'],
                'price' => Money::fromDb($p['selling_price']),
                'demoPrice' => isset($demo[$p['sku']]),
                'categoryId' => $p['category_slug'],
                'image' => ProductService::imageUrl($p['image_path']),
                'available' => max(0, $available),
                'inStock' => $available > 0,
            ];
        }, $rows);
    }

    /**
     * Input: items [{productId, quantity}], paymentMethod cash|gcash,
     *        cashReceived (optional, cash), gcashReference + gcashVerified (GCash).
     */
    public static function sale(array $input, array $staff): array
    {
        $errors = [];
        $cart = Input::cart($input['items'] ?? null, $errors);
        $method = Input::choice($input, 'paymentMethod', $errors, ['cash', 'gcash'], 'Choose Cash or GCash.');
        $verifyNow = false;
        $reference = null;
        $receivedCents = null;
        if ($method === 'gcash') {
            $verifyNow = Input::bool($input, 'gcashVerified', $errors, false) === true;
            $reference = Input::gcashReference($input, 'gcashReference', $errors, $verifyNow) ?: null;
        } elseif ($method === 'cash' && ($input['cashReceived'] ?? '') !== '' && ($input['cashReceived'] ?? null) !== null) {
            $receivedCents = Input::money($input, 'cashReceived', $errors);
        }
        if ($errors) {
            throw AppError::validation($errors);
        }

        for ($try = 1; ; $try++) {
            try {
                $transactionId = Db::transaction(static function () use ($cart, $method, $verifyNow, $reference, $receivedCents, $staff): int {
                    $lines = OrderService::lockCart($cart, false);
                    $total = array_sum(array_column($lines, 'lineCents'));
                    if ($receivedCents !== null && $receivedCents < $total) {
                        throw AppError::validation(['cashReceived' => 'The cash received is less than the total of ' . Money::toDecimal($total) . '.']);
                    }
                    $now = Db::now();
                    $transactionId = Db::insert(
                        "INSERT INTO transactions (order_id, channel, transaction_reference, subtotal, total, cashier_user_id, created_at)
                         VALUES (NULL, 'pos', ?, ?, ?, ?, ?)",
                        [References::transaction(), Money::toDecimal($total), Money::toDecimal($total), $staff['id'], $now]
                    );
                    foreach ($lines as $line) {
                        OrderService::insertItem($transactionId, $line);
                        Db::run('UPDATE inventory SET quantity_on_hand = quantity_on_hand - ?, updated_at = ? WHERE product_id = ?',
                            [$line['quantity'], $now, $line['id']]);
                        Db::insert(
                            "INSERT INTO stock_movements (product_id, user_id, order_id, transaction_id, movement_type, quantity_change,
                                reserved_change, notes, created_at)
                             VALUES (?, ?, NULL, ?, 'pos_sale', ?, 0, 'POS sale', ?)",
                            [$line['id'], $staff['id'], $transactionId, -$line['quantity'], $now]
                        );
                    }
                    $verified = $method === 'cash' || $verifyNow;
                    Db::insert(
                        'INSERT INTO payments (transaction_id, method, amount, reference_number, status, verified_by, verified_at, created_at)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                        [$transactionId, $method, Money::toDecimal($total), $reference, $verified ? 'verified' : 'pending',
                            $verified ? $staff['id'] : null, $verified ? $now : null, $now]
                    );
                    return $transactionId;
                });
                break;
            } catch (PDOException $error) {
                if (Db::isDuplicate($error) && str_contains(strtolower($error->getMessage()), 'reference_number')
                    || Db::isDuplicate($error) && str_contains($error->getMessage(), 'uq_payments_reference')) {
                    throw AppError::conflict('DUPLICATE_REFERENCE',
                        'This GCash reference number is already recorded for another payment.', ['gcashReference' => 'Already used.']);
                }
                if ($try < 3 && Db::isDuplicate($error)) {
                    continue; // generated transaction reference collided: try a new one
                }
                throw $error;
            }
        }
        $receipt = SalesService::detail($transactionId);
        if ($receivedCents !== null) {
            $receipt['cashReceived'] = Money::toNumber($receivedCents);
            $receipt['change'] = Money::toNumber($receivedCents - Money::toCents($receipt['total']));
        }
        return $receipt;
    }
}

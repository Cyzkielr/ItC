<?php
/*
 * Payments: Cash and GCash only, always confirmed by a staff member
 * (cashier or admin). There is no GCash gateway and nothing is confirmed
 * automatically. The system never asks for or stores a GCash MPIN, OTP or
 * password; staff only record the GCash reference number after checking the
 * payment in the store's own GCash account.
 *
 *   review()   verify or reject one pending payment attempt
 *              (cash: "verified" = the staff member collected the cash;
 *               GCash: "verified" = the staff member saw it in the store's GCash).
 *   collect()  at the counter for an online order: records the payment the
 *              customer actually made (cash, or GCash with its reference), and
 *              can complete the pickup in the same transaction.
 *
 * Rules: the amount always equals the transaction total (no partial payments),
 * one verified payment per transaction (also enforced by a unique key), a
 * cancelled order cannot be paid, a GCash reference can be used only once.
 */
declare(strict_types=1);

final class PaymentService
{
    public static function review(array $input, array $staff): array
    {
        $errors = [];
        $paymentId = Input::id($input['paymentId'] ?? null);
        $decision = Input::choice($input, 'decision', $errors, ['verified', 'rejected'], 'Choose Verify or Reject.');
        if ($paymentId === null) {
            throw AppError::notFound('This payment no longer exists.');
        }
        if ($errors) {
            throw AppError::validation($errors);
        }
        $known = Db::one('SELECT p.transaction_id, t.order_id FROM payments p JOIN transactions t ON t.id = p.transaction_id WHERE p.id = ?',
            [$paymentId]);
        if ($known === null) {
            throw AppError::notFound('This payment no longer exists.');
        }

        $result = self::withReference(static function () use ($paymentId, $decision, $input, $staff, $known): int {
            return Db::transaction(static function () use ($paymentId, $decision, $input, $staff, $known): int {
                $orderStatus = null;
                if ($known['order_id'] !== null) {
                    $orderStatus = OrderService::lockOrder((int) $known['order_id'])['status'];
                }
                $transaction = self::lockTransaction((int) $known['transaction_id']);
                $attempts = self::lockAttempts($transaction['id']);
                $payment = $attempts[$paymentId] ?? null;
                if ($payment === null) {
                    throw AppError::notFound('This payment no longer exists.');
                }
                if ($payment['status'] !== 'pending') {
                    throw AppError::conflict('PAYMENT_ALREADY_REVIEWED', 'This payment was already ' . $payment['status'] . '. Refresh the list.');
                }
                $reference = $payment['reference_number'];
                if ($decision === 'verified') {
                    if ($orderStatus === 'cancelled') {
                        throw AppError::conflict('ORDER_CANCELLED', 'This order was cancelled, so it cannot be paid.');
                    }
                    if (Money::toCents($payment['amount']) !== Money::toCents($transaction['total'])) {
                        throw AppError::conflict('AMOUNT_MISMATCH', 'The payment amount does not match the transaction total.');
                    }
                    foreach ($attempts as $other) {
                        if ($other['status'] === 'verified') {
                            throw AppError::conflict('ALREADY_PAID', 'This sale already has a verified payment.');
                        }
                    }
                    if ($payment['method'] === 'gcash' && $reference === null) {
                        $errors = [];
                        $reference = Input::gcashReference($input, 'gcashReference', $errors, true);
                        if ($errors) {
                            throw AppError::validation($errors);
                        }
                    }
                }
                Db::run('UPDATE payments SET status = ?, reference_number = ?, verified_by = ?, verified_at = ? WHERE id = ?',
                    [$decision, $reference, $staff['id'], Db::now(), $paymentId]);
                return (int) $transaction['id'];
            });
        });
        return SalesService::detail($result);
    }

    /**
     * Counter payment for an online order. Input: orderId, method (cash|gcash),
     * gcashReference (GCash), complete (bool: also hand over the order now).
     */
    public static function collect(array $input, array $staff): array
    {
        $errors = [];
        $orderId = Input::id($input['orderId'] ?? null);
        $method = Input::choice($input, 'method', $errors, ['cash', 'gcash'], 'Choose Cash or GCash.');
        $reference = $method === 'gcash' ? Input::gcashReference($input, 'gcashReference', $errors, true) : null;
        $complete = Input::bool($input, 'complete', $errors, false);
        if ($orderId === null) {
            throw AppError::notFound('This order no longer exists.');
        }
        if ($errors) {
            throw AppError::validation($errors);
        }

        self::withReference(static function () use ($orderId, $method, $reference, $complete, $staff): void {
            Db::transaction(static function () use ($orderId, $method, $reference, $complete, $staff): void {
                $order = OrderService::lockOrder($orderId);
                if (!in_array($order['status'], OrderService::ACTIVE, true)) {
                    throw AppError::conflict('ORDER_NOT_PAYABLE', 'This order is already ' . $order['status'] . '.');
                }
                $transactionId = (int) Db::value('SELECT id FROM transactions WHERE order_id = ?', [$orderId]);
                $transaction = self::lockTransaction($transactionId);
                $attempts = self::lockAttempts($transactionId);
                foreach ($attempts as $p) {
                    if ($p['status'] === 'verified') {
                        throw AppError::conflict('ALREADY_PAID', 'This order is already paid.');
                    }
                }
                $now = Db::now();
                $match = null;
                foreach ($attempts as $p) {
                    if ($p['status'] === 'pending' && $p['method'] === $method
                        && ($p['reference_number'] === null || $p['reference_number'] === $reference)) {
                        $match = $p;
                    }
                }
                if ($match !== null) {
                    Db::run("UPDATE payments SET status = 'verified', reference_number = ?, verified_by = ?, verified_at = ? WHERE id = ?",
                        [$reference, $staff['id'], $now, $match['id']]);
                } else {
                    // The customer paid with the other method: record what was actually received.
                    Db::insert(
                        "INSERT INTO payments (transaction_id, method, amount, reference_number, status, verified_by, verified_at, created_at)
                         VALUES (?, ?, ?, ?, 'verified', ?, ?, ?)",
                        [$transactionId, $method, Money::toDecimal(Money::toCents($transaction['total'])), $reference,
                            $staff['id'], $now, $now]
                    );
                }
                // Other unpaid attempts were not used: mark them rejected by the same staff member.
                foreach ($attempts as $p) {
                    if ($p['status'] === 'pending' && ($match === null || $p['id'] !== $match['id'])) {
                        Db::run("UPDATE payments SET status = 'rejected', verified_by = ?, verified_at = ? WHERE id = ?",
                            [$staff['id'], $now, $p['id']]);
                    }
                }
                if ($complete) {
                    OrderService::completeLocked($orderId, $staff, $order);
                }
            });
        });
        return OrderService::staffView($orderId);
    }

    private static function lockTransaction(int $transactionId): array
    {
        $row = Db::one('SELECT id, total, channel, order_id FROM transactions WHERE id = ?' . Db::forUpdate(), [$transactionId]);
        if ($row === null) {
            throw AppError::notFound('This sale no longer exists.');
        }
        $row['id'] = (int) $row['id'];
        return $row;
    }

    /** All payment attempts of a transaction, locked, keyed by id. */
    private static function lockAttempts(int $transactionId): array
    {
        $out = [];
        foreach (Db::all('SELECT id, method, amount, reference_number, status FROM payments WHERE transaction_id = ? ORDER BY id'
            . Db::forUpdate(), [$transactionId]) as $row) {
            $row['id'] = (int) $row['id'];
            $out[$row['id']] = $row;
        }
        return $out;
    }

    /** Turns a duplicate GCash reference (unique key) into a clear message. */
    private static function withReference(callable $work)
    {
        try {
            return $work();
        } catch (PDOException $error) {
            if (Db::isDuplicate($error) && preg_match('/verified_transaction_id|one_verified/', $error->getMessage())) {
                throw AppError::conflict('ALREADY_PAID', 'This sale already has a verified payment.');
            }
            if (Db::isDuplicate($error)) {
                throw AppError::conflict('DUPLICATE_REFERENCE',
                    'This GCash reference number is already recorded for another payment. Check the number in the store\'s GCash history.',
                    ['gcashReference' => 'Already used.']);
            }
            throw $error;
        }
    }
}

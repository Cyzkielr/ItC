<?php
/*
 * Customer accounts: the signed-in customer's own profile and orders, and the
 * admin list of registered customers. Guests are not customers: their name
 * and phone are kept on the order itself (orders.guest_name / guest_phone).
 */
declare(strict_types=1);

final class CustomerService
{
    public static function profile(array $user): array
    {
        return [
            'name' => $user['name'],
            'email' => $user['email'],
            'phone' => $user['phone'],
        ];
    }

    /** Updates name and mobile number (email is the sign-in and stays as is). */
    public static function updateProfile(array $user, array $input): array
    {
        $errors = [];
        $name = Input::text($input, 'name', $errors, 150, 2);
        $phone = Input::phone($input, 'phone', $errors);
        if ($errors) {
            throw AppError::validation($errors);
        }
        Db::transaction(static function () use ($user, $name, $phone): void {
            Db::run('UPDATE users SET full_name = ?, updated_at = ? WHERE id = ?', [$name, Db::now(), $user['id']]);
            Db::run('UPDATE customers SET phone = ? WHERE id = ?', [$phone, $user['customerId']]);
        });
        return ['name' => $name, 'email' => $user['email'], 'phone' => $phone];
    }

    /** Registered customers with order counts (admin). */
    public static function adminList(): array
    {
        $rows = Db::all(
            "SELECT c.id, c.phone, c.created_at, u.full_name, u.email, u.is_active,
                    (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id) AS orders,
                    (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id AND o.status IN ('pending', 'confirmed', 'ready')) AS open_orders,
                    (SELECT COALESCE(SUM(t.total), 0) FROM orders o JOIN transactions t ON t.order_id = o.id
                       WHERE o.customer_id = c.id AND o.status = 'completed') AS spent,
                    (SELECT MAX(o.created_at) FROM orders o WHERE o.customer_id = c.id) AS last_order
             FROM customers c JOIN users u ON u.id = c.user_id
             ORDER BY u.full_name"
        );
        return array_map(static fn (array $c): array => [
            'id' => (int) $c['id'],
            'name' => $c['full_name'],
            'email' => $c['email'],
            'phone' => $c['phone'],
            'active' => (int) $c['is_active'] === 1,
            'orders' => (int) $c['orders'],
            'openOrders' => (int) $c['open_orders'],
            'spent' => Money::fromDb($c['spent']),
            'lastOrderAt' => $c['last_order'],
            'createdAt' => $c['created_at'],
        ], $rows);
    }

    public static function adminDetail(int $customerId): array
    {
        foreach (self::adminList() as $customer) {
            if ($customer['id'] === $customerId) {
                $customer['orderHistory'] = array_map(
                    static fn ($r) => OrderService::staffView((int) $r['id']),
                    Db::all('SELECT id FROM orders WHERE customer_id = ? ORDER BY created_at DESC, id DESC LIMIT 100', [$customerId])
                );
                return $customer;
            }
        }
        throw AppError::notFound('This customer no longer exists.');
    }
}

<?php
/*
 * User accounts (Admin > Users, administrators only).
 *  - Lists staff and customer accounts.
 *  - Creates staff accounts (cashier or admin) with a temporary password that
 *    the admin types and hands over; only its hash is stored.
 *  - Activates/deactivates accounts (never deletes: audit rows keep their actor).
 *  - Sets a new password for an account.
 * An admin cannot deactivate or demote their own account, and the last active
 * admin cannot be deactivated or demoted, so the store is never locked out.
 */
declare(strict_types=1);

final class UserService
{
    public static function list(): array
    {
        $rows = Db::all(
            "SELECT u.id, u.full_name, u.email, u.role, u.is_active, u.created_at, c.id AS customer_id, c.phone,
                    (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id) AS orders
             FROM users u LEFT JOIN customers c ON c.user_id = u.id
             ORDER BY CASE u.role WHEN 'admin' THEN 0 WHEN 'cashier' THEN 1 ELSE 2 END, u.full_name"
        );
        return array_map(static fn (array $u): array => [
            'id' => (int) $u['id'],
            'name' => $u['full_name'],
            'email' => $u['email'],
            'role' => $u['role'],
            'active' => (int) $u['is_active'] === 1,
            'createdAt' => $u['created_at'],
            'customerId' => $u['customer_id'] === null ? null : (int) $u['customer_id'],
            'phone' => $u['phone'],
            'orders' => (int) $u['orders'],
        ], $rows);
    }

    public static function createStaff(array $input): array
    {
        $errors = [];
        $name = Input::text($input, 'name', $errors, 150, 2);
        $email = Input::email($input, 'email', $errors);
        $role = Input::choice($input, 'role', $errors, ['cashier', 'admin'], 'Choose a staff role.');
        $password = Input::password($input, 'password', $errors);
        if ($errors) {
            throw AppError::validation($errors);
        }
        try {
            Db::insert('INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, ?)',
                [$name, $email, password_hash($password, PASSWORD_DEFAULT), $role]);
        } catch (PDOException $error) {
            if (Db::isDuplicate($error)) {
                throw AppError::conflict('EMAIL_TAKEN', 'An account with this email already exists.', ['email' => 'Already used.']);
            }
            throw $error;
        }
        return self::list();
    }

    public static function setActive(int $userId, bool $active, array $admin): array
    {
        if ($userId === $admin['id'] && !$active) {
            throw AppError::conflict('OWN_ACCOUNT', 'You cannot deactivate your own account.');
        }
        Db::transaction(static function () use ($userId, $active): void {
            $user = Db::one('SELECT id, role, is_active FROM users WHERE id = ?' . Db::forUpdate(), [$userId]);
            if ($user === null) {
                throw AppError::notFound('This account no longer exists.');
            }
            if (!$active && $user['role'] === 'admin') {
                self::requireAnotherAdmin($userId);
            }
            Db::run('UPDATE users SET is_active = ?, updated_at = ? WHERE id = ?', [$active ? 1 : 0, Db::now(), $userId]);
        });
        return self::list();
    }

    public static function setRole(int $userId, $role, array $admin): array
    {
        $errors = [];
        $role = Input::choice(['role' => $role], 'role', $errors, ['cashier', 'admin'], 'Choose a staff role.');
        if ($errors) {
            throw AppError::validation($errors);
        }
        if ($userId === $admin['id']) {
            throw AppError::conflict('OWN_ACCOUNT', 'You cannot change your own role.');
        }
        Db::transaction(static function () use ($userId, $role): void {
            $user = Db::one('SELECT id, role FROM users WHERE id = ?' . Db::forUpdate(), [$userId]);
            if ($user === null) {
                throw AppError::notFound('This account no longer exists.');
            }
            if ($user['role'] === 'customer') {
                throw AppError::conflict('CUSTOMER_ACCOUNT', 'Customer accounts cannot be given staff roles. Create a staff account instead.');
            }
            if ($user['role'] === 'admin' && $role !== 'admin') {
                self::requireAnotherAdmin($userId);
            }
            Db::run('UPDATE users SET role = ?, updated_at = ? WHERE id = ?', [$role, Db::now(), $userId]);
        });
        return self::list();
    }

    public static function setPassword(int $userId, array $input): void
    {
        $errors = [];
        $password = Input::password($input, 'password', $errors);
        if ($errors) {
            throw AppError::validation($errors);
        }
        if (Db::run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?',
            [password_hash($password, PASSWORD_DEFAULT), Db::now(), $userId]) === 0) {
            throw AppError::notFound('This account no longer exists.');
        }
    }

    private static function requireAnotherAdmin(int $userId): void
    {
        // Locks every active admin row, so two admins cannot remove each other at the same moment.
        $admins = Db::all("SELECT id FROM users WHERE role = 'admin' AND is_active = 1 ORDER BY id" . Db::forUpdate());
        $others = count(array_filter($admins, static fn ($a) => (int) $a['id'] !== $userId));
        if ($others === 0) {
            throw AppError::conflict('LAST_ADMIN', 'This is the only active admin account. Add another admin first.');
        }
    }
}

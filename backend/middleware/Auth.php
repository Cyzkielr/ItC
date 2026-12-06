<?php
/*
 * Sessions, sign-in, CSRF protection and role checks.
 * Every state-changing request must send the session's CSRF token in the
 * X-CSRF-Token header. Roles are re-read from the database on each request,
 * so a deactivated or demoted user loses access immediately.
 */
declare(strict_types=1);

final class Auth
{
    private const MAX_FAILED_LOGINS = 5;
    private const LOCK_SECONDS = 60;

    public static function startSession(): void
    {
        if (session_status() === PHP_SESSION_ACTIVE) {
            return;
        }
        $https = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
        ini_set('session.use_strict_mode', '1');
        ini_set('session.use_only_cookies', '1');
        session_name(app_config()['session_name']);
        session_set_cookie_params([
            'lifetime' => 0,
            'path' => '/',
            'secure' => $https,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        session_start();
        if (empty($_SESSION['csrf'])) {
            $_SESSION['csrf'] = bin2hex(random_bytes(32));
        }
    }

    public static function csrfToken(): string
    {
        self::startSession();
        return $_SESSION['csrf'];
    }

    public static function requireCsrf(): void
    {
        self::startSession();
        $sent = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
        if (!is_string($sent) || $sent === '' || !hash_equals($_SESSION['csrf'], $sent)) {
            Http::error(403, 'CSRF_FAILED', 'Your session has expired. Reload the page and try again.');
        }
    }

    /** The signed-in, still-active user, or null. */
    public static function user(): ?array
    {
        self::startSession();
        $id = $_SESSION['user_id'] ?? null;
        if (!is_int($id)) {
            return null;
        }
        $statement = db()->prepare('SELECT id, full_name, email, role, is_active FROM users WHERE id = ?');
        $statement->execute([$id]);
        $row = $statement->fetch();
        if (!$row || (int) $row['is_active'] !== 1) {
            unset($_SESSION['user_id']);
            return null;
        }
        return [
            'id' => (int) $row['id'],
            'name' => $row['full_name'],
            'email' => $row['email'],
            'role' => $row['role'],
        ];
    }

    public static function requireAdmin(): array
    {
        $user = self::user();
        if ($user === null) {
            Http::error(401, 'NOT_SIGNED_IN', 'Please sign in with an administrator account.');
        }
        if ($user['role'] !== 'admin') {
            Http::error(403, 'FORBIDDEN', 'Only administrators can do this.');
        }
        return $user;
    }

    public static function login(string $email, string $password): array
    {
        self::startSession();
        $lockedUntil = $_SESSION['login_locked_until'] ?? 0;
        if ($lockedUntil > time()) {
            Http::error(429, 'TOO_MANY_ATTEMPTS', 'Too many failed attempts. Wait a minute and try again.');
        }

        $statement = db()->prepare('SELECT id, password_hash, is_active FROM users WHERE email = ?');
        $statement->execute([$email]);
        $row = $statement->fetch();

        // Always run password_verify so response time does not reveal which emails exist.
        $hash = $row['password_hash'] ?? '$2y$10$Df/BvBaM9zc.pHNQHnaWpuqf1us59VeuRQ.yVGys.xENk4lXTu/.K';
        $valid = password_verify($password, $hash) && $row && (int) $row['is_active'] === 1;

        if (!$valid) {
            $_SESSION['login_failures'] = ($_SESSION['login_failures'] ?? 0) + 1;
            if ($_SESSION['login_failures'] >= self::MAX_FAILED_LOGINS) {
                $_SESSION['login_failures'] = 0;
                $_SESSION['login_locked_until'] = time() + self::LOCK_SECONDS;
            }
            Http::error(401, 'INVALID_LOGIN', 'The email or password is incorrect.');
        }

        session_regenerate_id(true);
        $_SESSION['user_id'] = (int) $row['id'];
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        unset($_SESSION['login_failures'], $_SESSION['login_locked_until']);
        return self::user();
    }

    public static function logout(): void
    {
        self::startSession();
        $_SESSION = [];
        session_regenerate_id(true);
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
    }
}

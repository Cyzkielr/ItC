<?php
/*
 * Sessions, sign-in, registration, CSRF protection and role checks.
 *
 * - Every state-changing request must send the session's CSRF token in the
 *   X-CSRF-Token header (Auth::requireCsrf()).
 * - The user's role and active flag are re-read from the database on every
 *   request, so a deactivated or demoted account loses access immediately.
 * - Failed sign-ins are limited per email and per IP address (file-based
 *   counters, see RateLimit) as well as per session.
 * - Sessions end after a period without requests (config: session_idle_seconds).
 *
 * Roles: admin (everything), cashier (POS, orders, payments, inventory),
 * customer (own account and orders).
 */
declare(strict_types=1);

final class Auth
{
    private const SESSION_FAILURES = 5;
    private const SESSION_LOCK_SECONDS = 60;
    private const DUMMY_HASH = '$2y$10$Df/BvBaM9zc.pHNQHnaWpuqf1us59VeuRQ.yVGys.xENk4lXTu/.K';

    public const STAFF = ['admin', 'cashier'];

    private static ?array $cachedUser = null;
    private static bool $userLoaded = false;

    public static function startSession(): void
    {
        if (session_status() === PHP_SESSION_ACTIVE) {
            return;
        }
        $https = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
        ini_set('session.use_strict_mode', '1');
        ini_set('session.use_only_cookies', '1');
        ini_set('session.gc_maxlifetime', (string) max(app_config()['session_idle_seconds']));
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
        if (self::$userLoaded) {
            return self::$cachedUser;
        }
        self::startSession();
        self::$userLoaded = true;
        $id = $_SESSION['user_id'] ?? null;
        if (!is_int($id)) {
            return self::$cachedUser = null;
        }
        $row = Db::one(
            'SELECT u.id, u.full_name, u.email, u.role, u.is_active, c.id AS customer_id, c.phone
             FROM users u LEFT JOIN customers c ON c.user_id = u.id WHERE u.id = ?',
            [$id]
        );
        $idle = app_config()['session_idle_seconds'][$row['role'] ?? 'customer'] ?? 3600;
        $lastSeen = $_SESSION['last_seen'] ?? 0;
        if (!$row || (int) $row['is_active'] !== 1 || !is_int($lastSeen) || $lastSeen < time() - $idle) {
            unset($_SESSION['user_id'], $_SESSION['last_seen']);
            return self::$cachedUser = null;
        }
        $_SESSION['last_seen'] = time();
        return self::$cachedUser = [
            'id' => (int) $row['id'],
            'name' => $row['full_name'],
            'email' => $row['email'],
            'role' => $row['role'],
            'customerId' => $row['customer_id'] === null ? null : (int) $row['customer_id'],
            'phone' => $row['phone'],
        ];
    }

    /** The public view of a user (no ids the browser does not need). */
    public static function publicUser(?array $user): ?array
    {
        if ($user === null) {
            return null;
        }
        return [
            'name' => $user['name'],
            'email' => $user['email'],
            'role' => $user['role'],
            'phone' => $user['role'] === 'customer' ? $user['phone'] : null,
        ];
    }

    /** Requires a signed-in user with one of the given roles. */
    public static function requireRole(string ...$roles): array
    {
        $user = self::user();
        if ($user === null) {
            Http::error(401, 'NOT_SIGNED_IN', 'Please sign in first.');
        }
        if (!in_array($user['role'], $roles, true)) {
            Http::error(403, 'FORBIDDEN', 'Your account is not allowed to do this.');
        }
        return $user;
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

    /** Cashier or admin. */
    public static function requireStaff(): array
    {
        return self::requireRole(...self::STAFF);
    }

    public static function isStaff(?array $user): bool
    {
        return $user !== null && in_array($user['role'], self::STAFF, true);
    }

    public static function login(string $email, string $password): array
    {
        self::startSession();
        $email = mb_strtolower(trim($email));
        [$emailLimit, $emailWindow] = app_config()['limits']['login_per_email'];
        [$ipLimit, $ipWindow] = app_config()['limits']['login_per_ip'];
        $lockedUntil = $_SESSION['login_locked_until'] ?? 0;
        if ($lockedUntil > time()
            || RateLimit::tooMany('login-email', $email, $emailLimit, $emailWindow)
            || RateLimit::tooMany('login-ip', RateLimit::ip(), $ipLimit, $ipWindow)) {
            Http::error(429, 'TOO_MANY_ATTEMPTS', 'Too many failed attempts. Wait a few minutes and try again.');
        }

        $row = Db::one('SELECT id, password_hash, is_active FROM users WHERE email = ?', [$email]);

        // Always run password_verify so response time does not reveal which emails exist.
        $hash = $row['password_hash'] ?? self::DUMMY_HASH;
        $valid = password_verify($password, $hash) && $row && (int) $row['is_active'] === 1;

        if (!$valid) {
            RateLimit::hit('login-email', $email, $emailWindow);
            RateLimit::hit('login-ip', RateLimit::ip(), $ipWindow);
            $_SESSION['login_failures'] = ($_SESSION['login_failures'] ?? 0) + 1;
            if ($_SESSION['login_failures'] >= self::SESSION_FAILURES) {
                $_SESSION['login_failures'] = 0;
                $_SESSION['login_locked_until'] = time() + self::SESSION_LOCK_SECONDS;
            }
            Http::error(401, 'INVALID_LOGIN', 'The email or password is incorrect.');
        }

        if (password_needs_rehash($hash, PASSWORD_DEFAULT)) {
            Db::run('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash($password, PASSWORD_DEFAULT), $row['id']]);
        }
        RateLimit::clear('login-email', $email);
        self::startUserSession((int) $row['id']);
        return self::user();
    }

    /** Creates a customer account (users + customers rows) and signs it in. */
    public static function register(array $input): array
    {
        self::startSession();
        [$limit, $window] = app_config()['limits']['register_per_ip'];
        if (RateLimit::tooMany('register-ip', RateLimit::ip(), $limit, $window)) {
            throw new AppError(429, 'TOO_MANY_ATTEMPTS', 'Too many new accounts from this connection. Try again later.');
        }
        $errors = [];
        $name = Input::text($input, 'name', $errors, 150, 2);
        $email = Input::email($input, 'email', $errors);
        $phone = Input::phone($input, 'phone', $errors);
        $password = Input::password($input, 'password', $errors);
        if ($errors) {
            throw AppError::validation($errors);
        }
        $hash = password_hash($password, PASSWORD_DEFAULT);
        try {
            $userId = Db::transaction(static function () use ($name, $email, $phone, $hash): int {
                $id = Db::insert(
                    "INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, 'customer')",
                    [$name, $email, $hash]
                );
                Db::insert('INSERT INTO customers (user_id, phone) VALUES (?, ?)', [$id, $phone]);
                return $id;
            });
        } catch (PDOException $error) {
            if (Db::isDuplicate($error)) {
                throw AppError::conflict('EMAIL_TAKEN', 'An account with this email already exists. Sign in instead.',
                    ['email' => 'Already registered.']);
            }
            throw $error;
        }
        RateLimit::hit('register-ip', RateLimit::ip(), $window);
        self::startUserSession($userId);
        return self::user();
    }

    public static function changePassword(array $user, array $input): void
    {
        $errors = [];
        $current = $input['currentPassword'] ?? '';
        $new = Input::password($input, 'newPassword', $errors);
        $hash = (string) Db::value('SELECT password_hash FROM users WHERE id = ?', [$user['id']]);
        if (!is_string($current) || !password_verify($current, $hash)) {
            $errors['currentPassword'] = 'Your current password is incorrect.';
        }
        if ($errors) {
            throw AppError::validation($errors);
        }
        Db::run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?',
            [password_hash($new, PASSWORD_DEFAULT), Db::now(), $user['id']]);
        session_regenerate_id(true);
    }

    public static function logout(): void
    {
        self::startSession();
        $_SESSION = [];
        session_regenerate_id(true);
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        self::$cachedUser = null;
        self::$userLoaded = true;
    }

    private static function startUserSession(int $userId): void
    {
        session_regenerate_id(true);
        $_SESSION['user_id'] = $userId;
        $_SESSION['last_seen'] = time();
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        unset($_SESSION['login_failures'], $_SESSION['login_locked_until']);
        self::$userLoaded = false;
    }
}

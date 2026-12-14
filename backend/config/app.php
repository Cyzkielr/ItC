<?php
/*
 * Application settings. No secrets here.
 * Database credentials come from environment variables, or from
 * config/database.php (copy database.example.php; that file is git-ignored).
 */
declare(strict_types=1);

function app_config(): array
{
    static $config = null;
    if ($config !== null) {
        return $config;
    }

    $local = is_file(__DIR__ . '/database.php') ? require __DIR__ . '/database.php' : [];
    $env = static function (string $name, $fallback) {
        $value = getenv($name);
        return $value === false ? $fallback : $value;
    };

    $config = [
        'db' => [
            'dsn' => $env('DB_DSN', $local['dsn'] ?? 'mysql:host=localhost;dbname=sari_sari_store;charset=utf8mb4'),
            'user' => $env('DB_USER', $local['user'] ?? 'root'),
            'password' => $env('DB_PASS', $local['password'] ?? ''),
        ],
        'session_name' => 'janet_store_session',
        // Every date and report uses store time. MySQL sessions are set to +08:00 (no DST in the Philippines).
        'timezone' => 'Asia/Manila',
        'db_utc_offset' => '+08:00',
        // Signed-in sessions end after this many seconds without a request.
        'session_idle_seconds' => [
            'admin' => 4 * 3600,
            'cashier' => 12 * 3600,
            'customer' => 7 * 24 * 3600,
        ],
        // Private files (rate-limit counters). Outside public/, blocked by .htaccess.
        'storage' => $env('APP_STORAGE', $local['storage'] ?? APP_ROOT . '/storage'),
        'ratelimit_salt' => $env('RATELIMIT_SALT', $local['ratelimit_salt'] ?? 'janet-store'),
        // Abuse limits (security defaults, not business rules; change them here).
        'limits' => [
            'login_per_email' => [5, 900],        // 5 failed sign-ins per email per 15 min
            'login_per_ip' => [20, 900],          // 20 failed sign-ins per IP per 15 min
            'register_per_ip' => [10, 3600],      // 10 new accounts per IP per hour
            'orders_per_ip' => [10, 3600],        // 10 online orders per IP per hour
            'active_orders_per_phone' => 3,       // unpaid, not yet picked up orders per mobile number
            'lookup_per_ip' => [60, 600],         // order lookups per IP per 10 min
        ],

        'uploads' => [
            // Matches the existing git-ignored upload folder.
            'dir' => PUBLIC_ROOT . '/assets/images/uploads',
            'url' => 'assets/images/uploads',
            'max_bytes' => 2 * 1024 * 1024,
        ],
        // Name prefixes for generated codes.
        'references' => [
            'order' => 'ORD',
            'transaction' => 'TXN',
            'sku' => 'JS',
        ],
    ];
    // Optional overrides (JSON), e.g. for automated tests: APP_LIMITS='{"orders_per_ip":[1000,3600]}'
    $limits = json_decode((string) $env('APP_LIMITS', ''), true);
    if (is_array($limits)) {
        $config['limits'] = array_replace($config['limits'], array_intersect_key($limits, $config['limits']));
    }
    return $config;
}

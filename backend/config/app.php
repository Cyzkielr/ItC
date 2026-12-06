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
        'uploads' => [
            // Matches the existing git-ignored upload folder.
            'dir' => PUBLIC_ROOT . '/assets/images/uploads',
            'url' => 'assets/images/uploads',
            'max_bytes' => 2 * 1024 * 1024,
        ],
    ];
    return $config;
}

<?php
/* PDO connection factory: one connection per request, exceptions on errors, real prepared statements. */
declare(strict_types=1);

require_once __DIR__ . '/app.php';

function db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $config = app_config()['db'];
    $options = [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ];
    $isMysql = str_starts_with($config['dsn'], 'mysql:');
    if ($isMysql && defined('PDO::MYSQL_ATTR_FOUND_ROWS')) {
        // rowCount() = rows matched, so an UPDATE that writes the same value still counts.
        $options[PDO::MYSQL_ATTR_FOUND_ROWS] = true;
    }

    try {
        $pdo = new PDO($config['dsn'], $config['user'], $config['password'], $options);
    } catch (PDOException $error) {
        error_log('[janet-store] Database connection failed: ' . $error->getMessage());
        Http::error(503, 'DATABASE_UNAVAILABLE', 'The store database is not available right now.');
    }
    if ($isMysql) {
        // Store time for CURRENT_TIMESTAMP defaults and TIMESTAMP columns.
        $pdo->exec("SET time_zone = '" . app_config()['db_utc_offset'] . "'");
        // Every stock/payment decision uses a locking read (SELECT ... FOR UPDATE), which always sees
        // the latest committed rows. READ COMMITTED avoids InnoDB gap locks, so concurrent orders
        // deadlock far less often (Db::transaction() still retries a deadlock).
        $pdo->exec('SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED');
    }
    if (str_starts_with($config['dsn'], 'sqlite:')) {
        // Local test stand-in only: enforce foreign keys and wait for the write lock.
        $pdo->exec('PRAGMA foreign_keys = ON');
        $pdo->exec('PRAGMA busy_timeout = 10000');
    }
    return $pdo;
}

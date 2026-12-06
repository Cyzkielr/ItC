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
    if (str_starts_with($config['dsn'], 'sqlite:')) {
        $pdo->exec('PRAGMA foreign_keys = ON');
    }
    return $pdo;
}

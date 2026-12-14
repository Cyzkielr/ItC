<?php
/*
 * Database helpers used by every service that writes.
 *
 * Db::transaction(fn)  runs fn inside one transaction:
 *   - MySQL/MariaDB: START TRANSACTION; rows are locked with SELECT ... FOR UPDATE
 *     (Db::forUpdate()), always in the same order: orders -> transactions ->
 *     payments -> inventory (ascending product id). A deadlock or lock-wait
 *     timeout rolls back and retries the whole function (up to 3 times).
 *   - SQLite (local tests only): BEGIN IMMEDIATE takes the database write lock,
 *     so concurrent writers run one after another. FOR UPDATE is not used there.
 *   Any exception rolls everything back, so nothing is ever half-written.
 */
declare(strict_types=1);

final class Db
{
    private const RETRIES = 3;

    public static function isSqlite(): bool
    {
        return db()->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite';
    }

    /** ' FOR UPDATE' on MySQL/MariaDB; '' on SQLite (BEGIN IMMEDIATE already locks). */
    public static function forUpdate(): string
    {
        return self::isSqlite() ? '' : ' FOR UPDATE';
    }

    /** Store time (Asia/Manila) as 'Y-m-d H:i:s', the format every timestamp column uses. */
    public static function now(): string
    {
        return (new DateTimeImmutable('now', new DateTimeZone(app_config()['timezone'])))->format('Y-m-d H:i:s');
    }

    /** '?, ?, ?' for an IN (...) list. */
    public static function marks(int $count): string
    {
        return implode(', ', array_fill(0, max(1, $count), '?'));
    }

    public static function all(string $sql, array $params = []): array
    {
        $statement = db()->prepare($sql);
        $statement->execute($params);
        return $statement->fetchAll();
    }

    public static function one(string $sql, array $params = []): ?array
    {
        $statement = db()->prepare($sql);
        $statement->execute($params);
        $row = $statement->fetch();
        return $row === false ? null : $row;
    }

    public static function value(string $sql, array $params = [])
    {
        $statement = db()->prepare($sql);
        $statement->execute($params);
        $value = $statement->fetchColumn();
        return $value === false ? null : $value;
    }

    /** Runs an INSERT/UPDATE/DELETE and returns the number of affected rows. */
    public static function run(string $sql, array $params = []): int
    {
        $statement = db()->prepare($sql);
        $statement->execute($params);
        return $statement->rowCount();
    }

    public static function insert(string $sql, array $params = []): int
    {
        self::run($sql, $params);
        return (int) db()->lastInsertId();
    }

    /** True for a unique-key (duplicate) violation. */
    public static function isDuplicate(PDOException $error): bool
    {
        $info = $error->errorInfo ?? [];
        if (self::isSqlite()) {
            return str_contains($error->getMessage(), 'UNIQUE constraint failed');
        }
        return ($info[1] ?? null) === 1062;
    }

    private static function isRetryable(PDOException $error): bool
    {
        $code = $error->errorInfo[1] ?? null;
        return $code === 1213 || $code === 1205; // deadlock, lock wait timeout
    }

    /**
     * Runs $work inside a transaction and returns its result.
     * Never call it while another transaction is open.
     */
    public static function transaction(callable $work)
    {
        $pdo = db();
        $sqlite = self::isSqlite();
        for ($attempt = 1; ; $attempt++) {
            if ($sqlite) {
                $pdo->exec('BEGIN IMMEDIATE');
            } else {
                $pdo->beginTransaction();
            }
            try {
                $result = $work();
                $sqlite ? $pdo->exec('COMMIT') : $pdo->commit();
                return $result;
            } catch (Throwable $error) {
                try {
                    if ($sqlite) {
                        $pdo->exec('ROLLBACK');
                    } elseif ($pdo->inTransaction()) {
                        $pdo->rollBack();
                    }
                } catch (Throwable $ignored) {
                    // the server may already have rolled back (deadlock)
                }
                if ($error instanceof PDOException && self::isRetryable($error) && $attempt < self::RETRIES) {
                    usleep(random_int(20000, 80000) * $attempt);
                    continue;
                }
                throw $error;
            }
        }
    }
}

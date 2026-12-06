<?php
/*
 * Access to the store_settings key/value table.
 * Writes use compare-and-swap: a value is only replaced if it still equals what
 * the caller read, so two admins saving at once cannot silently overwrite each other.
 */
declare(strict_types=1);

final class StoreSettings
{
    public static function get(string $key): ?string
    {
        $statement = db()->prepare('SELECT setting_value FROM store_settings WHERE setting_key = ?');
        $statement->execute([$key]);
        $value = $statement->fetchColumn();
        return $value === false ? null : (string) $value;
    }

    /**
     * Replaces $key's value with $new only if it still equals $expected.
     * $expected = null means "the row must not exist yet"; $new = null deletes the row.
     * Returns false when someone else changed the value first.
     */
    public static function compareAndSwap(string $key, ?string $expected, ?string $new): bool
    {
        $pdo = db();
        if ($expected === null) {
            if ($new === null) {
                return self::get($key) === null;
            }
            try {
                $pdo->prepare('INSERT INTO store_settings (setting_key, setting_value) VALUES (?, ?)')
                    ->execute([$key, $new]);
                return true;
            } catch (PDOException $error) {
                if ($error->getCode() === '23000') {
                    return false; // created by someone else meanwhile
                }
                throw $error;
            }
        }
        if ($new === null) {
            $statement = $pdo->prepare('DELETE FROM store_settings WHERE setting_key = ? AND setting_value = ?');
            $statement->execute([$key, $expected]);
            return $statement->rowCount() === 1;
        }
        $statement = $pdo->prepare(
            'UPDATE store_settings SET setting_value = ? WHERE setting_key = ? AND setting_value = ?'
        );
        $statement->execute([$new, $key, $expected]);
        return $statement->rowCount() === 1;
    }
}

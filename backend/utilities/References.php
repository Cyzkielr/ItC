<?php
/*
 * Human-friendly codes:
 *   order        ORD-261214-7K3QX   (date + 5 random characters)
 *   transaction  TXN-261214-M2D9RF  (date + 6 random characters)
 *   product SKU  JS-035              (next free number)
 * Random parts use letters and digits that are hard to confuse when read out
 * at the counter (no I, L, O, U, 0 or 1). Uniqueness is enforced by the
 * database; callers retry on the very unlikely duplicate.
 */
declare(strict_types=1);

final class References
{
    private const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

    public static function order(): string
    {
        return self::make(app_config()['references']['order'], 5);
    }

    public static function transaction(): string
    {
        return self::make(app_config()['references']['transaction'], 6);
    }

    /** Next free code like JS-035 (padded to 3 digits). */
    public static function nextSku(): string
    {
        $prefix = app_config()['references']['sku'] . '-';
        $max = 0;
        foreach (Db::all('SELECT sku FROM products WHERE sku LIKE ?', [$prefix . '%']) as $row) {
            if (preg_match('/^' . preg_quote($prefix, '/') . '(\d{1,9})$/', $row['sku'], $m)) {
                $max = max($max, (int) $m[1]);
            }
        }
        return $prefix . str_pad((string) ($max + 1), 3, '0', STR_PAD_LEFT);
    }

    /** Accepts what a person types (lowercase, spaces) and returns the stored form, or null. */
    public static function normalize($value): ?string
    {
        if (!is_string($value)) {
            return null;
        }
        $value = strtoupper(preg_replace('/\s+/', '', $value) ?? '');
        return preg_match('/^[A-Z]{2,5}-\d{6}-[A-Z0-9]{4,8}$/', $value) ? $value : null;
    }

    private static function make(string $prefix, int $length): string
    {
        $date = (new DateTimeImmutable('now', new DateTimeZone(app_config()['timezone'])))->format('ymd');
        $random = '';
        for ($i = 0; $i < $length; $i++) {
            $random .= self::ALPHABET[random_int(0, strlen(self::ALPHABET) - 1)];
        }
        return "$prefix-$date-$random";
    }
}

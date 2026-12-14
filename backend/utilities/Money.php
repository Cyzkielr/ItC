<?php
/*
 * Money is handled in whole centavos (integers) inside PHP, so totals never
 * pick up floating-point errors. The database stores DECIMAL(12,2).
 */
declare(strict_types=1);

final class Money
{
    /** '18.50' | 18.5 | 18 -> 1850 */
    public static function toCents($value): int
    {
        if (is_int($value)) {
            return $value * 100;
        }
        if (is_float($value)) {
            return (int) round($value * 100);
        }
        $value = trim((string) $value);
        if (!preg_match('/^(-?)(\d+)(?:\.(\d{1,}))?$/', $value, $m)) {
            return (int) round(((float) $value) * 100);
        }
        $fraction = substr(str_pad($m[3] ?? '', 3, '0'), 0, 3);
        $cents = (int) $m[2] * 100 + intdiv((int) $fraction + 5, 10);
        return $m[1] === '-' ? -$cents : $cents;
    }

    /** 1850 -> '18.50' (for the database) */
    public static function toDecimal(int $cents): string
    {
        $sign = $cents < 0 ? '-' : '';
        $cents = abs($cents);
        return $sign . intdiv($cents, 100) . '.' . str_pad((string) ($cents % 100), 2, '0', STR_PAD_LEFT);
    }

    /** 1850 -> 18.5 (for JSON) */
    public static function toNumber(int $cents): float
    {
        return $cents / 100;
    }

    /** Database value -> JSON number with 2-decimal precision. */
    public static function fromDb($value): float
    {
        return self::toCents($value ?? 0) / 100;
    }
}

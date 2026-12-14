<?php
/*
 * Server-side input checks. Every value from the browser goes through one of
 * these before it is used; nothing the browser sends about prices, totals,
 * stock or roles is ever trusted.
 *
 * Each check returns the clean value, or records an error message in $errors
 * under the field name and returns null. Services collect the errors and throw
 * AppError::validation($errors) once, so the form can show every problem at once.
 */
declare(strict_types=1);

final class Input
{
    /** Trimmed single-line text with whitespace collapsed; '' when missing and optional. */
    public static function text(array $in, string $key, array &$errors, int $max, int $min = 1, ?string $label = null): ?string
    {
        $value = $in[$key] ?? '';
        if (!is_string($value)) {
            $errors[$key] = 'Invalid value.';
            return null;
        }
        $value = trim(preg_replace('/\s+/u', ' ', preg_replace('/[\x00-\x1F\x7F]/u', ' ', $value) ?? '') ?? '');
        if ($value === '' && $min === 0) {
            return '';
        }
        $length = mb_strlen($value);
        if ($length < max(1, $min)) {
            $errors[$key] = $value === '' ? 'This field is required.' : "Use at least $min characters.";
            return null;
        }
        if ($length > $max) {
            $errors[$key] = "Use $max characters or fewer.";
            return null;
        }
        return $value;
    }

    /** Multi-line text (notes, descriptions); control characters except newlines removed. */
    public static function longText(array $in, string $key, array &$errors, int $max): ?string
    {
        $value = $in[$key] ?? '';
        if ($value === null) {
            return '';
        }
        if (!is_string($value)) {
            $errors[$key] = 'Invalid value.';
            return null;
        }
        $value = trim(preg_replace('/[\x00-\x09\x0B-\x1F\x7F]/u', ' ', str_replace("\r\n", "\n", $value)) ?? '');
        if (mb_strlen($value) > $max) {
            $errors[$key] = "Use $max characters or fewer.";
            return null;
        }
        return $value;
    }

    /** A whole number in [min, max]. Accepts JSON numbers and digit strings. */
    public static function int(array $in, string $key, array &$errors, int $min, int $max, ?string $message = null): ?int
    {
        $value = $in[$key] ?? null;
        if (is_string($value) && preg_match('/^-?\d{1,9}$/', trim($value))) {
            $value = (int) trim($value);
        }
        if (!is_int($value) || $value < $min || $value > $max) {
            $errors[$key] = $message ?? "Enter a whole number from $min to $max.";
            return null;
        }
        return $value;
    }

    /** A positive database id. */
    public static function id($value): ?int
    {
        if (is_string($value) && preg_match('/^\d{1,18}$/', $value)) {
            $value = (int) $value;
        }
        return is_int($value) && $value > 0 ? $value : null;
    }

    public static function bool(array $in, string $key, array &$errors, ?bool $default = null): ?bool
    {
        $value = $in[$key] ?? $default;
        if (!is_bool($value)) {
            $errors[$key] = 'Invalid value.';
            return null;
        }
        return $value;
    }

    /** One of the allowed strings. */
    public static function choice(array $in, string $key, array &$errors, array $allowed, ?string $message = null): ?string
    {
        $value = $in[$key] ?? null;
        if (!is_string($value) || !in_array($value, $allowed, true)) {
            $errors[$key] = $message ?? 'Choose one of the options.';
            return null;
        }
        return $value;
    }

    /** Philippine mobile number, returned as 09XXXXXXXXX. */
    public static function phone(array $in, string $key, array &$errors): ?string
    {
        $value = $in[$key] ?? '';
        $digits = is_string($value) ? preg_replace('/[\s().-]/', '', $value) : '';
        if (is_string($digits) && preg_match('/^(?:\+?63|0)(9\d{9})$/', $digits, $m)) {
            return '0' . $m[1];
        }
        $errors[$key] = 'Use a PH mobile number, for example 0917 123 4567.';
        return null;
    }

    public static function email(array $in, string $key, array &$errors): ?string
    {
        $value = $in[$key] ?? '';
        $value = is_string($value) ? mb_strtolower(trim($value)) : '';
        if ($value === '' || strlen($value) > 190 || filter_var($value, FILTER_VALIDATE_EMAIL) === false) {
            $errors[$key] = 'Enter a valid email address.';
            return null;
        }
        return $value;
    }

    /** New password: 8-200 characters. Only its hash is ever stored. */
    public static function password(array $in, string $key, array &$errors): ?string
    {
        $value = $in[$key] ?? '';
        if (!is_string($value) || strlen($value) < 8) {
            $errors[$key] = 'Use at least 8 characters.';
            return null;
        }
        if (strlen($value) > 200) {
            $errors[$key] = 'Use 200 characters or fewer.';
            return null;
        }
        return $value;
    }

    /** Peso amount above 0 (max 1,000,000) with up to 2 decimals, returned in centavos. */
    public static function money(array $in, string $key, array &$errors, int $minCents = 1): ?int
    {
        $value = $in[$key] ?? null;
        if (is_int($value) || is_float($value)) {
            $value = rtrim(rtrim(number_format((float) $value, 4, '.', ''), '0'), '.');
        }
        if (!is_string($value) || !preg_match('/^\d{1,7}(\.\d{1,2})?$/', trim($value))) {
            $errors[$key] = 'Enter an amount like 18 or 18.50 (no ₱ sign or commas).';
            return null;
        }
        $cents = Money::toCents(trim($value));
        if ($cents < $minCents || $cents > 100000000) {
            $errors[$key] = 'Enter an amount above 0 and up to 1,000,000.';
            return null;
        }
        return $cents;
    }

    /**
     * Cart lines: [{ productId, quantity }] -> [productId => quantity], sorted by
     * product id (the lock order). Quantities 1-99 per product, at most 50 products.
     */
    public static function cart($lines, array &$errors, string $key = 'items'): array
    {
        if (!is_array($lines) || $lines === [] || !array_is_list($lines)) {
            $errors[$key] = 'Add at least one product.';
            return [];
        }
        if (count($lines) > 50) {
            $errors[$key] = 'Up to 50 different products per order.';
            return [];
        }
        $cart = [];
        foreach ($lines as $line) {
            $id = is_array($line) ? self::id($line['productId'] ?? null) : null;
            $quantity = is_array($line) ? ($line['quantity'] ?? null) : null;
            if ($id === null || !is_int($quantity) || $quantity < 1 || $quantity > 99) {
                $errors[$key] = 'Each product needs a quantity from 1 to 99.';
                return [];
            }
            $cart[$id] = ($cart[$id] ?? 0) + $quantity;
            if ($cart[$id] > 99) {
                $errors[$key] = 'Up to 99 of one product per order.';
                return [];
            }
        }
        ksort($cart);
        return $cart;
    }

    /** GCash reference number as printed in the app (letters/digits), spaces removed. */
    public static function gcashReference(array $in, string $key, array &$errors, bool $required): ?string
    {
        $value = $in[$key] ?? '';
        $value = is_string($value) ? strtoupper(preg_replace('/[\s-]/', '', $value) ?? '') : '';
        if ($value === '') {
            if ($required) {
                $errors[$key] = 'Enter the GCash reference number shown in the payment confirmation.';
                return null;
            }
            return '';
        }
        if (!preg_match('/^[A-Z0-9]{6,40}$/', $value)) {
            $errors[$key] = 'Use the reference number only (6-40 letters or digits).';
            return null;
        }
        return $value;
    }

    /** 'YYYY-MM-DD' or null. */
    public static function date($value): ?string
    {
        if (!is_string($value) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $value)) {
            return null;
        }
        [$y, $m, $d] = array_map('intval', explode('-', $value));
        return checkdate($m, $d, $y) ? $value : null;
    }
}

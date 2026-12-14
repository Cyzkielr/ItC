<?php
/*
 * Small file-based rate limiter (no extra database table).
 * Counters live in storage/ratelimit/ (outside the web root; the folder is
 * created with a deny-all .htaccess). Keys are hashed, so no email address or
 * IP address is written to disk in plain text.
 *
 *   RateLimit::tooMany('login-email', $email, 5, 900)   -> true if 5+ hits in 15 min
 *   RateLimit::hit('login-email', $email, 900)
 *   RateLimit::clear('login-email', $email)
 */
declare(strict_types=1);

final class RateLimit
{
    public static function hit(string $bucket, string $subject, int $windowSeconds): int
    {
        return self::update($bucket, $subject, $windowSeconds, true);
    }

    public static function count(string $bucket, string $subject, int $windowSeconds): int
    {
        return self::update($bucket, $subject, $windowSeconds, false);
    }

    public static function tooMany(string $bucket, string $subject, int $limit, int $windowSeconds): bool
    {
        return self::count($bucket, $subject, $windowSeconds) >= $limit;
    }

    public static function clear(string $bucket, string $subject): void
    {
        $file = self::file($bucket, $subject);
        if (is_file($file)) {
            @unlink($file);
        }
    }

    /** The visitor's IP address (the direct connection; proxies are not trusted). */
    public static function ip(): string
    {
        return (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
    }

    private static function update(string $bucket, string $subject, int $windowSeconds, bool $add): int
    {
        $file = self::file($bucket, $subject);
        $handle = @fopen($file, 'c+');
        if ($handle === false) {
            error_log('[janet-store] Rate limit file could not be opened; limits are not applied.');
            return 0;
        }
        try {
            flock($handle, LOCK_EX);
            $raw = stream_get_contents($handle);
            $times = json_decode($raw ?: '[]', true);
            $now = time();
            $times = array_values(array_filter(is_array($times) ? $times : [],
                static fn ($t): bool => is_int($t) && $t > $now - $windowSeconds));
            if ($add) {
                $times[] = $now;
                $times = array_slice($times, -200);
                ftruncate($handle, 0);
                rewind($handle);
                fwrite($handle, json_encode($times));
                fflush($handle);
            }
            return count($times);
        } finally {
            flock($handle, LOCK_UN);
            fclose($handle);
        }
    }

    private static function file(string $bucket, string $subject): string
    {
        $dir = app_config()['storage'] . '/ratelimit';
        if (!is_dir($dir)) {
            @mkdir($dir, 0700, true);
            @file_put_contents(dirname($dir) . '/.htaccess', "Require all denied\n");
        }
        $key = hash('sha256', $bucket . "\0" . mb_strtolower($subject) . "\0" . app_config()['ratelimit_salt']);
        return $dir . '/' . preg_replace('/[^a-z0-9-]/', '', $bucket) . '-' . substr($key, 0, 40) . '.json';
    }
}

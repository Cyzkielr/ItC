<?php
/* JSON responses and request helpers shared by every API handler. */
declare(strict_types=1);

final class Http
{
    /** Sends a JSON response and stops the request. */
    public static function json(int $status, array $body): void
    {
        if (!headers_sent()) {
            http_response_code($status);
            header('Content-Type: application/json; charset=utf-8');
            header('Cache-Control: no-store');
            header('X-Content-Type-Options: nosniff');
        }
        echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }

    public static function ok(array $data = []): void
    {
        self::json(200, ['ok' => true] + $data);
    }

    /** Error shape: { ok: false, error: { code, message, fields? } } */
    public static function error(int $status, string $code, string $message, array $fields = []): void
    {
        $error = ['code' => $code, 'message' => $message];
        if ($fields) {
            $error['fields'] = $fields;
        }
        self::json($status, ['ok' => false, 'error' => $error]);
    }

    /** Allows only the given HTTP methods; returns the current one. */
    public static function method(string ...$allowed): string
    {
        $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
        if (!in_array($method, $allowed, true)) {
            header('Allow: ' . implode(', ', $allowed));
            self::error(405, 'METHOD_NOT_ALLOWED', 'This request method is not allowed here.');
        }
        return $method;
    }

    /** Reads a JSON object body (max 256 KB). Rejects anything else. */
    public static function jsonBody(int $maxBytes = 262144): array
    {
        $type = $_SERVER['CONTENT_TYPE'] ?? '';
        if (stripos($type, 'application/json') !== 0) {
            self::error(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send the request as JSON.');
        }
        $raw = file_get_contents('php://input', false, null, 0, $maxBytes + 1);
        if ($raw === false || strlen($raw) > $maxBytes) {
            self::error(413, 'TOO_LARGE', 'The request is too large.');
        }
        try {
            $data = json_decode($raw, true, 32, JSON_THROW_ON_ERROR);
        } catch (JsonException $error) {
            self::error(400, 'BAD_JSON', 'The request could not be read.');
        }
        if (!is_array($data) || array_is_list($data) && $data !== []) {
            self::error(400, 'BAD_JSON', 'The request could not be read.');
        }
        return $data;
    }
}

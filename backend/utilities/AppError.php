<?php
/*
 * A business or validation error that should reach the user as a JSON error.
 * Services throw it; the handler in bootstrap.php turns it into
 * { ok: false, error: { code, message, fields? } } with the given HTTP status.
 * Because it is an exception, Db::transaction() rolls back before it is shown.
 */
declare(strict_types=1);

final class AppError extends RuntimeException
{
    public function __construct(
        public readonly int $status,
        public readonly string $errorCode,
        string $message,
        public readonly array $fields = []
    ) {
        parent::__construct($message);
    }

    public static function validation(array $fields, string $message = 'Some fields need attention.'): self
    {
        return new self(422, 'VALIDATION_FAILED', $message, $fields);
    }

    public static function notFound(string $message): self
    {
        return new self(404, 'NOT_FOUND', $message);
    }

    public static function conflict(string $code, string $message, array $fields = []): self
    {
        return new self(409, $code, $message, $fields);
    }
}

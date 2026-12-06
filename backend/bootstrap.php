<?php
/*
 * Shared start-up for every API request.
 * Entry files in public/api/ require one handler from backend/api/, and every
 * handler starts by requiring this file. Nothing in backend/ is web-reachable.
 */
declare(strict_types=1);

define('APP_ROOT', dirname(__DIR__));
define('PUBLIC_ROOT', APP_ROOT . '/public');

// Never print PHP errors to visitors; they go to the server log instead.
error_reporting(E_ALL);
ini_set('display_errors', '0');
ini_set('log_errors', '1');

require __DIR__ . '/utilities/Http.php';
require __DIR__ . '/config/connection.php';
require __DIR__ . '/models/StoreSettings.php';
require __DIR__ . '/middleware/Auth.php';
require __DIR__ . '/services/UploadService.php';
require __DIR__ . '/services/SiteContentService.php';
require __DIR__ . '/services/CatalogService.php';

set_error_handler(static function (int $severity, string $message, string $file, int $line): bool {
    if (!(error_reporting() & $severity)) {
        return false; // silenced with @ on purpose
    }
    throw new ErrorException($message, 0, $severity, $file, $line);
});
set_exception_handler(static function (Throwable $error): void {
    error_log('[janet-store] ' . get_class($error) . ': ' . $error->getMessage()
        . ' in ' . basename($error->getFile()) . ':' . $error->getLine());
    Http::error(500, 'SERVER_ERROR', 'Something went wrong on the server. Please try again.');
});

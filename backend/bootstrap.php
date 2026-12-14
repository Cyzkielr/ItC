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
require __DIR__ . '/utilities/AppError.php';
require __DIR__ . '/config/connection.php';
require __DIR__ . '/utilities/Db.php';
require __DIR__ . '/utilities/Input.php';
require __DIR__ . '/utilities/Money.php';
require __DIR__ . '/utilities/RateLimit.php';
require __DIR__ . '/utilities/References.php';
require __DIR__ . '/models/StoreSettings.php';
require __DIR__ . '/middleware/Auth.php';
require __DIR__ . '/services/UploadService.php';
require __DIR__ . '/services/SiteContentService.php';
require __DIR__ . '/services/CatalogService.php';
require __DIR__ . '/services/ProductService.php';
require __DIR__ . '/services/InventoryService.php';
require __DIR__ . '/services/CustomerService.php';
require __DIR__ . '/services/OrderService.php';
require __DIR__ . '/services/PaymentService.php';
require __DIR__ . '/services/PosService.php';
require __DIR__ . '/services/SalesService.php';
require __DIR__ . '/services/ReportService.php';
require __DIR__ . '/services/UserService.php';

date_default_timezone_set(app_config()['timezone']);

set_error_handler(static function (int $severity, string $message, string $file, int $line): bool {
    if (!(error_reporting() & $severity)) {
        return false; // silenced with @ on purpose
    }
    throw new ErrorException($message, 0, $severity, $file, $line);
});
set_exception_handler(static function (Throwable $error): void {
    if ($error instanceof AppError) {
        Http::error($error->status, $error->errorCode, $error->getMessage(), $error->fields);
    }
    error_log('[janet-store] ' . get_class($error) . ': ' . $error->getMessage()
        . ' in ' . basename($error->getFile()) . ':' . $error->getLine());
    Http::error(500, 'SERVER_ERROR', 'Something went wrong on the server. Please try again.');
});

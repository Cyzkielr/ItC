<?php
/*
 * Admin > Reports (administrators only).
 * GET ?type=sales&period=daily|weekly|monthly&from=YYYY-MM-DD&to=YYYY-MM-DD
 * GET ?type=inventory&from&to
 * GET ?type=transactions&from&to
 */
declare(strict_types=1);
require dirname(__DIR__, 2) . '/bootstrap.php';

Http::method('GET');
Auth::requireAdmin();
switch ($_GET['type'] ?? 'sales') {
    case 'inventory':
        Http::ok(['report' => ReportService::inventory($_GET)]);
    case 'transactions':
        Http::ok(['report' => ReportService::transactions($_GET)]);
    default:
        Http::ok(['report' => ReportService::sales($_GET)]);
}

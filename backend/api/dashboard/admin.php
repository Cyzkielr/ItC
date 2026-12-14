<?php
/* Admin > Overview (administrators only). GET -> { dashboard } with figures from the database. */
declare(strict_types=1);
require dirname(__DIR__, 2) . '/bootstrap.php';

Http::method('GET');
Auth::requireAdmin();
Http::ok(['dashboard' => ReportService::dashboard()]);

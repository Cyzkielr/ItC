<?php
/* GET -> { ok, database } : quick check that PHP and the database answer. No details are exposed. */
declare(strict_types=1);
require dirname(__DIR__) . '/bootstrap.php';

Http::method('GET');
db()->query('SELECT 1')->fetchColumn();
Http::ok(['service' => 'janet-store-api', 'database' => 'ok']);

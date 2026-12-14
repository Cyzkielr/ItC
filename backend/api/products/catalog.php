<?php
/* GET -> { categories, products } for the public website. Availability comes from inventory. */
declare(strict_types=1);
require dirname(__DIR__, 2) . '/bootstrap.php';

Http::method('GET');
Http::ok(CatalogService::publicCatalog());

<?php
/*
 * Category website fields (administrators only).
 * GET  -> { categories }
 * POST { action: "update", id, name, description, image, sortOrder, visible }
 * Category changes are live as soon as they are saved.
 */
declare(strict_types=1);
require dirname(__DIR__, 2) . '/bootstrap.php';

$method = Http::method('GET', 'POST');
Auth::requireAdmin();

if ($method === 'GET') {
    Http::ok(['categories' => CatalogService::adminCategories()]);
}
Auth::requireCsrf();
$body = Http::jsonBody(16384);
if (($body['action'] ?? '') !== 'update') {
    Http::error(422, 'UNKNOWN_ACTION', 'Unknown action.');
}
Http::ok(['categories' => CatalogService::updateCategory($body), 'message' => 'Category saved.']);

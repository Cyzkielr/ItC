<?php
/*
 * Categories (administrators only). Changes are live as soon as they are saved.
 * GET  -> { categories }
 * POST { action: "update", id, name, description, image, sortOrder, visible }
 *      { action: "create", name, slug?, description?, sortOrder?, visible? }
 *      { action: "delete", id }   (only when the category has no products)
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
switch ($body['action'] ?? '') {
    case 'update':
        Http::ok(['categories' => CatalogService::updateCategory($body), 'message' => 'Category saved.']);
    case 'create':
        Http::ok(['categories' => CatalogService::createCategory($body), 'message' => 'Category added.']);
    case 'delete':
        $id = Input::id($body['id'] ?? null);
        if ($id === null) {
            Http::error(404, 'NOT_FOUND', 'This category no longer exists.');
        }
        Http::ok(['categories' => CatalogService::deleteCategory($id), 'message' => 'Category deleted.']);
}
Http::error(422, 'UNKNOWN_ACTION', 'Unknown action.');

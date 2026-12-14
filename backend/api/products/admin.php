<?php
/*
 * Admin > Products (administrators only).
 * GET  -> { products }
 * POST { action: "create", name, sku?, categoryId, unit, price, description?, image?, active?, lowStockThreshold? }
 *      { action: "update", id, ...same fields }
 *      { action: "delete", id }            -> deletes a never-used product, otherwise archives it
 *      { action: "activate" | "archive", id }
 * Stock is changed on the Inventory page, never here.
 */
declare(strict_types=1);
require dirname(__DIR__, 2) . '/bootstrap.php';

$method = Http::method('GET', 'POST');
Auth::requireAdmin();
if ($method === 'GET') {
    Http::ok(['products' => ProductService::adminList()]);
}

Auth::requireCsrf();
$body = Http::jsonBody(16384);
$id = Input::id($body['id'] ?? null);
switch ($body['action'] ?? '') {
    case 'create':
        Http::ok(['product' => ProductService::create($body), 'message' => 'Product added.']);
    case 'update':
        Http::ok(['product' => ProductService::update($body), 'message' => 'Product saved.']);
    case 'delete':
        if ($id === null) {
            Http::error(404, 'NOT_FOUND', 'This product no longer exists.');
        }
        $result = ProductService::remove($id);
        Http::ok(['result' => $result, 'message' => $result === 'deleted'
            ? 'Product deleted.'
            : 'Product archived: it has sales or stock history, so it is hidden instead of deleted.']);
    case 'activate':
    case 'archive':
        if ($id === null) {
            Http::error(404, 'NOT_FOUND', 'This product no longer exists.');
        }
        Http::ok(['product' => ProductService::setActive($id, $body['action'] === 'activate')]);
}
Http::error(422, 'UNKNOWN_ACTION', 'Unknown action.');

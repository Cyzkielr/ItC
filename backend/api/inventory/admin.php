<?php
/*
 * Admin > Inventory (cashiers and admins).
 * GET  ?view=levels                                  -> { levels }
 * GET  ?view=movements&productId&type&from&to&limit  -> { movements }
 * POST { action: "adjust", productId, type: "stock_in"|"adjustment", quantity, reason }
 *      { action: "threshold", productId, lowStockThreshold }   (admins only)
 */
declare(strict_types=1);
require dirname(__DIR__, 2) . '/bootstrap.php';

$method = Http::method('GET', 'POST');
$user = Auth::requireStaff();
if ($method === 'GET') {
    if (($_GET['view'] ?? 'levels') === 'movements') {
        Http::ok(['movements' => InventoryService::movements($_GET)]);
    }
    Http::ok(['levels' => InventoryService::levels()]);
}

Auth::requireCsrf();
$body = Http::jsonBody(4096);
switch ($body['action'] ?? '') {
    case 'adjust':
        Http::ok(['level' => InventoryService::adjust($body, $user), 'message' => 'Stock updated.']);
    case 'threshold':
        Auth::requireAdmin();
        $id = Input::id($body['productId'] ?? null);
        if ($id === null) {
            Http::error(404, 'NOT_FOUND', 'Choose a product.');
        }
        Http::ok(['level' => InventoryService::setThreshold($id, $body['lowStockThreshold'] ?? null), 'message' => 'Low-stock level saved.']);
}
Http::error(422, 'UNKNOWN_ACTION', 'Unknown action.');

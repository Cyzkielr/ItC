<?php
/*
 * Point of sale (cashiers and admins).
 * GET  -> { products }   active products with available stock
 * POST { action: "sale", items: [{productId, quantity}], paymentMethod: "cash"|"gcash",
 *        cashReceived?, gcashReference?, gcashVerified? }   -> { sale } (receipt)
 */
declare(strict_types=1);
require dirname(__DIR__, 2) . '/bootstrap.php';

$method = Http::method('GET', 'POST');
$user = Auth::requireStaff();
if ($method === 'GET') {
    Http::ok(['products' => PosService::products()]);
}
Auth::requireCsrf();
$body = Http::jsonBody(32768);
if (($body['action'] ?? '') === 'sale') {
    Http::ok(['sale' => PosService::sale($body, $user), 'message' => 'Sale recorded.']);
}
Http::error(422, 'UNKNOWN_ACTION', 'Unknown action.');

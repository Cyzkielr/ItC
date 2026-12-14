<?php
/*
 * Admin > Orders (cashiers and admins).
 * GET  ?status=&q=&from=&to=     -> { orders }
 * GET  ?id=12                    -> { order }   (items, payments, history)
 * POST { action: "status", id, status: "confirmed"|"ready" }
 *      { action: "cancel", id }
 *      { action: "collect", id, method: "cash"|"gcash", gcashReference?, complete? }  (payment at the counter)
 *      { action: "complete", id }                                                       (needs a verified payment)
 */
declare(strict_types=1);
require dirname(__DIR__, 2) . '/bootstrap.php';

$method = Http::method('GET', 'POST');
$user = Auth::requireStaff();
if ($method === 'GET') {
    $id = Input::id($_GET['id'] ?? null);
    if ($id !== null) {
        Http::ok(['order' => OrderService::staffView($id)]);
    }
    Http::ok(['orders' => OrderService::staffList($_GET)]);
}

Auth::requireCsrf();
$body = Http::jsonBody(4096);
$id = Input::id($body['id'] ?? null);
if ($id === null) {
    Http::error(404, 'NOT_FOUND', 'This order no longer exists.');
}
switch ($body['action'] ?? '') {
    case 'status':
        $status = is_string($body['status'] ?? null) ? $body['status'] : '';
        Http::ok(['order' => OrderService::setStatus($id, $status, $user), 'message' => 'Order updated.']);
    case 'cancel':
        OrderService::cancel($id, $user['id']);
        Http::ok(['order' => OrderService::staffView($id), 'message' => 'Order cancelled. Reserved stock was released.']);
    case 'collect':
        $order = PaymentService::collect(['orderId' => $id] + $body, $user);
        Http::ok(['order' => $order, 'message' => $order['status'] === 'completed'
            ? 'Payment recorded and order picked up.' : 'Payment recorded.']);
    case 'complete':
        Http::ok(['order' => OrderService::complete($id, $user), 'message' => 'Order picked up.']);
}
Http::error(422, 'UNKNOWN_ACTION', 'Unknown action.');

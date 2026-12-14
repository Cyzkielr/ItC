<?php
/*
 * Online pickup orders for customers and guests.
 * GET  ?reference=ORD-...&phone=09...   -> { order }   (phone not needed for your own signed-in orders)
 * POST { action: "place", items: [{productId, quantity}], paymentMethod: "cash"|"gcash",
 *        name, phone (guests), notes? }                -> { order }
 *      { action: "cancel", reference, phone? }         -> { order }
 * Prices, totals and stock are always taken from the database.
 */
declare(strict_types=1);
require dirname(__DIR__, 2) . '/bootstrap.php';

$method = Http::method('GET', 'POST');
$user = Auth::user();

/** Finds an order the visitor may see, or stops with 404 (same answer for "wrong phone" and "no such order"). */
$findOrder = static function (array $source) use ($user): int {
    [$limit, $window] = app_config()['limits']['lookup_per_ip'];
    if (RateLimit::tooMany('lookup-ip', RateLimit::ip(), $limit, $window)) {
        Http::error(429, 'TOO_MANY_ATTEMPTS', 'Too many lookups. Wait a few minutes and try again.');
    }
    $reference = References::normalize($source['reference'] ?? null);
    $errors = [];
    $phone = null;
    if (is_string($source['phone'] ?? null) && trim($source['phone']) !== '') {
        $phone = Input::phone($source, 'phone', $errors);
    }
    $id = $reference === null ? null : OrderService::findForVisitor($reference, $phone, $user);
    if ($id === null) {
        RateLimit::hit('lookup-ip', RateLimit::ip(), $window);
        Http::error(404, 'ORDER_NOT_FOUND', 'No order matches this reference and mobile number.');
    }
    return $id;
};

if ($method === 'GET') {
    Http::ok(['order' => OrderService::customerView($findOrder($_GET))]);
}

Auth::requireCsrf();
$body = Http::jsonBody(32768);
switch ($body['action'] ?? '') {
    case 'place':
        Http::ok(['order' => OrderService::place($body, $user), 'message' => 'Order placed.']);
    case 'cancel':
        $id = $findOrder($body);
        OrderService::cancel($id, null);
        Http::ok(['order' => OrderService::customerView($id), 'message' => 'Order cancelled.']);
}
Http::error(422, 'UNKNOWN_ACTION', 'Unknown action.');

<?php
/*
 * Admin > Sales & Payments (cashiers and admins).
 * GET  ?channel=&method=&status=&from=&to=&q=   -> { sales }   (transactions with their payment attempts)
 * GET  ?id=5 | ?reference=TXN-...               -> { sale }    (receipt / details)
 * POST { action: "review", paymentId, decision: "verified"|"rejected", gcashReference? }
 * GCash is verified by hand: staff check the store's GCash account, then record
 * the reference number. No MPIN, OTP or password is ever asked for or stored.
 */
declare(strict_types=1);
require dirname(__DIR__, 2) . '/bootstrap.php';

$method = Http::method('GET', 'POST');
$user = Auth::requireStaff();
if ($method === 'GET') {
    $id = Input::id($_GET['id'] ?? null);
    if ($id === null && ($reference = References::normalize($_GET['reference'] ?? null)) !== null) {
        $id = SalesService::idForReference($reference);
        if ($id === null) {
            Http::error(404, 'NOT_FOUND', 'No sale has this reference.');
        }
    }
    if ($id !== null) {
        Http::ok(['sale' => SalesService::detail($id)]);
    }
    Http::ok(['sales' => SalesService::list($_GET)]);
}

Auth::requireCsrf();
$body = Http::jsonBody(4096);
if (($body['action'] ?? '') === 'review') {
    $sale = PaymentService::review($body, $user);
    Http::ok(['sale' => $sale, 'message' => ($body['decision'] ?? '') === 'verified' ? 'Payment verified.' : 'Payment rejected.']);
}
Http::error(422, 'UNKNOWN_ACTION', 'Unknown action.');

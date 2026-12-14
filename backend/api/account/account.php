<?php
/*
 * The signed-in customer's own account.
 * GET  -> { profile, orders }
 * POST { action: "update", name, phone }
 *      { action: "password", currentPassword, newPassword }
 */
declare(strict_types=1);
require dirname(__DIR__, 2) . '/bootstrap.php';

$method = Http::method('GET', 'POST');
$user = Auth::requireRole('customer');
if ($user['customerId'] === null) {
    Http::error(409, 'NO_CUSTOMER_PROFILE', 'This account has no customer profile.');
}
if ($method === 'GET') {
    Http::ok(['profile' => CustomerService::profile($user), 'orders' => OrderService::forCustomer($user['customerId'])]);
}

Auth::requireCsrf();
$body = Http::jsonBody(4096);
switch ($body['action'] ?? '') {
    case 'update':
        Http::ok(['profile' => CustomerService::updateProfile($user, $body), 'message' => 'Profile saved.']);
    case 'password':
        Auth::changePassword($user, $body);
        Http::ok(['message' => 'Password changed.', 'csrfToken' => Auth::csrfToken()]);
}
Http::error(422, 'UNKNOWN_ACTION', 'Unknown action.');

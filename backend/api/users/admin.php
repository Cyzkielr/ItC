<?php
/*
 * Admin > Users (administrators only).
 * GET  -> { users }
 * GET  ?customerId=3 -> { customer }   (profile and order history)
 * POST { action: "create", name, email, role: "cashier"|"admin", password }
 *      { action: "activate" | "deactivate", id }
 *      { action: "role", id, role }
 *      { action: "password", id, password }
 */
declare(strict_types=1);
require dirname(__DIR__, 2) . '/bootstrap.php';

$method = Http::method('GET', 'POST');
$admin = Auth::requireAdmin();
if ($method === 'GET') {
    $customerId = Input::id($_GET['customerId'] ?? null);
    if ($customerId !== null) {
        Http::ok(['customer' => CustomerService::adminDetail($customerId)]);
    }
    Http::ok(['users' => UserService::list()]);
}

Auth::requireCsrf();
$body = Http::jsonBody(4096);
$action = $body['action'] ?? '';
if ($action === 'create') {
    Http::ok(['users' => UserService::createStaff($body), 'message' => 'Staff account created.']);
}
$id = Input::id($body['id'] ?? null);
if ($id === null) {
    Http::error(404, 'NOT_FOUND', 'This account no longer exists.');
}
switch ($action) {
    case 'activate':
    case 'deactivate':
        Http::ok(['users' => UserService::setActive($id, $action === 'activate', $admin), 'message' => 'Account updated.']);
    case 'role':
        Http::ok(['users' => UserService::setRole($id, $body['role'] ?? null, $admin), 'message' => 'Role changed.']);
    case 'password':
        UserService::setPassword($id, $body);
        Http::ok(['message' => 'Password changed. Give the new password to the account owner in person.']);
}
Http::error(422, 'UNKNOWN_ACTION', 'Unknown action.');

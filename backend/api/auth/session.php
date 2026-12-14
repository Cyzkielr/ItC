<?php
/*
 * GET  -> { user | null, csrfToken }
 * POST { action: "login", email, password }
 *      { action: "register", name, email, phone, password }   (customer accounts)
 *      { action: "logout" }
 * Every POST needs the X-CSRF-Token header.
 */
declare(strict_types=1);
require dirname(__DIR__, 2) . '/bootstrap.php';

$method = Http::method('GET', 'POST');
if ($method === 'GET') {
    Http::ok(['user' => Auth::publicUser(Auth::user()), 'csrfToken' => Auth::csrfToken()]);
}

Auth::requireCsrf();
$body = Http::jsonBody(4096);
$action = $body['action'] ?? '';

if ($action === 'login') {
    $email = $body['email'] ?? null;
    $password = $body['password'] ?? null;
    if (!is_string($email) || !is_string($password) || $email === '' || $password === ''
        || strlen($email) > 190 || strlen($password) > 200) {
        Http::error(422, 'VALIDATION_FAILED', 'Enter your email and password.');
    }
    $user = Auth::login(trim($email), $password);
    Http::ok(['user' => Auth::publicUser($user), 'csrfToken' => Auth::csrfToken()]);
}
if ($action === 'register') {
    $user = Auth::register($body);
    Http::ok(['user' => Auth::publicUser($user), 'csrfToken' => Auth::csrfToken(), 'message' => 'Account created.']);
}
if ($action === 'logout') {
    Auth::logout();
    Http::ok(['user' => null, 'csrfToken' => Auth::csrfToken()]);
}
Http::error(422, 'UNKNOWN_ACTION', 'Unknown action.');

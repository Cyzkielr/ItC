<?php
/*
 * POST multipart/form-data: image=<file>, purpose=logo|hero|category|store|visit
 * Administrators only, X-CSRF-Token required. Returns { path }.
 * The path is only used once the admin saves it into a draft or category.
 */
declare(strict_types=1);
require dirname(__DIR__, 2) . '/bootstrap.php';

Http::method('POST');
Auth::requireAdmin();

// If the body is bigger than post_max_size, PHP silently drops all fields.
$length = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
if ($length > 0 && empty($_POST) && empty($_FILES)) {
    Http::error(413, 'FILE_TOO_LARGE', 'The image is larger than 2 MB.');
}
Auth::requireCsrf();

$purpose = is_string($_POST['purpose'] ?? null) ? $_POST['purpose'] : '';
$path = UploadService::store($_FILES['image'] ?? null, $purpose);
Http::ok(['path' => $path, 'message' => 'Image uploaded. Save to keep it.']);

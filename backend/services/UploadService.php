<?php
/*
 * Image uploads for Website Content, categories and products.
 *  - Only JPEG, PNG and WebP, checked by reading the file itself (not the name).
 *  - Max 2 MB, 16-6000 px per side.
 *  - Saved under a random name in public/assets/images/uploads/, which has an
 *    .htaccess that stops any script from running there.
 *  - Files no longer referenced anywhere are removed by cleanup().
 */
declare(strict_types=1);

final class UploadService
{
    public const PURPOSES = ['logo', 'hero', 'category', 'store', 'visit', 'product'];
    private const TYPES = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];
    private const PATH_PATTERN = '#^assets/images/uploads/(logo|hero|category|store|visit|product)-[a-f0-9]{16}\.(jpg|png|webp)$#';

    /** Validates one $_FILES entry and stores it. Returns the public path. */
    public static function store(?array $file, string $purpose): string
    {
        if (!in_array($purpose, self::PURPOSES, true)) {
            Http::error(422, 'INVALID_PURPOSE', 'Unknown image type.');
        }
        if (!$file || !isset($file['error']) || is_array($file['error'])) {
            Http::error(422, 'NO_FILE', 'Choose an image to upload.');
        }
        $maxBytes = app_config()['uploads']['max_bytes'];
        switch ($file['error']) {
            case UPLOAD_ERR_OK:
                break;
            case UPLOAD_ERR_INI_SIZE:
            case UPLOAD_ERR_FORM_SIZE:
                Http::error(413, 'FILE_TOO_LARGE', 'The image is larger than 2 MB.');
            case UPLOAD_ERR_NO_FILE:
                Http::error(422, 'NO_FILE', 'Choose an image to upload.');
            default:
                Http::error(422, 'UPLOAD_FAILED', 'The image could not be uploaded. Please try again.');
        }
        if (!is_uploaded_file($file['tmp_name'])) {
            Http::error(422, 'UPLOAD_FAILED', 'The image could not be uploaded. Please try again.');
        }
        $size = filesize($file['tmp_name']);
        if ($size === false || $size <= 0) {
            Http::error(422, 'EMPTY_FILE', 'The image file is empty.');
        }
        if ($size > $maxBytes) {
            Http::error(413, 'FILE_TOO_LARGE', 'The image is larger than 2 MB.');
        }

        $mime = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
        if (!isset(self::TYPES[$mime])) {
            Http::error(415, 'INVALID_IMAGE_TYPE', 'Upload a JPG, PNG, or WebP image.');
        }
        $info = @getimagesize($file['tmp_name']);
        if (!is_array($info) || ($info['mime'] ?? '') !== $mime) {
            Http::error(415, 'INVALID_IMAGE', 'The file is not a valid image.');
        }
        [$width, $height] = $info;
        if ($width < 16 || $height < 16 || $width > 6000 || $height > 6000) {
            Http::error(422, 'INVALID_DIMENSIONS', 'Images must be between 16 and 6000 pixels on each side.');
        }

        $dir = self::directory();
        $name = $purpose . '-' . bin2hex(random_bytes(8)) . '.' . self::TYPES[$mime];
        if (!move_uploaded_file($file['tmp_name'], $dir . '/' . $name)) {
            Http::error(500, 'UPLOAD_FAILED', 'The image could not be saved. Please try again.');
        }
        @chmod($dir . '/' . $name, 0644);
        return app_config()['uploads']['url'] . '/' . $name;
    }

    /** True for paths this service created (used to validate saved content). */
    public static function isUploadPath(string $path): bool
    {
        return preg_match(self::PATH_PATTERN, $path) === 1;
    }

    /**
     * Deletes uploaded files that nothing references any more.
     * Files younger than one hour are kept: they may belong to an unsaved edit.
     */
    public static function cleanup(array $referencedPaths): int
    {
        $dir = self::directory();
        $keep = array_flip($referencedPaths);
        $removed = 0;
        foreach (glob($dir . '/*') ?: [] as $file) {
            $path = app_config()['uploads']['url'] . '/' . basename($file);
            if (!is_file($file) || !self::isUploadPath($path) || isset($keep[$path])) {
                continue;
            }
            if (filemtime($file) > time() - 3600) {
                continue;
            }
            if (@unlink($file)) {
                $removed++;
            }
        }
        return $removed;
    }

    /** The upload folder, created with its protective files if missing. */
    private static function directory(): string
    {
        $dir = app_config()['uploads']['dir'];
        if (!is_dir($dir) && !mkdir($dir, 0755, true) && !is_dir($dir)) {
            throw new RuntimeException('Upload folder could not be created.');
        }
        if (!is_file($dir . '/.htaccess')) {
            file_put_contents($dir . '/.htaccess', self::HTACCESS);
        }
        if (!is_file($dir . '/index.html')) {
            file_put_contents($dir . '/index.html', '');
        }
        return $dir;
    }

    public const HTACCESS = <<<'TXT'
# Uploaded images only: never run scripts from this folder.
Options -Indexes -ExecCGI
RemoveHandler .php .phtml .php3 .php4 .php5 .php7 .php8 .phar .pl .py .cgi .sh
RemoveType .php .phtml .php3 .php4 .php5 .php7 .php8 .phar
<IfModule mod_php.c>
  php_flag engine off
</IfModule>
<FilesMatch "\.(?i:php\d?|phtml|phar|pl|py|cgi|sh)$">
  Require all denied
</FilesMatch>
<FilesMatch "^(?!.*\.(?i:jpe?g|png|webp|html)$).*$">
  Require all denied
</FilesMatch>
TXT;
}

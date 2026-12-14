<?php
/*
 * GET                 -> published website content (anyone)
 * GET ?version=draft  -> unpublished draft for preview (administrators only)
 */
declare(strict_types=1);
require dirname(__DIR__, 2) . '/bootstrap.php';

Http::method('GET');
if (($_GET['version'] ?? '') === 'draft') {
    Auth::requireAdmin();
    Http::ok(['version' => 'draft', 'content' => SiteContentService::preview()]);
}
Http::ok(['version' => 'published', 'content' => SiteContentService::published()]);

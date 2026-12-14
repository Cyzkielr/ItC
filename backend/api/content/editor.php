<?php
/*
 * Website Content editor (administrators only).
 * GET  -> { draft, hasDraft, draftSavedAt, publishedAt, sections, icons, links }
 * POST { action: "save", section, data } | { action: "publish" } | { action: "discard" }
 */
declare(strict_types=1);
require dirname(__DIR__, 2) . '/bootstrap.php';

$method = Http::method('GET', 'POST');
$user = Auth::requireAdmin();

if ($method === 'GET') {
    Http::ok(SiteContentService::editorState() + [
        'csrfToken' => Auth::csrfToken(),
        'icons' => SiteContentService::ICONS,
        'links' => SiteContentService::LINKS,
    ]);
}

Auth::requireCsrf();
$body = Http::jsonBody();
switch ($body['action'] ?? '') {
    case 'save':
        $section = $body['section'] ?? null;
        if (!is_string($section) || !array_key_exists('data', $body)) {
            Http::error(422, 'VALIDATION_FAILED', 'Choose a section to save.');
        }
        Http::ok(SiteContentService::saveSection($section, $body['data'], $user) + ['message' => 'Draft saved.']);
    case 'publish':
        Http::ok(SiteContentService::publish($user) + ['message' => 'Published. The public website now shows these changes.']);
    case 'discard':
        Http::ok(SiteContentService::discard() + ['message' => 'Unpublished changes were discarded.']);
}
Http::error(422, 'UNKNOWN_ACTION', 'Unknown action.');

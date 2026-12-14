<?php
/*
 * Website Content: everything an administrator can edit on the public pages.
 *
 * Storage (existing store_settings table, two JSON documents):
 *   site_content_draft      saved from the editor; only admins can preview it
 *   site_content_published  what visitors see
 * Defaults come from public/assets/data/site-content.json, which the static
 * preview also uses, so there is one source of default text.
 *
 * Workflow: save a section to the draft -> preview -> publish (copies the draft
 * to published, in one database transaction) or discard the draft.
 *
 * Every value is validated against SPEC below. Unknown keys are dropped.
 * Text is stored as plain text and must be escaped when shown (the frontend
 * only ever uses textContent / escaped templates).
 */
declare(strict_types=1);

final class SiteContentService
{
    public const DRAFT_KEY = 'site_content_draft';
    public const PUBLISHED_KEY = 'site_content_published';
    private const MAX_DOCUMENT_BYTES = 60000; // store_settings.setting_value is TEXT (64 KB)

    public const ICONS = [
        'clock', 'shopping-basket', 'house', 'store', 'package', 'banknote', 'phone',
        'map-pin', 'wallet', 'users', 'receipt', 'circle-check', 'landmark', 'info',
    ];
    public const LINKS = ['products.html', 'visit.html', 'index.html#categories', 'cart.html'];

    /*
     * Spec node formats:
     *   ['text', min, max]  ['bool']  ['time']  ['phone']  ['email']  ['image']
     *   ['enum', [values]]  ['object', [field => spec]]
     *   ['items', [field => spec]]          fixed list; items keep their "id" (if any)
     *   ['textList', maxItems, maxLength]   simple list of short texts
     */
    private static function spec(): array
    {
        $sectionHead = ['object', [
            'visible' => ['bool'],
            'eyebrow' => ['text', 0, 40],
            'heading' => ['text', 1, 80],
            'description' => ['text', 0, 200],
        ]];
        return [
            'identity' => ['object', [
                'storeName' => ['text', 1, 60],
                'tagline' => ['text', 0, 40],
                'logoText' => ['text', 1, 2],
                'logoImage' => ['image'],
                'description' => ['text', 0, 300],
            ]],
            'info' => ['object', [
                'address' => ['text', 0, 200],
                'area' => ['text', 0, 80],
                'phone' => ['phone'],
                'email' => ['email'],
                'openDays' => ['text', 0, 60],
                'openingTime' => ['time'],
                'closingTime' => ['time'],
                'closedDays' => ['text', 0, 60],
            ]],
            'hero' => ['object', [
                'visible' => ['bool'],
                'badge' => ['text', 0, 40],
                'heading' => ['text', 1, 90],
                'highlight' => ['text', 0, 40],
                'description' => ['text', 0, 260],
                'image' => ['image'],
                'imageAlt' => ['text', 0, 160],
                'searchPlaceholder' => ['text', 0, 60],
                'buttonLabel' => ['text', 1, 30],
                'buttonLink' => ['enum', self::LINKS],
            ]],
            'sections' => ['object', [
                'highlights' => ['object', [
                    'visible' => ['bool'],
                    'eyebrow' => ['text', 0, 40],
                    'heading' => ['text', 1, 80],
                ]],
                'categories' => $sectionHead,
                'featured' => $sectionHead,
            ]],
            'highlights' => ['items', [
                'title' => ['text', 1, 50],
                'description' => ['text', 0, 160],
                'icon' => ['enum', self::ICONS],
                'visible' => ['bool'],
            ]],
            'storeSection' => ['object', [
                'visible' => ['bool'],
                'eyebrow' => ['text', 0, 40],
                'heading' => ['text', 1, 80],
                'description' => ['text', 0, 300],
                'buttonLabel' => ['text', 1, 30],
                'image' => ['image'],
                'imageAlt' => ['text', 0, 160],
            ]],
            'visitPage' => ['object', [
                'eyebrow' => ['text', 0, 40],
                'heading' => ['text', 1, 80],
                'description' => ['text', 0, 300],
                'photosHeading' => ['text', 1, 60],
                'photosDescription' => ['text', 0, 160],
                'photos' => ['items', [
                    'image' => ['image'],
                    'alt' => ['text', 0, 160],
                ]],
                'landmarksHeading' => ['text', 1, 60],
                'landmarksDescription' => ['text', 0, 160],
                'landmarks' => ['textList', 5, 80],
            ]],
            'footer' => ['object', [
                'visible' => ['bool'],
                'description' => ['text', 0, 200],
                'copyright' => ['text', 0, 80],
                'showContact' => ['bool'],
                'links' => ['object', [
                    'visit' => ['bool'],
                    'products' => ['bool'],
                    'login' => ['bool'],
                ]],
            ]],
            'navigation' => ['items', [
                'label' => ['text', 1, 20],
                'visible' => ['bool'],
            ]],
            'appearance' => ['object', [
                'highlightColor' => ['enum', ['deep', 'orange']],
                'banigStripe' => ['bool'],
            ]],
        ];
    }

    public static function sections(): array
    {
        return array_keys(self::spec());
    }

    // ------------------------------------------------------------ reading

    public static function defaults(): array
    {
        static $defaults = null;
        if ($defaults === null) {
            $json = file_get_contents(PUBLIC_ROOT . '/assets/data/site-content.json');
            $defaults = json_decode($json, true, 64, JSON_THROW_ON_ERROR);
        }
        return $defaults;
    }

    /** What visitors see: published values over defaults. */
    public static function published(): array
    {
        return self::normalize(self::decode(StoreSettings::get(self::PUBLISHED_KEY)));
    }

    /** Editor state: draft (or published when there is no draft) plus status. */
    public static function editorState(): array
    {
        $draftRaw = StoreSettings::get(self::DRAFT_KEY);
        $publishedRaw = StoreSettings::get(self::PUBLISHED_KEY);
        $draftDoc = self::decode($draftRaw);
        $publishedDoc = self::decode($publishedRaw);
        return [
            'draft' => self::normalize($draftRaw === null ? $publishedDoc : $draftDoc),
            'hasDraft' => $draftRaw !== null,
            'draftSavedAt' => $draftDoc['_meta']['updatedAt'] ?? null,
            'publishedAt' => $publishedDoc['_meta']['publishedAt'] ?? null,
        ];
    }

    /** Preview content for admins: the draft if there is one. */
    public static function preview(): array
    {
        return self::editorState()['draft'];
    }

    // ------------------------------------------------------------ writing

    /** Validates one section and saves it into the draft. Other sections are untouched. */
    public static function saveSection(string $section, $data, array $user): array
    {
        $spec = self::spec();
        if (!isset($spec[$section])) {
            Http::error(422, 'UNKNOWN_SECTION', 'Unknown content section.');
        }

        for ($attempt = 0; $attempt < 3; $attempt++) {
            $draftRaw = StoreSettings::get(self::DRAFT_KEY);
            $base = self::normalize(self::decode($draftRaw ?? StoreSettings::get(self::PUBLISHED_KEY)));

            $errors = [];
            $clean = self::validate($spec[$section], $data, $base[$section], $section, true, $errors);
            $clean = self::applyRules($section, $clean, $errors);
            if ($errors) {
                Http::error(422, 'VALIDATION_FAILED', 'Some fields need attention.', $errors);
            }

            $document = $base;
            $document[$section] = $clean;
            $document['_meta'] = [
                'revision' => bin2hex(random_bytes(8)),
                'updatedBy' => $user['id'],
                'updatedAt' => gmdate('c'),
            ];
            if (StoreSettings::compareAndSwap(self::DRAFT_KEY, $draftRaw, self::encode($document))) {
                return self::editorState();
            }
        }
        Http::error(409, 'CONTENT_CHANGED', 'Someone else saved changes at the same time. Reload and try again.');
    }

    /** Copies the draft to the public website in one transaction, then removes the draft. */
    public static function publish(array $user): array
    {
        $pdo = db();
        for ($attempt = 0; $attempt < 3; $attempt++) {
            $draftRaw = StoreSettings::get(self::DRAFT_KEY);
            if ($draftRaw === null) {
                Http::error(409, 'NOTHING_TO_PUBLISH', 'There are no saved changes to publish.');
            }
            $publishedRaw = StoreSettings::get(self::PUBLISHED_KEY);
            $document = self::normalize(self::decode($draftRaw));
            $document['_meta'] = [
                'revision' => bin2hex(random_bytes(8)),
                'publishedBy' => $user['id'],
                'publishedAt' => gmdate('c'),
            ];

            $pdo->beginTransaction();
            try {
                $ok = StoreSettings::compareAndSwap(self::PUBLISHED_KEY, $publishedRaw, self::encode($document))
                    && StoreSettings::compareAndSwap(self::DRAFT_KEY, $draftRaw, null);
                if ($ok) {
                    $pdo->commit();
                    self::cleanupUploads();
                    return self::editorState();
                }
                $pdo->rollBack();
            } catch (Throwable $error) {
                $pdo->rollBack();
                throw $error; // published content is unchanged
            }
        }
        Http::error(409, 'CONTENT_CHANGED', 'Someone else changed the content at the same time. Reload and try again.');
    }

    /** Throws away unpublished changes. The public website is not affected. */
    public static function discard(): array
    {
        $draftRaw = StoreSettings::get(self::DRAFT_KEY);
        if ($draftRaw !== null && !StoreSettings::compareAndSwap(self::DRAFT_KEY, $draftRaw, null)) {
            Http::error(409, 'CONTENT_CHANGED', 'Someone else changed the draft at the same time. Reload and try again.');
        }
        self::cleanupUploads();
        return self::editorState();
    }

    /** Removes uploaded images that no draft, published content, or category uses. */
    public static function cleanupUploads(): void
    {
        $paths = [];
        foreach ([self::DRAFT_KEY, self::PUBLISHED_KEY] as $key) {
            $document = self::normalize(self::decode(StoreSettings::get($key)));
            $paths[] = $document['identity']['logoImage'];
            $paths[] = $document['hero']['image'];
            $paths[] = $document['storeSection']['image'];
            foreach ($document['visitPage']['photos'] as $photo) {
                $paths[] = $photo['image'];
            }
        }
        foreach (db()->query('SELECT image_path FROM categories WHERE image_path IS NOT NULL') as $row) {
            $paths[] = $row['image_path'];
        }
        // Product photos (archived products keep theirs, so restoring one keeps its photo).
        foreach (db()->query('SELECT image_path FROM products WHERE image_path IS NOT NULL') as $row) {
            $paths[] = $row['image_path'];
        }
        UploadService::cleanup(array_values(array_filter($paths)));
    }

    // ------------------------------------------------------------ validation

    /** Fills every section from $stored, falling back to defaults for anything missing or invalid. */
    private static function normalize(?array $stored): array
    {
        $stored = $stored ?? [];
        $defaults = self::defaults();
        $content = [];
        foreach (self::spec() as $section => $spec) {
            $ignored = [];
            $value = self::validate($spec, $stored[$section] ?? $defaults[$section], $defaults[$section], $section, false, $ignored);
            $content[$section] = self::applyRules($section, $value, $ignored);
        }
        return $content;
    }

    /**
     * Returns a clean copy of $value shaped like $spec.
     * Missing fields keep $fallback. Invalid fields: in strict mode an error is
     * recorded under their dotted path; otherwise $fallback is used silently.
     */
    private static function validate(array $spec, $value, $fallback, string $path, bool $strict, array &$errors)
    {
        $fail = static function (string $message) use (&$errors, $path, $strict, $fallback) {
            if ($strict) {
                $errors[$path] = $message;
            }
            return $fallback;
        };

        switch ($spec[0]) {
            case 'object':
                if (!is_array($value) || (array_is_list($value) && $value !== [])) {
                    return $fail('Invalid value.');
                }
                $clean = [];
                foreach ($spec[1] as $field => $fieldSpec) {
                    $clean[$field] = array_key_exists($field, $value)
                        ? self::validate($fieldSpec, $value[$field], $fallback[$field], "$path.$field", $strict, $errors)
                        : $fallback[$field];
                }
                return $clean;

            case 'items':
                // Same items as the fallback (matched by id when items have one; otherwise by position).
                if (!is_array($value) || !array_is_list($value) || count($value) !== count($fallback)) {
                    return $fail('Invalid list.');
                }
                $hasIds = isset($fallback[0]['id']);
                $byId = [];
                foreach ($fallback as $item) {
                    if ($hasIds) {
                        $byId[$item['id']] = $item;
                    }
                }
                $clean = [];
                foreach ($value as $index => $item) {
                    if (!is_array($item)) {
                        return $fail('Invalid list.');
                    }
                    if ($hasIds) {
                        $id = $item['id'] ?? null;
                        if (!is_string($id) || !isset($byId[$id])) {
                            return $fail('Invalid list.');
                        }
                        $base = $byId[$id];
                        unset($byId[$id]); // each id once
                    } else {
                        $base = $fallback[$index];
                    }
                    $entry = $hasIds ? ['id' => $base['id']] : [];
                    foreach ($spec[1] as $field => $fieldSpec) {
                        $entry[$field] = array_key_exists($field, $item)
                            ? self::validate($fieldSpec, $item[$field], $base[$field], "$path.$index.$field", $strict, $errors)
                            : $base[$field];
                    }
                    $clean[] = $entry;
                }
                return $clean;

            case 'textList':
                [, $maxItems, $maxLength] = $spec;
                if (!is_array($value) || !array_is_list($value) || count($value) > $maxItems) {
                    return $fail("Up to $maxItems entries.");
                }
                $clean = [];
                foreach ($value as $index => $text) {
                    $text = is_string($text) ? self::cleanText($text) : null;
                    if ($text === null || mb_strlen($text) > $maxLength) {
                        if ($strict) {
                            $errors["$path.$index"] = "Use up to $maxLength characters.";
                        }
                        continue;
                    }
                    if ($text !== '') {
                        $clean[] = $text;
                    }
                }
                return $clean;

            case 'text':
                [, $min, $max] = $spec;
                if (!is_string($value)) {
                    return $fail('Enter text.');
                }
                $text = self::cleanText($value);
                $length = mb_strlen($text);
                if ($length < $min) {
                    return $fail('This field is required.');
                }
                if ($length > $max) {
                    return $fail("Use up to $max characters.");
                }
                return $text;

            case 'bool':
                return is_bool($value) ? $value : $fail('Invalid value.');

            case 'enum':
                return is_string($value) && in_array($value, $spec[1], true) ? $value : $fail('Choose one of the options.');

            case 'time':
                if ($value === '') {
                    return '';
                }
                return is_string($value) && preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $value)
                    ? $value : $fail('Use a time like 07:00.');

            case 'phone':
                if ($value === '') {
                    return '';
                }
                return is_string($value) && preg_match('/^[0-9+()\- ]{7,20}$/', trim($value))
                    ? trim($value) : $fail('Use digits, spaces, +, - or brackets (7-20 characters).');

            case 'email':
                if ($value === '') {
                    return '';
                }
                return is_string($value) && strlen($value) <= 190 && filter_var(trim($value), FILTER_VALIDATE_EMAIL)
                    ? trim($value) : $fail('Enter a valid email address.');

            case 'image':
                if ($value === '' || $value === null) {
                    return '';
                }
                return is_string($value) && self::isAllowedImage($value) ? $value : $fail('Upload the image again.');
        }
        throw new LogicException('Unknown spec type ' . $spec[0]);
    }

    /** Cross-field rules. */
    private static function applyRules(string $section, array $value, array &$errors): array
    {
        if ($section === 'hero' && $value['highlight'] !== ''
            && mb_stripos($value['heading'], $value['highlight']) === false) {
            $errors['hero.highlight'] = 'The highlighted words must appear in the heading.';
            $value['highlight'] = '';
        }
        if ($section === 'info' && (($value['openingTime'] === '') !== ($value['closingTime'] === ''))) {
            $errors['info.closingTime'] = 'Set both the opening and the closing time, or neither.';
        }
        if ($section === 'navigation') {
            foreach ($value as $index => $item) {
                // Home and Products are essential routes and always stay visible.
                if (in_array($item['id'], ['home', 'products'], true) && $item['visible'] !== true) {
                    $errors["navigation.$index.visible"] = 'Home and Products must stay visible.';
                    $value[$index]['visible'] = true;
                }
            }
        }
        return $value;
    }

    /** Only images shipped with the site or uploaded through UploadService. */
    private static function isAllowedImage(string $path): bool
    {
        if (str_contains($path, '..') || str_contains($path, '\\')) {
            return false;
        }
        $isBundled = preg_match('#^assets/images/(?!uploads/)[a-z0-9/_-]+\.(webp|png|jpe?g)$#', $path) === 1;
        if (!$isBundled && !UploadService::isUploadPath($path)) {
            return false;
        }
        return is_file(PUBLIC_ROOT . '/' . $path);
    }

    /** One line of plain text: no control characters, collapsed whitespace. */
    private static function cleanText(string $text): string
    {
        if (!mb_check_encoding($text, 'UTF-8')) {
            return '';
        }
        $text = preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $text);
        return trim(preg_replace('/\s{2,}/u', ' ', $text));
    }

    private static function decode(?string $raw): ?array
    {
        if ($raw === null) {
            return null;
        }
        $data = json_decode($raw, true, 64);
        return is_array($data) ? $data : null;
    }

    private static function encode(array $document): string
    {
        $json = json_encode($document, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        if (strlen($json) > self::MAX_DOCUMENT_BYTES) {
            Http::error(413, 'CONTENT_TOO_LARGE', 'The content is too long to save.');
        }
        return $json;
    }

    /** Public view without internal metadata. */
    public static function withoutMeta(array $content): array
    {
        unset($content['_meta']);
        return $content;
    }
}

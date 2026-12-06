<?php
/*
 * Catalogue data for the public website and category editing for admins.
 * Product availability always comes from the inventory table
 * (on hand minus reserved), never from a stored flag.
 */
declare(strict_types=1);

final class CatalogService
{
    /** Visible categories and their active products, in display order. */
    public static function publicCatalog(): array
    {
        $categories = db()->query(
            'SELECT id, name, slug, description, image_path, sort_order
             FROM categories WHERE is_active = 1 ORDER BY sort_order, name'
        )->fetchAll();

        $products = db()->query(
            'SELECT p.id, p.sku, p.name, p.unit, p.selling_price, p.image_path, c.slug AS category_slug,
                    COALESCE(i.quantity_on_hand - i.quantity_reserved, 0) AS available
             FROM products p
             JOIN categories c ON c.id = p.category_id AND c.is_active = 1
             LEFT JOIN inventory i ON i.product_id = p.id
             WHERE p.is_active = 1
             ORDER BY c.sort_order, p.name'
        )->fetchAll();

        return [
            'categories' => array_map([self::class, 'publicCategory'], $categories),
            'products' => array_map(static fn (array $p): array => [
                'id' => (string) $p['id'],
                'sku' => $p['sku'],
                'name' => $p['name'],
                'unit' => $p['unit'],
                'price' => (float) $p['selling_price'],
                'categoryId' => $p['category_slug'],
                'image' => self::productImage($p['image_path']),
                'inStock' => (int) $p['available'] > 0,
            ], $products),
        ];
    }

    /** Every category (visible or not) with its product count, for the editor. */
    public static function adminCategories(): array
    {
        $rows = db()->query(
            'SELECT c.id, c.name, c.slug, c.description, c.image_path, c.sort_order, c.is_active,
                    (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
             FROM categories c ORDER BY c.sort_order, c.name'
        )->fetchAll();
        return array_map(static fn (array $c): array => self::publicCategory($c) + [
            'dbId' => (int) $c['id'],
            'visible' => (int) $c['is_active'] === 1,
            'productCount' => (int) $c['product_count'],
        ], $rows);
    }

    /** Updates one category's website fields. The slug (used in links) never changes. */
    public static function updateCategory(array $input): array
    {
        $errors = [];
        $id = $input['id'] ?? null;
        if (!is_int($id) || $id < 1) {
            Http::error(422, 'VALIDATION_FAILED', 'Unknown category.');
        }

        $name = is_string($input['name'] ?? null) ? trim(preg_replace('/\s+/u', ' ', $input['name'])) : '';
        if ($name === '' || mb_strlen($name) > 100) {
            $errors['name'] = 'Enter a name of up to 100 characters.';
        }
        $description = is_string($input['description'] ?? null)
            ? trim(preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $input['description'])) : '';
        if (mb_strlen($description) > 300) {
            $errors['description'] = 'Use up to 300 characters.';
        }
        $image = $input['image'] ?? '';
        if (!is_string($image) || ($image !== '' && (!UploadService::isUploadPath($image)
            || !is_file(PUBLIC_ROOT . '/' . $image)))) {
            $errors['image'] = 'Upload the image again.';
        }
        $sortOrder = $input['sortOrder'] ?? null;
        if (!is_int($sortOrder) || $sortOrder < 0 || $sortOrder > 9999) {
            $errors['sortOrder'] = 'Use a whole number from 0 to 9999.';
        }
        $visible = $input['visible'] ?? null;
        if (!is_bool($visible)) {
            $errors['visible'] = 'Invalid value.';
        }
        if ($errors) {
            Http::error(422, 'VALIDATION_FAILED', 'Some fields need attention.', $errors);
        }

        $statement = db()->prepare(
            'UPDATE categories SET name = ?, description = ?, image_path = ?, sort_order = ?, is_active = ?
             WHERE id = ?'
        );
        try {
            $statement->execute([$name, $description === '' ? null : $description,
                $image === '' ? null : $image, $sortOrder, $visible ? 1 : 0, $id]);
        } catch (PDOException $error) {
            if ($error->getCode() === '23000') {
                Http::error(409, 'DUPLICATE_NAME', 'Another category already uses this name.', ['name' => 'Already used.']);
            }
            throw $error;
        }
        if ($statement->rowCount() !== 1) {
            Http::error(404, 'NOT_FOUND', 'This category no longer exists.');
        }
        SiteContentService::cleanupUploads();
        return self::adminCategories();
    }

    private static function publicCategory(array $c): array
    {
        return [
            'id' => $c['slug'],
            'name' => $c['name'],
            'description' => $c['description'] ?? '',
            'image' => $c['image_path'] ?? '',
            'sortOrder' => (int) $c['sort_order'],
        ];
    }

    /** Seeded products store a bare file name from assets/images/products/. */
    private static function productImage(?string $path): string
    {
        if ($path === null || $path === '') {
            return '';
        }
        return str_contains($path, '/') ? $path : 'assets/images/products/' . $path;
    }
}

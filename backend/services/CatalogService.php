<?php
/*
 * Catalogue data for the public website and category management for admins.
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
            'SELECT p.id, p.sku, p.name, p.description, p.unit, p.selling_price, p.image_path, c.slug AS category_slug,
                    COALESCE(i.quantity_on_hand - i.quantity_reserved, 0) AS available
             FROM products p
             JOIN categories c ON c.id = p.category_id AND c.is_active = 1
             LEFT JOIN inventory i ON i.product_id = p.id
             WHERE p.is_active = 1
             ORDER BY c.sort_order, p.name'
        )->fetchAll();
        $demo = ProductService::demoSkus();

        return [
            'categories' => array_map([self::class, 'publicCategory'], $categories),
            'products' => array_map(static fn (array $p): array => [
                'id' => (string) $p['id'],
                'sku' => $p['sku'],
                'name' => $p['name'],
                'description' => $p['description'] ?? '',
                'unit' => $p['unit'],
                'price' => Money::fromDb($p['selling_price']),
                'demoPrice' => isset($demo[$p['sku']]),
                'categoryId' => $p['category_slug'],
                'image' => ProductService::imageUrl($p['image_path']),
                // Units that can still be ordered (on hand minus reserved for other orders).
                'available' => max(0, (int) $p['available']),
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

    /** Adds a category. The slug (used in links) is made from the name unless given. */
    public static function createCategory(array $input): array
    {
        $errors = [];
        $name = Input::text($input, 'name', $errors, 100, 2);
        $description = Input::longText($input, 'description', $errors, 300);
        $slug = $input['slug'] ?? '';
        $slug = is_string($slug) && trim($slug) !== '' ? strtolower(trim($slug)) : self::slugify((string) $name);
        if (!preg_match('/^[a-z0-9]+(-[a-z0-9]+)*$/', $slug) || strlen($slug) > 110) {
            $errors['slug'] = 'Use lowercase letters, numbers and dashes, like "canned-goods".';
        }
        $sortOrder = array_key_exists('sortOrder', $input)
            ? Input::int($input, 'sortOrder', $errors, 0, 9999)
            : (int) Db::value('SELECT COALESCE(MAX(sort_order), 0) + 1 FROM categories');
        $visible = Input::bool($input, 'visible', $errors, true);
        if ($errors) {
            throw AppError::validation($errors);
        }
        try {
            Db::insert('INSERT INTO categories (name, slug, description, sort_order, is_active) VALUES (?, ?, ?, ?, ?)',
                [$name, $slug, $description === '' ? null : $description, $sortOrder, $visible ? 1 : 0]);
        } catch (PDOException $error) {
            if (Db::isDuplicate($error)) {
                throw AppError::conflict('DUPLICATE_CATEGORY', 'Another category already uses this name or link name.',
                    ['name' => 'Name or link name already used.']);
            }
            throw $error;
        }
        return self::adminCategories();
    }

    /** Deletes a category that has no products (archived ones included). */
    public static function deleteCategory(int $id): array
    {
        Db::transaction(static function () use ($id): void {
            $category = Db::one('SELECT id FROM categories WHERE id = ?' . Db::forUpdate(), [$id]);
            if ($category === null) {
                throw AppError::notFound('This category no longer exists.');
            }
            $count = (int) Db::value('SELECT COUNT(*) FROM products WHERE category_id = ?', [$id]);
            if ($count > 0) {
                throw AppError::conflict('CATEGORY_IN_USE',
                    "This category still has $count product(s). Move them to another category first, or hide the category instead.");
            }
            Db::run('DELETE FROM categories WHERE id = ?', [$id]);
        });
        SiteContentService::cleanupUploads();
        return self::adminCategories();
    }

    private static function slugify(string $name): string
    {
        $slug = strtolower(trim(preg_replace('/[^A-Za-z0-9]+/', '-', iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $name) ?: $name) ?? '', '-'));
        return $slug !== '' ? substr($slug, 0, 100) : 'category-' . bin2hex(random_bytes(3));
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
}

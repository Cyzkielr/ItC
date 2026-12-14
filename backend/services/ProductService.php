<?php
/*
 * Products (Admin > Products): list, add, edit, archive/delete, restore.
 *
 * - Every product has exactly one inventory row, created with it (0 in stock).
 *   Stock is never edited here: it changes only through InventoryService,
 *   orders and POS sales, so every change has a stock movement.
 * - "Delete" removes a product only if nothing ever referenced it (no sales,
 *   reservations or stock movements). Otherwise it is archived (is_active = 0):
 *   hidden from the store and the POS, but kept for receipts and reports.
 * - Demo prices: the seeded prices are placeholders. Their SKUs are listed in
 *   store_settings 'demo_price_skus'; a product stops being "demo" as soon as
 *   an admin saves a different price.
 */
declare(strict_types=1);

final class ProductService
{
    private const DEMO_KEY = 'demo_price_skus';

    /** Every product (active and archived) with stock figures, for Admin > Products and Inventory. */
    public static function adminList(): array
    {
        $rows = Db::all(
            'SELECT p.id, p.sku, p.name, p.description, p.unit, p.selling_price, p.image_path, p.is_active,
                    p.created_at, p.updated_at, c.id AS category_db_id, c.slug AS category_slug, c.name AS category_name,
                    c.is_active AS category_visible,
                    COALESCE(i.quantity_on_hand, 0) AS on_hand, COALESCE(i.quantity_reserved, 0) AS reserved,
                    COALESCE(i.low_stock_threshold, 0) AS threshold
             FROM products p
             JOIN categories c ON c.id = p.category_id
             LEFT JOIN inventory i ON i.product_id = p.id
             ORDER BY p.is_active DESC, c.sort_order, c.name, p.name'
        );
        $demo = self::demoSkus();
        return array_map(static fn (array $p): array => self::adminProduct($p, $demo), $rows);
    }

    public static function find(int $id): ?array
    {
        foreach (self::adminList() as $product) {
            if ($product['dbId'] === $id) {
                return $product;
            }
        }
        return null;
    }

    public static function create(array $input): array
    {
        $clean = self::validate($input, null);
        $id = self::withUniqueSku(static function () use ($clean): int {
            return Db::transaction(static function () use ($clean): int {
                $sku = $clean['sku'] !== '' ? $clean['sku'] : References::nextSku();
                $now = Db::now();
                $id = Db::insert(
                    'INSERT INTO products (category_id, sku, name, description, unit, selling_price, image_path, is_active, created_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    [$clean['categoryDbId'], $sku, $clean['name'], $clean['description'] ?: null, $clean['unit'],
                        Money::toDecimal($clean['priceCents']), $clean['image'] ?: null, $clean['active'] ? 1 : 0, $now]
                );
                Db::insert(
                    'INSERT INTO inventory (product_id, quantity_on_hand, quantity_reserved, low_stock_threshold, updated_at)
                     VALUES (?, 0, 0, ?, ?)',
                    [$id, $clean['threshold'], $now]
                );
                return $id;
            });
        });
        return self::find($id);
    }

    public static function update(array $input): array
    {
        $id = Input::id($input['id'] ?? null);
        if ($id === null) {
            throw AppError::notFound('This product no longer exists.');
        }
        $clean = self::validate($input, $id);
        self::withUniqueSku(static function () use ($id, $clean): void {
            Db::transaction(static function () use ($id, $clean): void {
                $current = Db::one('SELECT id, sku, selling_price FROM products WHERE id = ?' . Db::forUpdate(), [$id]);
                if ($current === null) {
                    throw AppError::notFound('This product no longer exists. Refresh the list.');
                }
                $sku = $clean['sku'] !== '' ? $clean['sku'] : $current['sku'];
                $now = Db::now();
                Db::run(
                    'UPDATE products SET category_id = ?, sku = ?, name = ?, description = ?, unit = ?, selling_price = ?,
                            image_path = ?, is_active = ?, updated_at = ?
                     WHERE id = ?',
                    [$clean['categoryDbId'], $sku, $clean['name'], $clean['description'] ?: null, $clean['unit'],
                        Money::toDecimal($clean['priceCents']), $clean['image'] ?: null, $clean['active'] ? 1 : 0, $now, $id]
                );
                if ($clean['threshold'] !== null) {
                    Db::run('UPDATE inventory SET low_stock_threshold = ?, updated_at = ? WHERE product_id = ?',
                        [$clean['threshold'], $now, $id]);
                }
                $priceChanged = Money::toCents($current['selling_price']) !== $clean['priceCents'];
                self::updateDemoList($current['sku'], $priceChanged ? null : $sku);
            });
        });
        SiteContentService::cleanupUploads();
        return self::find($id);
    }

    /** Deletes a never-used product, otherwise archives it. Returns 'deleted' or 'archived'. */
    public static function remove(int $id): string
    {
        $result = Db::transaction(static function () use ($id): string {
            $product = Db::one('SELECT id, sku FROM products WHERE id = ?' . Db::forUpdate(), [$id]);
            if ($product === null) {
                throw AppError::notFound('This product no longer exists. Refresh the list.');
            }
            $stock = Db::one('SELECT quantity_on_hand, quantity_reserved FROM inventory WHERE product_id = ?' . Db::forUpdate(), [$id]);
            $used = (int) Db::value(
                'SELECT (SELECT COUNT(*) FROM transaction_items WHERE product_id = ?)
                      + (SELECT COUNT(*) FROM inventory_reservations WHERE product_id = ?)
                      + (SELECT COUNT(*) FROM stock_movements WHERE product_id = ?)',
                [$id, $id, $id]
            );
            $hasStock = $stock !== null && ((int) $stock['quantity_on_hand'] > 0 || (int) $stock['quantity_reserved'] > 0);
            if ($used > 0 || $hasStock) {
                Db::run('UPDATE products SET is_active = 0, updated_at = ? WHERE id = ?', [Db::now(), $id]);
                return 'archived';
            }
            Db::run('DELETE FROM inventory WHERE product_id = ?', [$id]);
            Db::run('DELETE FROM products WHERE id = ?', [$id]);
            self::updateDemoList($product['sku'], null);
            return 'deleted';
        });
        SiteContentService::cleanupUploads();
        return $result;
    }

    public static function setActive(int $id, bool $active): array
    {
        $changed = Db::run('UPDATE products SET is_active = ?, updated_at = ? WHERE id = ?', [$active ? 1 : 0, Db::now(), $id]);
        $product = self::find($id);
        if ($changed === 0 && $product === null) {
            throw AppError::notFound('This product no longer exists. Refresh the list.');
        }
        return $product;
    }

    /** SKUs whose price is still the seeded demo value. */
    public static function demoSkus(): array
    {
        $list = json_decode(StoreSettings::get(self::DEMO_KEY) ?? '[]', true);
        return is_array($list) ? array_flip(array_filter($list, 'is_string')) : [];
    }

    /** Public image URL path for a stored image value. */
    public static function imageUrl(?string $path): string
    {
        if ($path === null || $path === '') {
            return '';
        }
        return str_contains($path, '/') ? $path : 'assets/images/products/' . $path;
    }

    // ------------------------------------------------------------------ internals

    private static function adminProduct(array $p, array $demo): array
    {
        $onHand = (int) $p['on_hand'];
        $reserved = (int) $p['reserved'];
        $available = $onHand - $reserved;
        return [
            'id' => (string) $p['id'],
            'dbId' => (int) $p['id'],
            'sku' => $p['sku'],
            'name' => $p['name'],
            'description' => $p['description'] ?? '',
            'unit' => $p['unit'],
            'price' => Money::fromDb($p['selling_price']),
            'demoPrice' => isset($demo[$p['sku']]),
            'categoryId' => $p['category_slug'],
            'categoryDbId' => (int) $p['category_db_id'],
            'categoryName' => $p['category_name'],
            'categoryVisible' => (int) $p['category_visible'] === 1,
            'image' => self::imageUrl($p['image_path']),
            'active' => (int) $p['is_active'] === 1,
            'onHand' => $onHand,
            'reserved' => $reserved,
            'available' => $available,
            'lowStockThreshold' => (int) $p['threshold'],
            'lowStock' => $available <= (int) $p['threshold'],
            'inStock' => $available > 0,
            'createdAt' => $p['created_at'],
            'updatedAt' => $p['updated_at'],
        ];
    }

    private static function validate(array $input, ?int $id): array
    {
        $errors = [];
        $name = Input::text($input, 'name', $errors, 180, 2);
        $unit = Input::text($input, 'unit', $errors, 60, 1);
        $description = Input::longText($input, 'description', $errors, 1000);
        $priceCents = Input::money($input, 'price', $errors);
        $active = Input::bool($input, 'active', $errors, true);

        $sku = $input['sku'] ?? '';
        $sku = is_string($sku) ? strtoupper(trim($sku)) : null;
        if ($sku === null || ($sku !== '' && !preg_match('/^[A-Z0-9][A-Z0-9._-]{0,79}$/', $sku))) {
            $errors['sku'] = 'Use letters, numbers, dashes or dots (up to 80), or leave it empty for an automatic code.';
        }

        $category = null;
        $categoryRef = $input['categoryId'] ?? null;
        if (is_string($categoryRef) && $categoryRef !== '') {
            $category = Db::one('SELECT id FROM categories WHERE slug = ?', [$categoryRef]);
        } elseif (Input::id($categoryRef) !== null) {
            $category = Db::one('SELECT id FROM categories WHERE id = ?', [Input::id($categoryRef)]);
        }
        if ($category === null) {
            $errors['categoryId'] = 'Choose a category.';
        }

        $threshold = null;
        if (array_key_exists('lowStockThreshold', $input) && $input['lowStockThreshold'] !== null && $input['lowStockThreshold'] !== '') {
            $threshold = Input::int($input, 'lowStockThreshold', $errors, 0, 100000);
        } elseif ($id === null) {
            $threshold = (int) (StoreSettings::get('default_low_stock_threshold') ?? 5);
        }

        // Image: '' (none), a fresh product upload, or the product's current image unchanged.
        $image = $input['image'] ?? '';
        $storedImage = '';
        if (!is_string($image)) {
            $errors['image'] = 'Upload the image again.';
        } elseif ($image !== '') {
            $current = $id === null ? null : Db::value('SELECT image_path FROM products WHERE id = ?', [$id]);
            if ($current !== null && $image === self::imageUrl($current)) {
                $storedImage = $current;
            } elseif (UploadService::isUploadPath($image) && str_starts_with(basename($image), 'product-')
                && is_file(PUBLIC_ROOT . '/' . $image)) {
                $storedImage = $image;
            } else {
                $errors['image'] = 'Upload the image again.';
            }
        }

        if ($sku !== null && $sku !== '' && !isset($errors['sku'])) {
            $taken = Db::one('SELECT id, name FROM products WHERE sku = ? AND id <> ?', [$sku, $id ?? 0]);
            if ($taken) {
                $errors['sku'] = $taken['name'] . ' already uses this SKU. Each product needs its own.';
            }
        }
        if ($errors) {
            throw AppError::validation($errors);
        }
        return [
            'name' => $name, 'unit' => $unit, 'description' => $description, 'priceCents' => $priceCents,
            'active' => $active, 'sku' => $sku, 'categoryDbId' => (int) $category['id'],
            'threshold' => $threshold, 'image' => $storedImage,
        ];
    }

    /** Turns a duplicate-SKU race (two admins saving at once) into a field error. */
    private static function withUniqueSku(callable $work)
    {
        try {
            return $work();
        } catch (PDOException $error) {
            if (Db::isDuplicate($error)) {
                throw AppError::conflict('DUPLICATE_SKU', 'Another product already uses this SKU.', ['sku' => 'Already used.']);
            }
            throw $error;
        }
    }

    /** Removes $oldSku from the demo list, or renames it to $keepAs. */
    private static function updateDemoList(string $oldSku, ?string $keepAs): void
    {
        for ($try = 0; $try < 5; $try++) {
            $raw = StoreSettings::get(self::DEMO_KEY);
            $list = json_decode($raw ?? '[]', true);
            if (!is_array($list) || !in_array($oldSku, $list, true)) {
                return;
            }
            $list = array_values(array_filter($list, static fn ($s) => $s !== $oldSku));
            if ($keepAs !== null) {
                $list[] = $keepAs;
            }
            if (StoreSettings::compareAndSwap(self::DEMO_KEY, $raw, json_encode($list))) {
                return;
            }
        }
    }
}

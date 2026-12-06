<?php
/*
 * Concurrency tests — two real database connections at the same time.
 * Run through database/tests/run_tests.sh (after schema, seed and
 * workflow_procedures.sql are loaded into the disposable *_test database).
 *
 * Proves:
 *   C1  SELECT ... FOR UPDATE makes a second session wait for the row lock.
 *   C2  A sale that commits while another sale is waiting cannot be oversold:
 *       the waiting sale re-reads stock after getting the lock and fails.
 *   C3  Two sales of the last unit at the same moment: exactly one succeeds.
 *   C4  Multi-product carts in opposite order do not deadlock.
 *
 * Connection settings come from environment variables (never stored in the
 * project): DB_HOST, DB_PORT, DB_SOCKET, DB_USER, DB_PASS, TEST_DB.
 */
declare(strict_types=1);

if (!extension_loaded('mysqli')) {
    fwrite(STDERR, "SKIPPED: the PHP mysqli extension is not installed.\n");
    exit(3);
}
mysqli_report(MYSQLI_REPORT_OFF);

$database = getenv('TEST_DB') ?: 'sari_sari_store_test';
if (!preg_match('/_test$/', $database)) {
    fwrite(STDERR, "Refusing to run: TEST_DB must end in _test (got '$database').\n");
    exit(2);
}

function connect(string $database): mysqli
{
    $link = mysqli_init();
    $socket = getenv('DB_SOCKET') ?: null;
    $ok = @$link->real_connect(
        getenv('DB_HOST') ?: 'localhost',
        getenv('DB_USER') ?: (getenv('USER') ?: 'root'),
        getenv('DB_PASS') ?: '',
        $database,
        (int) (getenv('DB_PORT') ?: 3306),
        $socket
    );
    if (!$ok) {
        fwrite(STDERR, 'Could not connect: ' . mysqli_connect_error() . "\n");
        exit(2);
    }
    $link->set_charset('utf8mb4');
    return $link;
}

/** Runs one statement and fails loudly on any error. Returns the first row, if any. */
function run(mysqli $link, string $sql): ?array
{
    $result = $link->query($sql);
    if ($result === false) {
        throw new RuntimeException("SQL failed ({$link->errno}): {$link->error}\n  in: $sql");
    }
    $row = null;
    if ($result instanceof mysqli_result) {
        $row = $result->fetch_assoc();
        $result->free();
    }
    flush_results($link);
    return $row;
}

/** CALL statements can return extra result sets; clear them before the next query. */
function flush_results(mysqli $link): void
{
    while ($link->more_results() && $link->next_result()) {
        $extra = $link->store_result();
        if ($extra instanceof mysqli_result) {
            $extra->free();
        }
    }
}

/** Waits for an async query. Returns [errno, error]; errno 0 means success. */
function reap(mysqli $link, float $timeoutSeconds = 15.0): array
{
    $deadline = microtime(true) + $timeoutSeconds;
    while (microtime(true) < $deadline) {
        $read = $error = $reject = [$link];
        if (mysqli_poll($read, $error, $reject, 0, 100000) > 0) {
            $result = $link->reap_async_query();
            $errno = $link->errno;
            $message = $link->error;
            if ($result instanceof mysqli_result) {
                $result->free();
            }
            flush_results($link);
            return [$errno, $message];
        }
    }
    throw new RuntimeException('Timed out waiting for an async query.');
}

/** True if the async query on $link is still running after $seconds. */
function still_waiting(mysqli $link, float $seconds): bool
{
    $read = $error = $reject = [$link];
    $ready = mysqli_poll($read, $error, $reject, 0, (int) ($seconds * 1000000));
    return $ready === 0;
}

$results = [];
function check(string $name, bool $ok, string $detail = ''): void
{
    global $results;
    $results[] = [$name, $ok, $detail];
    printf("%s  %s%s\n", $ok ? 'PASS' : 'FAIL', $name, $ok || $detail === '' ? '' : "  [$detail]");
}

$a = connect($database);
$b = connect($database);

try {
    // ---------- Fixtures (unique per run) ----------
    $run = 'C' . bin2hex(random_bytes(5));
    run($a, "INSERT INTO users (full_name, email, password_hash, role)
             VALUES ('Concurrency Cashier', '$run@example.invalid', '!test-fixture-cannot-login', 'cashier')");
    $cashier = $a->insert_id;
    run($a, "INSERT INTO categories (name, slug) VALUES ('Concurrency $run', 'conc-" . strtolower($run) . "')");
    $category = $a->insert_id;

    $makeProduct = function (string $suffix, int $stock) use ($a, $run, $category, $cashier): int {
        run($a, "INSERT INTO products (category_id, sku, name, unit, selling_price)
                 VALUES ($category, '$run-$suffix', 'Concurrency product $suffix', '1 pc', 5.00)");
        $id = $a->insert_id;
        run($a, "INSERT INTO inventory (product_id, quantity_on_hand, quantity_reserved) VALUES ($id, 0, 0)");
        run($a, "CALL wf_adjust_stock($id, $stock, 'stock_in', $cashier, 'Concurrency fixture')");
        return $id;
    };

    foreach ([$a, $b] as $link) {
        run($link, 'DROP TEMPORARY TABLE IF EXISTS wf_cart');
        run($link, 'CREATE TEMPORARY TABLE wf_cart (product_id BIGINT UNSIGNED PRIMARY KEY, quantity INT NOT NULL)');
    }
    $setCart = function (mysqli $link, array $lines): void {
        run($link, 'DELETE FROM wf_cart');
        foreach ($lines as $productId => $quantity) {
            run($link, "INSERT INTO wf_cart VALUES ($productId, $quantity)");
        }
    };
    $stock = function (int $productId) use ($a): array {
        return run($a, "SELECT quantity_on_hand AS on_hand, quantity_reserved AS reserved
                        FROM inventory WHERE product_id = $productId");
    };

    // ---------- C1: row lock blocks a second session ----------
    $p1 = $makeProduct('P1', 5);
    run($a, 'START TRANSACTION');
    run($a, "SELECT quantity_on_hand FROM inventory WHERE product_id = $p1 FOR UPDATE");
    run($b, 'SET SESSION innodb_lock_wait_timeout = 1');
    run($b, 'START TRANSACTION');
    $blocked = $b->query("SELECT quantity_on_hand FROM inventory WHERE product_id = $p1 FOR UPDATE");
    $errno = $b->errno;
    if ($blocked instanceof mysqli_result) {
        $blocked->free();
    }
    run($b, 'ROLLBACK');
    run($a, 'ROLLBACK');
    check('C1 a locked inventory row makes the second session wait (lock wait timeout 1205)', $errno === 1205, "errno $errno");

    // ---------- C2: sale committed while another sale waits ----------
    $p2 = $makeProduct('P2', 1);
    $setCart($b, [$p2 => 1]);
    run($b, 'SET SESSION innodb_lock_wait_timeout = 15');

    run($a, 'START TRANSACTION');
    run($a, "SELECT quantity_on_hand FROM inventory WHERE product_id = $p2 FOR UPDATE");
    $b->query("CALL wf_pos_sale('POS-$run-C2B', $cashier, 'cash', NULL, @t)", MYSQLI_ASYNC);
    $waited = still_waiting($b, 0.7);

    // Session A sells the last unit inside its open transaction, then commits.
    run($a, "INSERT INTO transactions (order_id, channel, transaction_reference, subtotal, total, cashier_user_id)
             VALUES (NULL, 'pos', 'POS-$run-C2A', 5.00, 5.00, $cashier)");
    $txnA = $a->insert_id;
    run($a, "INSERT INTO transaction_items (transaction_id, product_id, sku_snapshot, name_snapshot, unit_price, quantity, line_total)
             SELECT $txnA, id, sku, name, selling_price, 1, selling_price FROM products WHERE id = $p2");
    run($a, "UPDATE inventory SET quantity_on_hand = quantity_on_hand - 1 WHERE product_id = $p2");
    run($a, "INSERT INTO stock_movements (product_id, user_id, transaction_id, movement_type, quantity_change, reserved_change, notes)
             VALUES ($p2, $cashier, $txnA, 'pos_sale', -1, 0, 'Concurrency test sale A')");
    run($a, "INSERT INTO payments (transaction_id, method, amount, status, verified_by, verified_at)
             VALUES ($txnA, 'cash', 5.00, 'verified', $cashier, NOW())");
    run($a, 'COMMIT');

    [$errnoB, $messageB] = reap($b);
    $after = $stock($p2);
    $sold = run($a, "SELECT COUNT(*) AS n FROM transactions WHERE transaction_reference IN ('POS-$run-C2A', 'POS-$run-C2B')");
    check('C2 the second sale really waited for the lock', $waited);
    check('C2 the waiting sale re-checked stock and failed with INSUFFICIENT_STOCK',
        $errnoB === 1644 && str_contains($messageB, 'INSUFFICIENT_STOCK'), "errno $errnoB: $messageB");
    check('C2 stock never went below zero and only one sale exists',
        (int) $after['on_hand'] === 0 && (int) $sold['n'] === 1,
        "on hand {$after['on_hand']}, sales {$sold['n']}");

    // ---------- C3: two sales of the last unit at the same moment ----------
    $p3 = $makeProduct('P3', 1);
    $setCart($a, [$p3 => 1]);
    $setCart($b, [$p3 => 1]);
    run($a, 'SET SESSION innodb_lock_wait_timeout = 15');
    $a->query("CALL wf_pos_sale('POS-$run-C3A', $cashier, 'cash', NULL, @t)", MYSQLI_ASYNC);
    $b->query("CALL wf_pos_sale('POS-$run-C3B', $cashier, 'cash', NULL, @t)", MYSQLI_ASYNC);
    [$errnoA3] = reap($a);
    [$errnoB3, $messageB3] = reap($b);
    $after = $stock($p3);
    $successes = (int) ($errnoA3 === 0) + (int) ($errnoB3 === 0);
    $loserErrno = $errnoA3 === 0 ? $errnoB3 : $errnoA3;
    check('C3 exactly one of two simultaneous last-unit sales succeeds; the other gets INSUFFICIENT_STOCK',
        $successes === 1 && $loserErrno === 1644, "A errno $errnoA3, B errno $errnoB3");
    check('C3 stock ends at exactly 0', (int) $after['on_hand'] === 0, "on hand {$after['on_hand']}");

    // ---------- C4: opposite cart order does not deadlock ----------
    $p4 = $makeProduct('P4', 50);
    $p5 = $makeProduct('P5', 50);
    $deadlocks = 0;
    $otherErrors = [];
    for ($i = 1; $i <= 5; $i++) {
        $setCart($a, [$p4 => 1, $p5 => 1]);
        $setCart($b, [$p5 => 1, $p4 => 1]);
        $a->query("CALL wf_pos_sale('POS-$run-C4A$i', $cashier, 'cash', NULL, @t)", MYSQLI_ASYNC);
        $b->query("CALL wf_pos_sale('POS-$run-C4B$i', $cashier, 'cash', NULL, @t)", MYSQLI_ASYNC);
        foreach ([reap($a), reap($b)] as [$errno, $message]) {
            if ($errno === 1213) {
                $deadlocks++;
            } elseif ($errno !== 0) {
                $otherErrors[] = "$errno $message";
            }
        }
    }
    $p4After = $stock($p4);
    $p5After = $stock($p5);
    check('C4 no deadlocks in 5 rounds of opposite-order carts', $deadlocks === 0 && !$otherErrors,
        "deadlocks $deadlocks; other errors: " . implode('; ', $otherErrors));
    check('C4 all 10 sales deducted correctly (50 -> 40 each)',
        (int) $p4After['on_hand'] === 40 && (int) $p5After['on_hand'] === 40,
        "P4 {$p4After['on_hand']}, P5 {$p5After['on_hand']}");

    // ---------- Audit still adds up for every concurrency product ----------
    $bad = run($a, "SELECT COUNT(*) AS n FROM (
        SELECT i.product_id FROM inventory i
        JOIN products p ON p.id = i.product_id AND p.category_id = $category
        LEFT JOIN stock_movements m ON m.product_id = i.product_id
        GROUP BY i.product_id, i.quantity_on_hand, i.quantity_reserved
        HAVING COALESCE(SUM(m.quantity_change), 0) <> i.quantity_on_hand
            OR COALESCE(SUM(m.reserved_change), 0) <> i.quantity_reserved) AS unexplained");
    check('C5 stock movements still add up to inventory after concurrent sales', (int) $bad['n'] === 0, "{$bad['n']} products");
} catch (Throwable $error) {
    check('concurrency test run completed without unexpected errors', false, $error->getMessage());
}

$failed = count(array_filter($results, fn ($r) => !$r[1]));
printf("\n%d checks, %d passed, %d failed\n", count($results), count($results) - $failed, $failed);
exit($failed === 0 ? 0 : 1);

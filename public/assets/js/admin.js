/*
 * Tindahan admin pages (public/admin/*.html) — FRONTEND DEMO.
 * Needs data.js, icons.js and core.js loaded first.
 *
 * Each admin page says which screen it is with <main data-admin-page="...">.
 * Tables are drawn from Tindahan.api, so they switch to real data when the API exists.
 * Forms check their fields, then report honestly that nothing could be saved yet.
 *
 * Sections:
 *   1. Table helper (loading, empty and error states, search and filters)
 *   2. Column helpers
 *   3. Screens (one function per admin page)
 *   4. Forms and dialogs
 *   5. Start-up
 */
(function () {
  'use strict';

  const T = window.Tindahan;
  const { $, $$, escapeHTML: esc, money, labels } = T;

  /* ---------- 1. Table helper ---------- */

  /*
   * mountTable(table, { columns, load, filters })
   *   columns: [{ label, cell: (row) => html }]
   *   load:    () => Promise<rows>
   *   filters: optional (row) => boolean, re-checked whenever a toolbar control changes
   * The page's search box (data-table-search) matches any visible text in a row.
   */
  function mountTable(table, { columns, load, filter = () => true, emptyText = 'No records yet.' }) {
    const span = columns.length;
    table.innerHTML = `
      <thead><tr>${columns.map((c) => `<th scope="col">${esc(c.label)}</th>`).join('')}</tr></thead>
      <tbody><tr class="table-state"><td colspan="${span}">Loading…</td></tr></tbody>`;
    const body = table.tBodies[0];
    let rows = [];

    const search = $('[data-table-search]');
    const draw = () => {
      const query = (search?.value || '').trim().toLowerCase();
      const html = rows
        .filter(filter)
        .map((row) => `<tr>${columns.map((c) => `<td>${c.cell(row)}</td>`).join('')}</tr>`)
        .filter((tr) => !query || tr.replace(/<[^>]+>/g, ' ').toLowerCase().includes(query));
      body.innerHTML = html.length
        ? html.join('')
        : `<tr class="table-state"><td colspan="${span}">${
            rows.length ? 'No records match your search or filters.' : esc(emptyText)
          }</td></tr>`;
      hydrateIcons(body);
    };

    load()
      .then((data) => {
        rows = data;
        draw();
      })
      .catch((error) => {
        console.error(error);
        body.innerHTML = `<tr class="table-state is-error"><td colspan="${span}" role="alert">
          Records could not be loaded. Please refresh the page.</td></tr>`;
      });

    return { redraw: draw };
  }

  // Re-draw every table on the page when a toolbar control changes.
  function connectToolbar(tables) {
    $$('[data-table-search], [data-table-filter]').forEach((control) =>
      control.addEventListener(control.type === 'checkbox' ? 'change' : 'input', () =>
        tables.forEach((t) => t.redraw())
      )
    );
  }

  const filterValue = (name) => $(`[data-table-filter="${name}"]`);

  /* ---------- 2. Column helpers ---------- */

  const text = (key) => (row) => esc(row[key] ?? '—');
  const peso = (key) => (row) => money(row[key]);
  const statusBadge = (key, map) => (row) =>
    T.badge(map[row[key]] || row[key] || '—', T.statusTone(row[key]));

  const available = (inv) => inv.onHand - inv.reserved;
  const isLowStock = (inv) => available(inv) <= inv.lowStockThreshold;

  /* ---------- 3. Screens ---------- */

  const screens = {
    async dashboard() {
      const [orders, products, categories, inventory, summary] = await Promise.all([
        T.api.getOrders(),
        T.api.getProducts(),
        T.api.getCategories(),
        T.api.getInventory(),
        T.api.getSalesSummary(),
      ]);
      const today = summary.find((s) => s.period === 'Today');
      const pending = orders.filter((o) => o.status === 'pending').length;
      const lowStock = inventory.filter(isLowStock).length;

      $('#metric-sales').textContent = today ? money(today.pos + today.online) : '—';
      $('#metric-orders').textContent = orders.length;
      $('#metric-orders-note').textContent = `${pending} awaiting confirmation`;
      $('#metric-products').textContent = products.length;
      $('#metric-products-note').textContent = `Across ${categories.length} categories`;
      $('#metric-low-stock').textContent = lowStock;

      return [
        mountTable($('#recent-orders'), {
          columns: [
            { label: 'Order', cell: text('reference') },
            { label: 'Customer', cell: text('customer') },
            { label: 'Time', cell: (o) => esc(T.formatDate(o.createdAt, true)) },
            { label: 'Total', cell: peso('total') },
            { label: 'Status', cell: statusBadge('status', labels.orderStatus) },
            { label: 'Payment', cell: statusBadge('paymentStatus', labels.paymentStatus) },
          ],
          load: () => Promise.resolve(orders),
          emptyText: 'No pickup orders yet.',
        }),
      ];
    },

    async products() {
      const categories = await T.api.getCategories();
      const products = await T.api.getProducts();
      const nameOf = (id) => categories.find((c) => c.id === id)?.name || '—';

      // Fill every category list on the page (toolbar filter and the "Add product" form).
      const options = categories.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
      $$('[data-category-options]').forEach((select) => select.insertAdjacentHTML('beforeend', options));

      return [
        mountTable($('#products-table'), {
          columns: [
            { label: 'SKU', cell: text('sku') },
            { label: 'Product', cell: text('name') },
            { label: 'Category', cell: (p) => esc(nameOf(p.categoryId)) },
            { label: 'Price', cell: peso('price') },
            {
              label: 'Availability',
              cell: (p) => (p.inStock ? T.badge('In stock') : T.badge('Out of stock', 'danger')),
            },
          ],
          load: () => Promise.resolve(products),
          filter: (p) => {
            const wanted = filterValue('category')?.value || 'all';
            return wanted === 'all' || p.categoryId === wanted;
          },
          emptyText: 'No products yet. Add the first one.',
        }),
        mountTable($('#categories-table'), {
          columns: [
            { label: 'Category', cell: text('name') },
            { label: 'Slug', cell: text('id') },
            {
              label: 'Products',
              cell: (c) => String(products.filter((p) => p.categoryId === c.id).length),
            },
          ],
          load: () => Promise.resolve(categories),
          emptyText: 'No categories yet.',
        }),
      ];
    },

    async inventory() {
      const [inventory, products] = await Promise.all([T.api.getInventory(), T.api.getProducts()]);
      const rows = inventory.map((inv) => ({
        ...inv,
        product: products.find((p) => p.id === inv.productId) || { sku: '—', name: 'Unknown product' },
      }));

      const select = $('#adjust-product');
      if (select) {
        select.insertAdjacentHTML(
          'beforeend',
          products.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (${esc(p.sku)})</option>`).join('')
        );
      }

      return [
        mountTable($('#inventory-table'), {
          columns: [
            { label: 'SKU', cell: (r) => esc(r.product.sku) },
            { label: 'Product', cell: (r) => esc(r.product.name) },
            { label: 'On hand', cell: (r) => String(r.onHand) },
            { label: 'Reserved', cell: (r) => String(r.reserved) },
            { label: 'Available', cell: (r) => String(available(r)) },
            {
              label: 'Status',
              cell: (r) => (isLowStock(r) ? T.badge('Low stock', 'warn') : T.badge('In stock')),
            },
          ],
          load: () => Promise.resolve(rows),
          filter: (r) => !filterValue('low-stock')?.checked || isLowStock(r),
          emptyText: 'No stock records yet.',
        }),
      ];
    },

    async orders() {
      return [
        mountTable($('#orders-table'), {
          columns: [
            { label: 'Order', cell: text('reference') },
            { label: 'Customer', cell: text('customer') },
            { label: 'Items', cell: (o) => (o.itemCount == null ? '—' : String(o.itemCount)) },
            { label: 'Total', cell: peso('total') },
            { label: 'Status', cell: statusBadge('status', labels.orderStatus) },
            {
              label: 'Payment',
              cell: (o) =>
                `${esc(labels.paymentMethod[o.paymentMethod] || '—')}<br>` +
                T.badge(labels.paymentStatus[o.paymentStatus] || '—', T.statusTone(o.paymentStatus)),
            },
          ],
          load: T.api.getOrders,
          filter: (o) => {
            const wanted = filterValue('status')?.value || 'all';
            return wanted === 'all' || o.status === wanted;
          },
          emptyText: 'No pickup orders yet.',
        }),
      ];
    },

    async transactions() {
      return [
        mountTable($('#transactions-table'), {
          columns: [
            { label: 'Reference', cell: text('reference') },
            { label: 'Channel', cell: (t) => esc(labels.channel[t.channel] || t.channel) },
            { label: 'Cashier', cell: text('cashier') },
            { label: 'Total', cell: peso('total') },
            { label: 'Status', cell: statusBadge('status', labels.orderStatus) },
          ],
          load: T.api.getTransactions,
          filter: (t) => {
            const wanted = filterValue('channel')?.value || 'all';
            return wanted === 'all' || t.channel === wanted;
          },
          emptyText: 'No transactions recorded yet.',
        }),
      ];
    },

    async payments() {
      const payments = await T.api.getPayments();
      const statusLabel = { pending: 'Pending review', verified: 'Verified', rejected: 'Rejected' };
      return [
        mountTable($('#payments-table'), {
          columns: [
            { label: 'Reference', cell: text('reference') },
            { label: 'Order', cell: text('orderReference') },
            { label: 'Method', cell: (p) => esc(labels.paymentMethod[p.method] || p.method) },
            { label: 'Amount', cell: peso('amount') },
            { label: 'Status', cell: statusBadge('status', statusLabel) },
            {
              label: 'Action',
              cell: (p) =>
                p.status === 'pending'
                  ? `<button class="btn-light" type="button" data-review="${esc(p.reference)}">Review</button>`
                  : '<span class="muted">—</span>',
            },
          ],
          load: () => Promise.resolve(payments),
          filter: (p) => {
            const wanted = filterValue('status')?.value || 'all';
            return wanted === 'all' || p.status === wanted;
          },
          emptyText: 'No payments waiting for review.',
        }),
      ].concat(connectPaymentReview(payments));
    },

    async users() {
      return [
        mountTable($('#users-table'), {
          columns: [
            { label: 'User', cell: text('name') },
            { label: 'Email', cell: text('email') },
            { label: 'Role', cell: (u) => esc(labels.role[u.role] || u.role) },
            { label: 'Created', cell: (u) => esc(T.formatDate(u.createdAt)) },
            { label: 'Status', cell: (u) => (u.active ? T.badge('Active') : T.badge('Inactive', 'danger')) },
          ],
          load: T.api.getUsers,
          filter: (u) => {
            const wanted = filterValue('role')?.value || 'all';
            return wanted === 'all' || u.role === wanted;
          },
          emptyText: 'No user accounts yet.',
        }),
      ];
    },

    async reports() {
      const summary = await T.api.getSalesSummary();
      const table = $('#reports-table');
      const groupSelect = filterValue('group');
      const note = $('#report-note');

      // Period and channel can be shown from the sample summary. Product and category
      // breakdowns need real sales records, so they wait for the backend.
      const views = {
        period: {
          columns: [
            { label: 'Period', cell: text('period') },
            { label: 'POS sales', cell: peso('pos') },
            { label: 'Online sales', cell: peso('online') },
            { label: 'Total', cell: (s) => money(s.pos + s.online) },
            { label: 'Orders', cell: (s) => String(s.orders) },
          ],
          rows: summary,
        },
        channel: {
          columns: [
            { label: 'Channel', cell: text('channel') },
            ...summary.map((s) => ({ label: s.period, cell: (r) => money(r[s.period]) })),
          ],
          rows: [
            Object.fromEntries([['channel', 'POS'], ...summary.map((s) => [s.period, s.pos])]),
            Object.fromEntries([['channel', 'Online pickup'], ...summary.map((s) => [s.period, s.online])]),
          ],
        },
        product: { columns: [{ label: 'Product', cell: text('name') }, { label: 'Sales', cell: peso('total') }], rows: null },
        category: { columns: [{ label: 'Category', cell: text('name') }, { label: 'Sales', cell: peso('total') }], rows: null },
      };

      const show = () => {
        const view = views[groupSelect.value] || views.period;
        note.hidden = view.rows !== null;
        mountTable(table, {
          columns: view.columns,
          load: () => Promise.resolve(view.rows || []),
          emptyText: 'Available once sales are recorded by the store server.',
        });
      };
      groupSelect.addEventListener('change', show);
      show();
      return [];
    },
  };

  /* ---------- 4. Forms and dialogs ---------- */

  const NAME_PATTERN = /\S{2,}/;
  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
  const PRICE_PATTERN = /^\d+(\.\d{1,2})?$/;

  // Field checks for each admin form. Each returns an error message, or '' when fine.
  const FORM_RULES = {
    product: {
      action: 'Saving products',
      rules: {
        'product-name': (v) => (!NAME_PATTERN.test(v) ? 'Enter the product name.' : ''),
        'product-sku': (v) => (!v ? 'Enter a SKU.' : v.length > 80 ? 'SKU is too long.' : ''),
        'product-category': (v) => (!v ? 'Choose a category.' : ''),
        'product-unit': (v) => (!v ? 'Enter the selling unit, for example "1 pack".' : ''),
        'product-price': (v) =>
          !PRICE_PATTERN.test(v) || Number(v) <= 0 ? 'Enter a price above 0, like 18 or 18.50.' : '',
      },
    },
    category: {
      action: 'Saving categories',
      rules: {
        'category-name': (v) => (!NAME_PATTERN.test(v) ? 'Enter the category name.' : ''),
        'category-slug': (v) =>
          !SLUG_PATTERN.test(v) ? 'Use lowercase letters, numbers and dashes, like "canned-goods".' : '',
      },
    },
    stock: {
      action: 'Stock adjustments',
      rules: {
        'adjust-product': (v) => (!v ? 'Choose a product.' : ''),
        'adjust-quantity': (v) =>
          !/^-?\d+$/.test(v) || Number(v) === 0
            ? 'Enter a whole number that is not 0. Use a minus sign to remove stock.'
            : '',
        'adjust-reason': (v) => (v.length < 3 ? 'Say why the stock changed.' : ''),
      },
    },
    user: {
      action: 'Creating accounts',
      rules: {
        'user-name': (v) => (!NAME_PATTERN.test(v) ? 'Enter the full name.' : ''),
        'user-email': (v) => (!EMAIL_PATTERN.test(v) ? 'Enter a valid email address.' : ''),
        'user-role': (v) => (!['cashier', 'admin'].includes(v) ? 'Choose a staff role.' : ''),
      },
    },
  };

  const showFormStatus = (form, message) => {
    const status = $('.form-status', form);
    status.innerHTML = `${icon('triangle-alert')}<span>${esc(message)}</span>`;
    status.hidden = false;
  };

  function connectForms() {
    // Buttons with data-open-dialog="id" open that dialog with a clean form.
    document.addEventListener('click', (e) => {
      const opener = e.target.closest('[data-open-dialog]');
      if (!opener) return;
      const dialog = document.getElementById(opener.dataset.openDialog);
      const form = $('form', dialog);
      if (form) {
        form.reset();
        $$('.field', form).forEach((f) => T.setFieldError(f, ''));
        $('.form-status', form).hidden = true;
      }
      T.openDialog(dialog);
      $('input, select', dialog)?.focus();
    });

    $$('form[data-admin-form]').forEach((form) => {
      const config = FORM_RULES[form.dataset.adminForm];
      if (!config) return;
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        $('.form-status', form).hidden = true;
        if (!T.validateForm(form, config.rules)) return;

        const submit = $('[type="submit"]', form);
        submit.disabled = true;
        try {
          await T.api.notConnected(config.action);
        } catch (error) {
          showFormStatus(form, error.message);
        } finally {
          submit.disabled = false;
        }
      });
    });
  }

  // Payments page: the Review button opens a checklist with Verify / Reject.
  function connectPaymentReview(payments) {
    const dialog = $('#review-dialog');
    if (!dialog) return [];

    document.addEventListener('click', (e) => {
      const button = e.target.closest('[data-review]');
      if (!button) return;
      const payment = payments.find((p) => p.reference === button.dataset.review);
      if (!payment) return;
      $('#review-summary').innerHTML = `
        <dl class="order-meta">
          <div><dt>Reference</dt><dd>${esc(payment.reference)}</dd></div>
          <div><dt>Order</dt><dd>${esc(payment.orderReference)}</dd></div>
          <div><dt>Method</dt><dd>${esc(labels.paymentMethod[payment.method] || payment.method)}</dd></div>
          <div><dt>Amount</dt><dd>${money(payment.amount)}</dd></div>
        </dl>`;
      $('.form-status', dialog).hidden = true;
      T.openDialog(dialog);
    });

    $$('[data-review-decision]', dialog).forEach((button) =>
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await T.api.notConnected(
            button.dataset.reviewDecision === 'verify' ? 'Verifying payments' : 'Rejecting payments'
          );
        } catch (error) {
          showFormStatus(dialog, error.message);
        } finally {
          button.disabled = false;
        }
      })
    );
    return [];
  }

  /* ---------- 5. Start-up ---------- */

  document.addEventListener('DOMContentLoaded', async () => {
    const main = $('[data-admin-page]');
    const screen = screens[main?.dataset.adminPage];
    if (!screen) return;

    connectForms();
    try {
      const tables = await screen();
      connectToolbar(tables);
    } catch (error) {
      console.error(error);
      T.toast('Some records could not be loaded. Please refresh the page.', 'error');
    }
  });
})();

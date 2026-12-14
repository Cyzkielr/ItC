/*
 * Admin pages (public/admin/*.html).
 * Needs data.js, icons.js and core.js loaded first.
 *
 * Each admin page says which screen it is with <main data-admin-page="...">.
 * Tables are drawn from StoreApp.api; lists without a server endpoint yet start empty.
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

  const T = window.StoreApp;
  const { $, $$, escapeHTML: esc, money, labels } = T;

  /* ---------- 1. Table helper ---------- */

  /*
   * mountTable(table, { columns, load, filter, emptyText })
   *   columns: [{ label, cell: (row) => html, type? }]
   *     type 'title'   = the record's name (the heading of the card on phones)
   *     type 'actions' = buttons (a full-width row at the bottom of the card on phones)
   *   load:    () => Promise<rows>
   *   filter:  optional (row) => boolean, re-checked whenever a toolbar control changes
   * The page's search box (data-table-search) matches any visible text in a row.
   *
   * Every cell carries data-label="<column>", so on narrow screens the CSS can show
   * each row as a card with "Label: value" lines instead of a wide table that has to
   * be scrolled sideways. ARIA roles keep the table readable for screen readers in
   * both layouts.
   */
  function mountTable(table, { columns, load, filter = () => true, emptyText = 'No records yet.', onDraw }) {
    const span = columns.length;
    table.setAttribute('role', 'table');
    table.classList.add('responsive-table');
    table.innerHTML = `
      ${table.querySelector('caption')?.outerHTML || ''}
      <thead role="rowgroup"><tr role="row">${columns
        .map((c) => `<th scope="col" role="columnheader">${esc(c.label)}</th>`)
        .join('')}</tr></thead>
      <tbody role="rowgroup"><tr class="table-state" role="row"><td role="cell" colspan="${span}">Loading…</td></tr></tbody>`;
    const body = table.tBodies[0];
    let rows = [];
    let loaded = false;

    // The value sits in its own span so the phone card layout can put it beside its label.
    const cellHTML = (c, row) =>
      c.type === 'actions'
        ? `<td role="cell" data-label="${esc(c.label)}" class="cell-actions">${c.cell(row)}</td>`
        : `<td role="cell" data-label="${esc(c.label)}"${c.type ? ` class="cell-${c.type}"` : ''}><span class="cell-value">${c.cell(row)}</span></td>`;

    const search = $('[data-table-search]');
    const draw = () => {
      if (!loaded) return;
      const query = (search?.value || '').trim().toLowerCase();
      const html = rows
        .filter(filter)
        .map((row) => `<tr role="row">${columns.map((c) => cellHTML(c, row)).join('')}</tr>`)
        .filter((tr) => !query || tr.replace(/<[^>]+>/g, ' ').toLowerCase().includes(query));
      body.innerHTML = html.length
        ? html.join('')
        : `<tr class="table-state" role="row"><td role="cell" colspan="${span}">${
            rows.length ? 'No records match your search or filters.' : esc(emptyText)
          }</td></tr>`;
      hydrateIcons(body);
      onDraw?.(html.length, rows.length);
    };

    load()
      .then((data) => {
        rows = data;
        loaded = true;
        draw();
      })
      .catch((error) => {
        console.error(error);
        body.innerHTML = `<tr class="table-state is-error" role="row"><td role="cell" colspan="${span}">
          <span role="alert">Records could not be loaded. Please refresh the page.</span></td></tr>`;
      });

    return {
      redraw: draw,
      setRows(data) {
        rows = data;
        loaded = true;
        draw();
      },
    };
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
            { label: 'Order', cell: text('reference'), type: 'title' },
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
      const catalog = await T.api.getCatalog();
      const categories = await T.api.getCategories();
      let products = await T.api.getProducts();
      const nameOf = (id) => categories.find((c) => c.id === id)?.name || '—';

      // Fill every category list on the page (toolbar filter and the product form).
      const options = categories.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
      $$('[data-category-options]').forEach((select) => select.insertAdjacentHTML('beforeend', options));

      const summary = $('#products-summary');
      const productsTable = mountTable($('#products-table'), {
        columns: [
          {
            label: 'Product',
            type: 'title',
            cell: (p) => `
              <div class="product-cell">
                <img src="${esc(T.assetUrl(p.image || PLACEHOLDER_IMAGE))}" alt="" width="48" height="48" loading="lazy" data-product-image>
                <span><strong>${esc(p.name)}</strong><small>${p.sku ? esc(p.sku) : 'No SKU yet'}</small></span>
              </div>`,
          },
          { label: 'Category', cell: (p) => esc(nameOf(p.categoryId)) },
          { label: 'Unit', cell: text('unit') },
          {
            label: 'Price',
            cell: (p) => `${money(p.price)}${p.demoPrice ? ' <small class="demo-price">demo</small>' : ''}`,
          },
          {
            label: 'Availability',
            cell: (p) => (p.inStock ? T.badge('In stock') : T.badge('Out of stock', 'danger')),
          },
          {
            label: 'Actions',
            type: 'actions',
            cell: (p) => `
              <button class="btn-light" type="button" data-edit-product="${esc(p.id)}"
                aria-label="Edit ${esc(p.name)}">${icon('pencil')}<span>Edit</span></button>
              <button class="btn-light btn-danger-light" type="button" data-delete-product="${esc(p.id)}"
                aria-label="Delete ${esc(p.name)}">${icon('trash-2')}<span>Delete</span></button>`,
          },
        ],
        load: () => Promise.resolve(products),
        filter: (p) => {
          const wanted = filterValue('category')?.value || 'all';
          return wanted === 'all' || p.categoryId === wanted;
        },
        emptyText: 'No products in the catalogue. Use "Add product" to add one.',
        onDraw: (shown, total) => {
          if (!summary) return;
          const out = products.filter((p) => !p.inStock).length;
          summary.textContent =
            `${total} ${total === 1 ? 'product' : 'products'}` +
            (out ? ` · ${out} out of stock` : '') +
            (shown !== total ? ` · showing ${shown}` : '');
        },
      });
      const categoriesTable = mountTable($('#categories-table'), {
        columns: [
          { label: 'Category', cell: text('name'), type: 'title' },
          { label: 'Slug', cell: text('id') },
          {
            label: 'Products',
            cell: (c) => String(products.filter((p) => p.categoryId === c.id).length),
          },
        ],
        load: () => Promise.resolve(categories),
        emptyText: 'No categories yet.',
      });

      // Re-reads the catalogue (with this browser's prototype changes) and redraws.
      const reload = async () => {
        T.prototypeProducts.refresh();
        products = await T.api.getProducts();
        productsTable.setRows(products);
        categoriesTable.redraw();
        showPrototypeState();
      };

      const showPrototypeState = () => {
        const reset = $('#prototype-reset');
        if (reset) reset.hidden = !T.prototypeProducts.hasChanges(catalog.source);
      };
      showPrototypeState();

      connectProductEditor({
        source: catalog.source,
        categories,
        current: () => products,
        reload,
      });
      return [productsTable, categoriesTable];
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
            { label: 'Product', cell: (r) => esc(r.product.name), type: 'title' },
            { label: 'SKU', cell: (r) => esc(r.product.sku) },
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
            { label: 'Order', cell: text('reference'), type: 'title' },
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

    /*
     * Sales & Payments: one page for two kinds of records.
     *   transaction = the sale (reference, items, total, channel, date)
     *   payment     = how it was paid (method, amount, reference, status, verification);
     *                 one transaction may have several payment attempts.
     * They stay separate records; this page only lists them side by side.
     */
    async salesPayments() {
      const { transactions, payments, connected } = await T.api.getSalesRecords();
      const rows = buildSalesRows(transactions, payments);
      const paymentLabel = labels.paymentStatus;

      // Overview: real counts only. Without a connection and without records, show "—".
      const showCounts = connected || transactions.length > 0 || payments.length > 0;
      const count = (status) => payments.filter((p) => p.status === status).length;
      const metrics = {
        '#metric-transactions': transactions.length,
        '#metric-pending': count('pending'),
        '#metric-verified': count('verified'),
        '#metric-rejected': count('rejected'),
      };
      Object.entries(metrics).forEach(([sel, value]) => {
        const el = $(sel);
        if (el) el.textContent = showCounts ? String(value) : '—';
      });
      const note = $('#sales-connection');
      if (note) note.hidden = connected;

      // Filters can be preset from the link, e.g. sales-payments.html?status=pending
      const params = new URLSearchParams(location.search);
      [['channel', ['pos', 'online']], ['method', ['cash', 'gcash']], ['status', Object.keys(paymentLabel)]].forEach(
        ([name, allowed]) => {
          const select = filterValue(name);
          if (select && allowed.includes(params.get(name))) select.value = params.get(name);
        }
      );

      const table = mountTable($('#sales-table'), {
        columns: [
          {
            label: 'Transaction',
            type: 'title',
            cell: (r) =>
              `<span class="sale-ref">${esc(r.reference || 'Not recorded yet')}</span>` +
              `<small class="sale-date">${r.createdAt ? esc(T.formatDate(r.createdAt, true)) : 'Date not recorded'}</small>`,
          },
          {
            label: 'Customer / order',
            cell: (r) => [r.customer, r.orderReference].filter(Boolean).map(esc).join('<br>') || '—',
          },
          { label: 'Channel', cell: (r) => esc(labels.channel[r.channel] || '—') },
          { label: 'Total', cell: (r) => (Number.isFinite(r.total) ? money(r.total) : '—') },
          {
            label: 'Payment',
            cell: (r) =>
              r.payment
                ? `${esc(labels.paymentMethod[r.payment.method] || '—')}` +
                  (r.payment.reference ? `<br><small class="muted">${esc(r.payment.reference)}</small>` : '') +
                  `<br>${T.badge(paymentLabel[r.payment.status] || r.payment.status, T.statusTone(r.payment.status))}`
                : T.badge('No payment recorded', 'warn'),
          },
          {
            label: 'Actions',
            type: 'actions',
            cell: (r) =>
              `<button class="btn-light" type="button" data-sale="${esc(r.key)}">Details</button>` +
              (canReview(r.payment)
                ? `<button class="btn" type="button" data-review="${esc(r.key)}">Review payment</button>`
                : ''),
          },
        ],
        load: () => Promise.resolve(rows),
        filter: (r) => {
          const pick = (name) => filterValue(name)?.value || 'all';
          const day = $('#filter-date')?.value;
          return (
            (pick('channel') === 'all' || r.channel === pick('channel')) &&
            (pick('method') === 'all' || r.payment?.method === pick('method')) &&
            (pick('status') === 'all' || r.payment?.status === pick('status')) &&
            (!day || localDay(r.createdAt) === day)
          );
        },
        emptyText: connected
          ? 'No sales recorded yet.'
          : 'No sales records to show. The sales and payment services are not connected yet, so nothing is listed here.',
      });

      $('#filter-date')?.addEventListener('change', () => table.redraw());
      connectSaleDetails(rows);
      connectPaymentReview((key) => rows.find((r) => r.key === key));
      return [table];
    },

    async users() {
      return [
        mountTable($('#users-table'), {
          columns: [
            { label: 'User', cell: text('name'), type: 'title' },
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

      // Period and channel can be shown from the sales summary. Product and category
      // breakdowns need real sales records, so they wait for the backend.
      const views = {
        period: {
          columns: [
            { label: 'Period', cell: text('period'), type: 'title' },
            { label: 'POS sales', cell: peso('pos') },
            { label: 'Online sales', cell: peso('online') },
            { label: 'Total', cell: (s) => money(s.pos + s.online) },
            { label: 'Orders', cell: (s) => String(s.orders) },
          ],
          rows: summary,
        },
        channel: {
          columns: [
            { label: 'Channel', cell: text('channel'), type: 'title' },
            ...summary.map((s) => ({ label: s.period, cell: (r) => money(r[s.period]) })),
          ],
          rows: [
            Object.fromEntries([['channel', 'POS'], ...summary.map((s) => [s.period, s.pos])]),
            Object.fromEntries([['channel', 'Online pickup'], ...summary.map((s) => [s.period, s.online])]),
          ],
        },
        product: { columns: [{ label: 'Product', cell: text('name'), type: 'title' }, { label: 'Sales', cell: peso('total') }], rows: null },
        category: { columns: [{ label: 'Category', cell: text('name'), type: 'title' }, { label: 'Sales', cell: peso('total') }], rows: null },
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

  /*
   * Admin > Products: add, edit and delete (FRONTEND PROTOTYPE).
   * Changes are kept in this browser only (StoreApp.prototypeProducts, core.js).
   * Nothing is sent to a server. Replace with product API calls in the backend phase.
   */
  const PLACEHOLDER_IMAGE = 'assets/images/products/placeholder.svg';
  const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
  const MAX_SAVED_IMAGE = 450000; // characters of the resized image kept in browser storage

  // Shrinks a chosen photo to at most 600 px so it fits in browser storage.
  function prepareImage(file) {
    return new Promise((resolve, reject) => {
      if (!IMAGE_TYPES.includes(file.type)) {
        reject(new Error('Choose a JPG, PNG, or WebP image.'));
        return;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        reject(new Error('That image is larger than 5 MB. Choose a smaller one.'));
        return;
      }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 600 / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        let data = canvas.toDataURL('image/webp', 0.82);
        if (!data.startsWith('data:image/webp')) data = canvas.toDataURL('image/jpeg', 0.85);
        if (data.length > MAX_SAVED_IMAGE) {
          reject(new Error('That image is too large to keep in this browser. Choose a simpler or smaller one.'));
          return;
        }
        resolve(data);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('That file could not be read as an image. Choose a JPG, PNG, or WebP image.'));
      };
      img.src = url;
    });
  }

  function connectProductEditor({ source, categories, current, reload }) {
    const dialog = $('#product-dialog');
    const form = $('form[data-product-form]', dialog);
    const deleteDialog = $('#delete-product-dialog');
    if (!dialog || !form || !deleteDialog) return;

    const field = (id) => $('#' + id, form);
    const imageInput = field('product-image-file');
    const preview = $('#product-image-preview', form);
    const previewImg = $('img', preview);
    const removeImage = $('#product-image-remove', form);
    const imageNote = $('#product-image-note', form);
    let image = '';
    let editingId = null;
    let busy = false;

    const showImage = () => {
      previewImg.src = T.assetUrl(image || PLACEHOLDER_IMAGE);
      previewImg.alt = image ? 'Selected product photo' : 'No photo selected';
      removeImage.hidden = !image;
      imageNote.textContent = image ? '' : 'No photo yet: a plain placeholder picture is shown in the store.';
    };

    const rules = {
      'product-name': (v) =>
        !NAME_PATTERN.test(v) ? 'Enter the product name (at least 2 letters).' : v.length > 120 ? 'Use 120 characters or fewer.' : '',
      'product-sku': (v) => {
        if (!v) return ''; // optional: the store has not assigned product codes yet
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(v)) return 'Use letters, numbers, dashes, or dots only (up to 40), or leave it empty.';
        const taken = current().find((p) => p.sku && p.sku.toLowerCase() === v.toLowerCase() && p.id !== editingId);
        return taken ? `${taken.name} already uses this SKU. Each product needs its own.` : '';
      },
      'product-category': (v) => (!categories.some((c) => c.id === v) ? 'Choose a category.' : ''),
      'product-unit': (v) =>
        !v ? 'Enter the selling unit, for example "1 pack" or "Per kilo".' : v.length > 40 ? 'Use 40 characters or fewer.' : '',
      'product-price': (v) =>
        !PRICE_PATTERN.test(v) || Number(v) <= 0 || Number(v) > 1000000
          ? 'Enter a price above 0, like 18 or 18.50 (no ₱ sign or commas).'
          : '',
    };

    function open(product) {
      editingId = product ? product.id : null;
      form.reset();
      $$('.field', form).forEach((f) => T.setFieldError(f, ''));
      T.setFieldError(imageInput, '');
      $('.form-status', form).hidden = true;
      $('#product-dialog-title').textContent = product ? 'Edit product' : 'Add product';
      $('#product-submit').textContent = product ? 'Save changes' : 'Add product';
      if (product) {
        field('product-name').value = product.name;
        field('product-sku').value = product.sku;
        field('product-category').value = product.categoryId;
        field('product-unit').value = product.unit;
        field('product-price').value = String(product.price);
        form.elements.availability.value = product.inStock ? 'in' : 'out';
      } else {
        form.elements.availability.value = 'in';
      }
      image = product && product.image !== PLACEHOLDER_IMAGE ? product.image || '' : '';
      showImage();
      T.openDialog(dialog);
      field('product-name').focus();
    }

    imageInput.addEventListener('change', async () => {
      const file = imageInput.files[0];
      if (!file) return;
      T.setFieldError(imageInput, '');
      imageNote.textContent = 'Preparing the photo…';
      try {
        image = await prepareImage(file);
      } catch (error) {
        T.setFieldError(imageInput, error.message);
      }
      imageInput.value = '';
      showImage();
    });
    removeImage.addEventListener('click', () => {
      image = '';
      showImage();
      imageInput.focus();
    });

    // Focus the row's Edit button again after the table is redrawn.
    const focusRow = (id) =>
      ($(`[data-edit-product="${CSS.escape(id)}"]`) || $('[data-product-add]'))?.focus();

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      $('.form-status', form).hidden = true;
      if (!T.validateForm(form, rules)) return;
      const existing = editingId ? current().find((p) => p.id === editingId) : null;
      if (editingId && !existing) {
        showFormStatus(form, 'This product was deleted (perhaps in another tab). Close this form and refresh the list.');
        return;
      }
      const product = {
        ...(existing || {}),
        id: editingId || `local-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        name: field('product-name').value.trim(),
        sku: field('product-sku').value.trim().toUpperCase(),
        categoryId: field('product-category').value,
        unit: field('product-unit').value.trim(),
        price: Number(field('product-price').value.trim()),
        inStock: form.elements.availability.value !== 'out',
        // A demo price stays marked as demo until someone enters a different price.
        demoPrice: Boolean(existing?.demoPrice) && Number(existing.price) === Number(field('product-price').value.trim()),
        image: image || PLACEHOLDER_IMAGE,
      };
      busy = true;
      $('#product-submit').disabled = true;
      try {
        await T.prototypeProducts.save(product, source);
        T.closeDialog(dialog);
        await reload();
        T.toast(`${product.name} ${editingId ? 'updated' : 'added'} in this browser's catalogue.`);
        focusRow(product.id);
      } catch (error) {
        showFormStatus(form, error.message);
      } finally {
        busy = false;
        $('#product-submit').disabled = false;
      }
    });

    // Delete: a separate confirmation that names the product.
    let pendingDelete = null; // { id, name }
    const deleteButton = $('[data-confirm-delete]', deleteDialog);
    const deleteStatus = $('.form-status', deleteDialog);

    function askDelete(product) {
      pendingDelete = { id: product.id, name: product.name };
      const cart = T.storage.get('store_cart', {}, (v) => v && typeof v === 'object' && !Array.isArray(v));
      $('#delete-product-summary').innerHTML = `
        <div class="product-cell">
          <img src="${esc(T.assetUrl(product.image || PLACEHOLDER_IMAGE))}" alt="" width="56" height="56" data-product-image>
          <span><strong>${esc(product.name)}</strong><small>${esc(product.sku || 'No SKU yet')} · ${money(product.price)}${product.demoPrice ? ' (demo price)' : ''}</small></span>
        </div>
        ${cart[product.id] ? '<p class="muted">It is also in the cart on this device and will be removed from it.</p>' : ''}`;
      deleteStatus.hidden = true;
      deleteButton.disabled = false;
      T.openDialog(deleteDialog);
      $('.dialog-actions [data-close-dialog]', deleteDialog).focus(); // the safe choice is focused first
    }

    deleteButton.addEventListener('click', async () => {
      if (!pendingDelete || deleteButton.disabled) return;
      deleteButton.disabled = true; // stops double taps
      const { id, name } = pendingDelete;
      try {
        T.prototypeProducts.refresh();
        const still = (await T.api.getProducts()).some((p) => p.id === id);
        if (!still) {
          showFormStatus(deleteDialog, `${name} was already removed (perhaps in another tab).`);
          await reload();
          return;
        }
        await T.prototypeProducts.remove(id, source);
        const cart = T.storage.get('store_cart', {}, (v) => v && typeof v === 'object' && !Array.isArray(v));
        if (cart[id]) {
          delete cart[id];
          T.storage.set('store_cart', cart);
        }
        pendingDelete = null;
        T.closeDialog(deleteDialog);
        await reload();
        T.toast(`${name} deleted from this browser's catalogue.`);
        $('[data-product-add]')?.focus();
      } catch (error) {
        showFormStatus(deleteDialog, error.message);
        deleteButton.disabled = false;
      }
    });
    deleteDialog.addEventListener('close', () => {
      pendingDelete = null;
    });

    document.addEventListener('click', (e) => {
      if (e.target.closest('[data-product-add]')) open(null);
      const edit = e.target.closest('[data-edit-product]');
      if (edit) {
        const product = current().find((p) => p.id === edit.dataset.editProduct);
        if (product) open(product);
      }
      const del = e.target.closest('[data-delete-product]');
      if (del) {
        const product = current().find((p) => p.id === del.dataset.deleteProduct);
        if (product) askDelete(product);
      }
    });

    $('#prototype-reset')?.addEventListener('click', async () => {
      const ok = await confirmChoice(
        'Undo all product changes?',
        'Every product you added, edited, or deleted in this browser goes back to the original catalogue.',
        'Undo all changes'
      );
      if (!ok) return;
      T.prototypeProducts.reset();
      await reload();
      T.toast('Product changes undone. The original catalogue is back.');
    });

    // Another tab changed the products: show the same list here.
    window.addEventListener('storage', (e) => {
      if (e.key !== T.prototypeProducts.key) return;
      reload();
      if (dialog.open && editingId && !current().some((p) => p.id === editingId)) {
        showFormStatus(form, 'This product was deleted in another tab.');
      }
    });
  }

  // Small yes/no confirmation using the shared confirm dialog on the page.
  function confirmChoice(title, message, yesLabel) {
    const dialog = $('#confirm-dialog');
    if (!dialog) return Promise.resolve(window.confirm(`${title}\n\n${message}`));
    $('#confirm-title', dialog).textContent = title;
    $('#confirm-message', dialog).textContent = message;
    $('[data-confirm-yes]', dialog).textContent = yesLabel;
    return new Promise((resolve) => {
      const done = (answer) => {
        dialog.removeEventListener('close', onClose);
        $('[data-confirm-yes]', dialog).removeEventListener('click', onYes);
        resolve(answer);
      };
      const onYes = () => {
        done(true);
        T.closeDialog(dialog);
      };
      const onClose = () => done(false);
      $('[data-confirm-yes]', dialog).addEventListener('click', onYes);
      dialog.addEventListener('close', onClose);
      T.openDialog(dialog);
      $('.dialog-actions [data-close-dialog]', dialog).focus();
    });
  }

  /* ---------- Sales & Payments helpers ---------- */

  // Payments with the newest attempt last.
  const byTime = (a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || (a.attempt || 0) - (b.attempt || 0);

  // "2026-12-07" in the viewer's own time zone, for the date filter.
  function localDay(value) {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  /*
   * One row per transaction, with its payment attempts attached. A payment that
   * belongs to no recorded transaction yet (for example a GCash payment for an
   * online order) still gets its own row, so it can be reviewed.
   */
  function buildSalesRows(transactions, payments) {
    const used = new Set();
    const rows = transactions.map((t, i) => {
      const attempts = payments
        .filter((p) => (p.transactionReference && p.transactionReference === t.reference) ||
          (!p.transactionReference && p.orderReference && p.orderReference === t.orderReference))
        .sort(byTime);
      attempts.forEach((p) => used.add(p));
      return {
        key: `t${i}`,
        reference: t.reference,
        orderReference: t.orderReference || '',
        customer: t.customer || '',
        cashier: t.cashier || '',
        createdAt: t.createdAt || '',
        channel: t.channel || '',
        total: Number(t.total),
        items: Array.isArray(t.items) ? t.items : [],
        attempts,
        payment: attempts[attempts.length - 1] || null,
      };
    });
    payments
      .filter((p) => !used.has(p))
      .forEach((p, i) => {
        const attempts = [p];
        rows.push({
          key: `p${i}`,
          reference: '',
          orderReference: p.orderReference || '',
          customer: p.customer || '',
          cashier: '',
          createdAt: p.createdAt || '',
          channel: p.orderReference ? 'online' : '',
          total: Number(p.amount),
          items: [],
          attempts,
          payment: p,
        });
      });
    return rows;
  }

  // Only pending GCash payments are reviewed by hand. Cash stays unpaid until paid at the counter.
  const canReview = (payment) => payment && payment.method === 'gcash' && payment.status === 'pending';

  function paymentFacts(p) {
    const verification =
      p.status === 'verified' || p.status === 'rejected'
        ? [p.verifiedBy, p.verifiedAt && T.formatDate(p.verifiedAt, true)].filter(Boolean).join(' · ') || 'Not recorded'
        : p.method === 'cash'
          ? 'Cash is marked paid only when the customer pays at the counter'
          : 'Not verified yet';
    return `
      <dl class="order-meta">
        <div><dt>Method</dt><dd>${esc(labels.paymentMethod[p.method] || p.method || '—')}</dd></div>
        <div><dt>Amount</dt><dd>${Number.isFinite(Number(p.amount)) ? money(p.amount) : '—'}</dd></div>
        <div><dt>Payment reference</dt><dd>${esc(p.reference || '—')}</dd></div>
        <div><dt>Status</dt><dd>${T.badge(labels.paymentStatus[p.status] || p.status || '—', T.statusTone(p.status))}</dd></div>
        <div><dt>Verification</dt><dd>${esc(verification)}</dd></div>
        ${p.note ? `<div><dt>Note</dt><dd>${esc(p.note)}</dd></div>` : ''}
      </dl>`;
  }

  // Details: the sale on top, then how it was paid (and earlier attempts).
  function connectSaleDetails(rows) {
    const dialog = $('#sale-dialog');
    if (!dialog) return;
    document.addEventListener('click', (e) => {
      const button = e.target.closest('[data-sale]');
      if (!button) return;
      const r = rows.find((row) => row.key === button.dataset.sale);
      if (!r) return;
      $('#sale-title').textContent = r.reference ? `Transaction ${r.reference}` : 'Payment without a recorded transaction';
      const items = r.items.length
        ? `<ul class="summary-list">${r.items
            .map((item) => {
              const qty = Number(item.qty) || 0;
              const price = Number(item.price);
              const line = Number.isFinite(Number(item.lineTotal)) ? Number(item.lineTotal) : price * qty;
              return `<li><span>${esc(item.name || 'Item')} <span class="muted">× ${qty}${
                Number.isFinite(price) ? ` · ${money(price)} each` : ''
              }</span></span><span>${Number.isFinite(line) ? money(line) : '—'}</span></li>`;
            })
            .join('')}</ul>`
        : '<p class="muted">Item details are not available for this record.</p>';
      const attempts = r.attempts.length > 1
        ? `<h3 class="detail-heading">Earlier payment attempts</h3>${r.attempts
            .slice(0, -1)
            .reverse()
            .map((p) => `<div class="attempt">${p.createdAt ? `<p class="muted">${esc(T.formatDate(p.createdAt, true))}</p>` : ''}${paymentFacts(p)}</div>`)
            .join('')}`
        : '';
      $('#sale-body').innerHTML = `
        <h3 class="detail-heading">Sale</h3>
        <dl class="order-meta">
          <div><dt>Transaction</dt><dd>${esc(r.reference || 'Not recorded yet')}</dd></div>
          <div><dt>Date and time</dt><dd>${r.createdAt ? esc(T.formatDate(r.createdAt, true)) : '—'}</dd></div>
          <div><dt>Channel</dt><dd>${esc(labels.channel[r.channel] || '—')}</dd></div>
          <div><dt>Customer / order</dt><dd>${[r.customer, r.orderReference].filter(Boolean).map(esc).join(' · ') || '—'}</dd></div>
          ${r.cashier ? `<div><dt>Cashier</dt><dd>${esc(r.cashier)}</dd></div>` : ''}
        </dl>
        <h3 class="detail-heading">Items</h3>
        ${items}
        <div class="summary-total"><span>Transaction total</span><strong>${Number.isFinite(r.total) ? money(r.total) : '—'}</strong></div>
        <h3 class="detail-heading">Payment</h3>
        ${r.payment ? paymentFacts(r.payment) : '<p class="muted">No payment has been recorded for this transaction.</p>'}
        ${attempts}`;
      const review = $('[data-review-from-details]', dialog);
      review.hidden = !canReview(r.payment);
      review.dataset.review = r.key;
      T.openDialog(dialog);
    });
    // "Review payment" inside the details: close the details first, then the review opens.
    $('[data-review-from-details]', dialog)?.addEventListener('click', () => T.closeDialog(dialog));
  }

  // Review a pending GCash payment: the checklist, then Verify or Reject.
  function connectPaymentReview(findRow) {
    const dialog = $('#review-dialog');
    if (!dialog) return [];

    document.addEventListener('click', (e) => {
      const button = e.target.closest('[data-review]');
      if (!button) return;
      const row = findRow(button.dataset.review);
      const payment = row?.payment;
      if (!canReview(payment)) return;
      $('#review-summary').innerHTML = `
        <dl class="order-meta">
          <div><dt>Payment reference</dt><dd>${esc(payment.reference || '—')}</dd></div>
          <div><dt>Transaction / order</dt><dd>${esc(row.reference || row.orderReference || '—')}</dd></div>
          <div><dt>Method</dt><dd>${esc(labels.paymentMethod[payment.method] || payment.method)}</dd></div>
          <div><dt>Amount to find</dt><dd>${money(payment.amount)}</dd></div>
        </dl>`;
      $('.form-status', dialog).hidden = true;
      T.openDialog(dialog);
    });

    $$('[data-review-decision]', dialog).forEach((button) =>
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          // No payment endpoint yet: refused honestly, nothing is marked verified or rejected.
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

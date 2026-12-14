/*
 * Staff pages (public/admin/*.html). Needs data.js, icons.js and core.js first.
 *
 * Each page says which screen it is with <main data-admin-page="..."> and who may
 * open it with data-roles (see core.js). Every list comes from the store server
 * (StoreApp.api.admin) and every action is sent to it; the server checks the
 * user's role, the prices, the stock and the payment rules again on every
 * request. Without a server the pages show "not connected" and save nothing.
 *
 * Sections:
 *   1. Table helper (loading, empty and error states, search and filters)
 *   2. Small helpers (columns, form status, confirmation, errors)
 *   3. Screens: dashboard, products, inventory, orders, salesPayments, users, reports
 *   4. Start-up
 */
(function () {
  'use strict';

  const T = window.StoreApp;
  const { $, $$, escapeHTML: esc, money, labels } = T;
  const A = T.api.admin;

  /* ---------- 1. Table helper ---------- */

  /*
   * mountTable(table, { columns, load, filter, emptyText, onDraw })
   *   columns: [{ label, cell: (row) => html, type? }]
   *     type 'title'   = the record's name (the heading of the card on phones)
   *     type 'actions' = buttons (a full-width row at the bottom of the card on phones)
   *   load:    () => Promise<rows>
   *   filter:  optional (row) => boolean, re-checked whenever a toolbar control changes
   * The page's search box (data-table-search) matches any visible text in a row.
   * Every cell carries data-label="<column>" so phones can show rows as cards.
   */
  function mountTable(table, { columns, load, filter = () => true, emptyText = 'No records yet.', onDraw, search = true }) {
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

    const cellHTML = (c, row) =>
      c.type === 'actions'
        ? `<td role="cell" data-label="${esc(c.label)}" class="cell-actions">${c.cell(row)}</td>`
        : `<td role="cell" data-label="${esc(c.label)}"${c.type ? ` class="cell-${c.type}"` : ''}><span class="cell-value">${c.cell(row)}</span></td>`;

    const searchBox = search ? $('[data-table-search]') : null;
    const draw = () => {
      if (!loaded) return;
      const query = (searchBox?.value || '').trim().toLowerCase();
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
    const showError = (error) => {
      console.error(error);
      body.innerHTML = `<tr class="table-state is-error" role="row"><td role="cell" colspan="${span}">
        <span role="alert">${esc(errorText(error, 'Records could not be loaded. Please refresh the page.'))}</span></td></tr>`;
    };

    const api = {
      redraw: draw,
      setRows(data) {
        rows = data;
        loaded = true;
        draw();
      },
      rows: () => rows,
      async reload() {
        try {
          api.setRows(await load());
        } catch (error) {
          showError(error);
        }
      },
    };
    if (load) api.reload();
    return api;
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

  /* ---------- 2. Small helpers ---------- */

  const text = (key) => (row) => esc(row[key] ?? '—');
  const statusBadge = (value, map) => T.badge(map[value] || value || '—', T.statusTone(value));
  const when = (value) => esc(T.formatDate(value, true));
  const methodLabel = (m) => esc(labels.paymentMethod[m] || m || '—');

  // A clear sentence for any failed request.
  function errorText(error, fallback = 'Something went wrong. Please try again.') {
    if (error instanceof T.OfflineError) return 'The store server cannot be reached, so nothing was saved. Check the connection and try again.';
    return error?.message || fallback;
  }

  function showFormStatus(container, message, tone = 'error') {
    const status = $('.form-status', container);
    if (!status) return T.toast(message, 'error');
    status.className = tone === 'info' ? 'form-status info' : 'form-status';
    status.innerHTML = `${icon(tone === 'info' ? 'circle-check' : 'triangle-alert')}<span>${esc(message)}</span>`;
    status.hidden = !message;
  }

  // Puts the server's field messages under the matching inputs: { serverField: inputId }.
  function showFieldErrors(error, map) {
    Object.entries(error?.fields || {}).forEach(([key, message]) => {
      const field = map[key] && document.getElementById(map[key]);
      if (field) T.setFieldError(field, message);
    });
  }

  function resetForm(form) {
    form.reset();
    $$('.field', form).forEach((f) => T.setFieldError(f, ''));
    const status = $('.form-status', form);
    if (status) status.hidden = true;
  }

  // Runs an action once (no double taps), with the button showing progress.
  async function busy(button, work, label = 'Saving…') {
    if (!button || button.dataset.busy === '1') return;
    const original = button.innerHTML;
    button.dataset.busy = '1';
    button.disabled = true;
    button.textContent = label;
    try {
      return await work();
    } finally {
      button.dataset.busy = '';
      button.disabled = false;
      button.innerHTML = original;
    }
  }

  // Small yes/no confirmation using the page's #confirm-dialog.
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

  const itemsList = (items) =>
    items.length
      ? `<ul class="summary-list">${items
          .map(
            (i) => `<li><span>${esc(i.name)} <span class="muted">× ${i.quantity} · ${money(i.unitPrice)} each</span></span>
              <span>${money(i.lineTotal)}</span></li>`
          )
          .join('')}</ul>`
      : '<p class="muted">No items.</p>';

  // One payment attempt as a definition list.
  function paymentFacts(p) {
    const review =
      p.status === 'verified' || p.status === 'rejected'
        ? [p.reviewedBy, p.reviewedAt && T.formatDate(p.reviewedAt, true)].filter(Boolean).join(' · ')
        : p.method === 'cash'
          ? 'Paid only when staff record the cash at the counter'
          : 'Not verified yet';
    return `
      <dl class="order-meta">
        <div><dt>Method</dt><dd>${methodLabel(p.method)}</dd></div>
        <div><dt>Amount</dt><dd>${money(p.amount)}</dd></div>
        <div><dt>GCash reference</dt><dd>${esc(p.reference || '—')}</dd></div>
        <div><dt>Status</dt><dd>${statusBadge(p.status, labels.paymentStatus)}</dd></div>
        <div><dt>${p.status === 'rejected' ? 'Rejected by' : 'Recorded by'}</dt><dd>${esc(review || '—')}</dd></div>
      </dl>`;
  }

  const paymentCell = (method, status) =>
    `${method ? methodLabel(method) + '<br>' : ''}${statusBadge(status, labels.paymentStatus)}`;

  /* ---------- 3. Screens ---------- */

  const screens = {
    /* ===== Overview (admins) ===== */
    async dashboard() {
      const { dashboard: d } = await A.dashboard();
      $('#dashboard-date').textContent = T.formatDate(d.today + ' 12:00:00');
      $('#metric-sales').textContent = money(d.sales.total);
      $('#metric-sales-note').textContent = `${d.sales.transactions} sales · POS ${money(d.sales.pos)} · online ${money(d.sales.online)}`;
      $('#metric-orders').textContent = String(d.orders.active);
      $('#metric-orders-note').textContent =
        `${d.orders.byStatus.pending} pending · ${d.orders.byStatus.confirmed} confirmed · ${d.orders.byStatus.ready} ready`;
      $('#metric-gcash').textContent = String(d.payments.pendingGcash);
      $('#metric-low-stock').textContent = String(d.products.lowStock);
      $('#metric-low-stock-note').textContent = `${d.products.outOfStock} of ${d.products.active} products out of stock`;

      mountTable($('#recent-orders'), {
        search: false,
        columns: [
          { label: 'Order', cell: (o) => `<a class="text-link" href="orders.html?order=${o.id}">${esc(o.reference)}</a>`, type: 'title' },
          { label: 'Customer', cell: text('customer') },
          { label: 'Placed', cell: (o) => when(o.createdAt) },
          { label: 'Total', cell: (o) => money(o.total) },
          { label: 'Status', cell: (o) => statusBadge(o.status, labels.orderStatus) },
          { label: 'Payment', cell: (o) => paymentCell(o.paymentMethod, o.paymentStatus) },
        ],
        load: async () => d.recentOrders,
        emptyText: 'No pickup orders yet.',
      });
      mountTable($('#week-sales'), {
        search: false,
        columns: [
          { label: 'Day', cell: text('label'), type: 'title' },
          { label: 'Sales', cell: (r) => String(r.transactions) },
          { label: 'Total', cell: (r) => money(r.total) },
        ],
        load: async () => d.week,
      });
      mountTable($('#low-stock'), {
        search: false,
        columns: [
          { label: 'Product', cell: (l) => esc(l.name), type: 'title' },
          { label: 'Available', cell: (l) => (l.available > 0 ? String(l.available) : T.badge('Out of stock', 'danger')) },
          { label: 'Low at', cell: (l) => String(l.lowStockThreshold) },
        ],
        load: async () => d.products.lowList,
        emptyText: 'No product is low on stock.',
      });
      return [];
    },

    /* ===== Products and categories (admins) ===== */
    async products() {
      let categories = [];
      let products = [];
      const loadCategories = async () => {
        categories = (await A.categories()).categories;
        const options = categories.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}${c.visible ? '' : ' (hidden)'}</option>`).join('');
        $$('[data-category-options]').forEach((select) => {
          const keep = select.value;
          [...select.options].slice(1).forEach((o) => o.remove());
          select.insertAdjacentHTML('beforeend', options);
          select.value = keep;
        });
      };
      await loadCategories();

      const summary = $('#products-summary');
      const productsTable = mountTable($('#products-table'), {
        columns: [
          {
            label: 'Product',
            type: 'title',
            cell: (p) => `
              <div class="product-cell${p.active ? '' : ' is-archived'}">
                <img src="${esc(T.assetUrl(p.image || PLACEHOLDER_IMAGE))}" alt="" width="48" height="48" loading="lazy" data-product-image>
                <span><strong>${esc(p.name)}</strong><small>${esc(p.sku)}${p.active ? '' : ' · archived'}</small></span>
              </div>`,
          },
          { label: 'Category', cell: (p) => esc(p.categoryName) },
          { label: 'Unit', cell: text('unit') },
          { label: 'Price', cell: (p) => `${money(p.price)}${p.demoPrice ? ' <small class="demo-price">demo</small>' : ''}` },
          {
            label: 'Stock',
            cell: (p) =>
              !p.active
                ? T.badge('Archived', 'muted')
                : p.available <= 0
                  ? T.badge('Out of stock', 'danger')
                  : `${p.available} available${p.lowStock ? ' ' + T.badge('Low', 'warn') : ''}`,
          },
          {
            label: 'Actions',
            type: 'actions',
            cell: (p) => `
              <button class="btn-light" type="button" data-edit-product="${p.dbId}" aria-label="Edit ${esc(p.name)}">${icon('pencil')}<span>Edit</span></button>
              ${p.active
                ? `<button class="btn-light btn-danger-light" type="button" data-delete-product="${p.dbId}" aria-label="Remove ${esc(p.name)}">${icon('trash-2')}<span>Remove</span></button>`
                : `<button class="btn-light" type="button" data-restore-product="${p.dbId}" aria-label="Restore ${esc(p.name)}">${icon('rotate-ccw')}<span>Restore</span></button>`}`,
          },
        ],
        load: async () => (products = (await A.products()).products),
        filter: (p) => {
          const wanted = filterValue('category')?.value || 'all';
          return wanted === 'all' || p.categoryId === wanted;
        },
        emptyText: 'No products yet. Use "Add product" to add one.',
        onDraw: (shown, total) => {
          if (!summary) return;
          const active = products.filter((p) => p.active);
          const out = active.filter((p) => p.available <= 0).length;
          summary.textContent =
            `${active.length} ${active.length === 1 ? 'product' : 'products'} in the store` +
            (out ? ` · ${out} out of stock` : '') +
            (total - active.length ? ` · ${total - active.length} archived` : '') +
            (shown !== total ? ` · showing ${shown}` : '');
        },
      });

      const categoriesTable = mountTable($('#categories-table'), {
        search: false,
        columns: [
          { label: 'Category', cell: (c) => `${esc(c.name)}${c.visible ? '' : ' ' + T.badge('Hidden', 'muted')}`, type: 'title' },
          { label: 'Link name', cell: text('id') },
          { label: 'Products', cell: (c) => String(c.productCount) },
          {
            label: 'Actions',
            type: 'actions',
            cell: (c) =>
              c.productCount === 0
                ? `<button class="btn-light btn-danger-light" type="button" data-delete-category="${c.dbId}" aria-label="Delete ${esc(c.name)}">${icon('trash-2')}<span>Delete</span></button>`
                : '<span class="muted">Edit names and pictures in Website Content</span>',
          },
        ],
        load: async () => categories,
        emptyText: 'No categories yet.',
      });

      const reloadAll = async () => {
        await loadCategories();
        await productsTable.reload();
        categoriesTable.setRows(categories);
      };
      connectProductEditor({ current: () => products, reload: reloadAll });
      connectCategoryEditor({ reload: reloadAll, current: () => categories });
      return [productsTable];
    },

    /* ===== Inventory (cashiers and admins) ===== */
    async inventory() {
      const user = await T.staffUser;
      const isAdmin = user?.role === 'admin';
      let levels = [];
      if (new URLSearchParams(location.search).get('low') === '1') filterValue('low-stock').checked = true;

      const summary = $('#inventory-summary');
      const table = mountTable($('#inventory-table'), {
        columns: [
          {
            label: 'Product',
            type: 'title',
            cell: (l) => `<span class="product-cell"><span><strong>${esc(l.name)}</strong><small>${esc(l.sku)} · ${esc(l.unit)}</small></span></span>`,
          },
          { label: 'On hand', cell: (l) => String(l.onHand) },
          { label: 'Reserved', cell: (l) => (l.reserved ? `${l.reserved} <small class="muted">for orders</small>` : '0') },
          { label: 'Available', cell: (l) => `<strong>${l.available}</strong>` },
          {
            label: 'Status',
            cell: (l) =>
              !l.active
                ? T.badge('Archived', 'muted')
                : l.available <= 0
                  ? T.badge('Out of stock', 'danger')
                  : l.lowStock
                    ? T.badge(`Low (at ${l.lowStockThreshold})`, 'warn')
                    : T.badge('OK'),
          },
          {
            label: 'Actions',
            type: 'actions',
            cell: (l) =>
              `<button class="btn-light" type="button" data-stock-open="${l.dbId}" aria-label="Record stock for ${esc(l.name)}">${icon('plus')}<span>Stock</span></button>` +
              `<button class="btn-light" type="button" data-history="${l.dbId}" aria-label="Stock history of ${esc(l.name)}">History</button>` +
              (isAdmin
                ? `<button class="btn-light" type="button" data-threshold="${l.dbId}" aria-label="Low-stock level of ${esc(l.name)}">Low at ${l.lowStockThreshold}</button>`
                : ''),
          },
        ],
        load: async () => {
          levels = (await A.inventory()).levels;
          fillProductSelects();
          return levels;
        },
        filter: (l) => (!filterValue('low-stock')?.checked || (l.active && l.lowStock)) && (l.active || l.onHand > 0 || l.reserved > 0),
        emptyText: 'No products yet.',
        onDraw: (shown) => {
          const active = levels.filter((l) => l.active);
          summary.textContent = `${active.reduce((n, l) => n + l.onHand, 0)} units on hand · ` +
            `${active.reduce((n, l) => n + l.reserved, 0)} reserved · ${active.filter((l) => l.lowStock).length} low or out · showing ${shown}`;
        },
      });

      function fillProductSelects() {
        const options = levels
          .filter((l) => l.active)
          .map((l) => `<option value="${l.dbId}">${esc(l.name)} (${esc(l.sku)})</option>`)
          .join('');
        ['#adjust-product', '#movement-product'].forEach((sel) => {
          const select = $(sel);
          const keep = select.value;
          [...select.options].slice(1).forEach((o) => o.remove());
          select.insertAdjacentHTML('beforeend', options);
          select.value = keep;
        });
      }

      // ---- Stock history
      const movementFilters = () => ({
        productId: $('#movement-product').value,
        type: $('#movement-type').value,
        from: $('#movement-from').value,
        to: $('#movement-to').value,
      });
      const movements = mountTable($('#movements-table'), {
        search: false,
        columns: [
          { label: 'When', cell: (m) => when(m.createdAt), type: 'title' },
          { label: 'Product', cell: (m) => `${esc(m.productName)} <small class="muted">${esc(m.sku)}</small>` },
          { label: 'Change', cell: (m) => esc(labels.movement[m.type] || m.type) },
          {
            label: 'On hand',
            cell: (m) => (m.quantityChange ? `<strong class="${m.quantityChange < 0 ? 'qty-down' : 'qty-up'}">${m.quantityChange > 0 ? '+' : ''}${m.quantityChange}</strong>` : '—'),
          },
          { label: 'Reserved', cell: (m) => (m.reservedChange ? `${m.reservedChange > 0 ? '+' : ''}${m.reservedChange}` : '—') },
          { label: 'By', cell: (m) => esc(m.userName || (m.orderReference ? 'Customer' : '—')) },
          { label: 'Reference / reason', cell: (m) => [m.orderReference, m.transactionReference, m.notes].filter(Boolean).map(esc).join('<br>') || '—' },
        ],
        load: async () => (await A.movements(movementFilters())).movements,
        emptyText: 'No stock changes recorded yet.',
      });
      ['#movement-product', '#movement-type', '#movement-from', '#movement-to'].forEach((sel) =>
        $(sel).addEventListener('change', () => movements.reload())
      );

      // ---- Record stock
      const dialog = $('#stock-dialog');
      const form = $('#stock-form');
      const typeOf = () => form.elements['adjust-type'].value;
      const showCurrent = () => {
        const level = levels.find((l) => String(l.dbId) === $('#adjust-product').value);
        $('#adjust-current').textContent = level
          ? `Now: ${level.onHand} on hand, ${level.reserved} reserved for orders, ${level.available} available.`
          : '';
      };
      const showType = () => {
        const correction = typeOf() === 'adjustment';
        $('#adjust-quantity-label').textContent = correction ? 'Change (+ or −)' : 'Quantity received';
        $('#adjust-quantity').placeholder = correction ? '-2' : '24';
        $('#adjust-reason-optional').hidden = correction;
      };
      $('#adjust-product').addEventListener('change', showCurrent);
      form.addEventListener('change', (e) => e.target.name === 'adjust-type' && showType());

      document.addEventListener('click', (e) => {
        const opener = e.target.closest('[data-stock-open]');
        if (opener) {
          resetForm(form);
          $('#adjust-product').value = opener.dataset.stockOpen || '';
          showType();
          showCurrent();
          T.openDialog(dialog);
          ($('#adjust-product').value ? $('#adjust-quantity') : $('#adjust-product')).focus();
        }
        const history = e.target.closest('[data-history]');
        if (history) {
          $('#movement-product').value = history.dataset.history;
          movements.reload();
          $('#movements-table').scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        const threshold = e.target.closest('[data-threshold]');
        if (threshold) openThreshold(Number(threshold.dataset.threshold));
      });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        showFormStatus(form, '');
        const correction = typeOf() === 'adjustment';
        const valid = T.validateForm(form, {
          'adjust-product': (v) => (!v ? 'Choose a product.' : ''),
          'adjust-quantity': (v) =>
            !/^-?\d+$/.test(v) || Number(v) === 0
              ? 'Enter a whole number that is not 0.'
              : !correction && Number(v) < 0
                ? 'Stock received must be more than 0. Choose "Correction" to remove stock.'
                : '',
          'adjust-reason': (v) => (correction && v.length < 3 ? 'Say why the stock changed (at least 3 characters).' : ''),
        });
        if (!valid) return;
        await busy($('#stock-submit'), async () => {
          try {
            const { level } = await A.adjustStock({
              productId: Number($('#adjust-product').value),
              type: typeOf(),
              quantity: Number($('#adjust-quantity').value),
              reason: $('#adjust-reason').value.trim(),
            });
            T.closeDialog(dialog);
            T.toast(`${level.name}: ${level.onHand} on hand, ${level.available} available.`);
            await table.reload();
            await movements.reload();
          } catch (error) {
            showFieldErrors(error, { quantity: 'adjust-quantity', reason: 'adjust-reason', productId: 'adjust-product' });
            showFormStatus(form, errorText(error));
          }
        });
      });

      // ---- Low-stock level (admins)
      const thresholdDialog = $('#threshold-dialog');
      const thresholdForm = $('#threshold-form');
      let thresholdFor = null;
      function openThreshold(id) {
        const level = levels.find((l) => l.dbId === id);
        if (!level) return;
        thresholdFor = level;
        resetForm(thresholdForm);
        $('#threshold-product').textContent = `${level.name}: ${level.available} available now.`;
        $('#threshold-value').value = String(level.lowStockThreshold);
        T.openDialog(thresholdDialog);
        $('#threshold-value').focus();
      }
      thresholdForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!thresholdFor) return;
        if (!T.validateForm(thresholdForm, { 'threshold-value': (v) => (!/^\d{1,6}$/.test(v) ? 'Enter a whole number, 0 or more.' : '') })) return;
        try {
          await A.setThreshold(thresholdFor.dbId, Number($('#threshold-value').value));
          T.closeDialog(thresholdDialog);
          T.toast('Low-stock level saved');
          await table.reload();
        } catch (error) {
          showFormStatus(thresholdForm, errorText(error));
        }
      });

      return [table];
    },

    /* ===== Pickup orders (cashiers and admins) ===== */
    async orders() {
      const params = new URLSearchParams(location.search);
      const table = mountTable($('#orders-table'), {
        columns: [
          { label: 'Order', cell: (o) => `<span class="sale-ref">${esc(o.reference)}</span><small class="sale-date">${when(o.createdAt)}</small>`, type: 'title' },
          { label: 'Customer', cell: (o) => `${esc(o.customer || '—')}<br><small class="muted">${esc(o.phone || '')}${o.customerType === 'registered' ? ' · account' : ''}</small>` },
          { label: 'Items', cell: (o) => String(o.itemCount) },
          { label: 'Total', cell: (o) => money(o.total) },
          { label: 'Status', cell: (o) => statusBadge(o.status, labels.orderStatus) },
          { label: 'Payment', cell: (o) => paymentCell(o.paymentMethod, o.paymentStatus) },
          { label: 'Actions', type: 'actions', cell: (o) => `<button class="btn" type="button" data-order="${o.id}">Open</button>` },
        ],
        load: async () => (await A.orders({ status: $('#filter-status').value, from: $('#filter-date').value, to: $('#filter-date').value })).orders,
        emptyText: 'No pickup orders yet.',
      });
      $('#filter-status').removeAttribute('data-table-filter'); // filtered on the server, not in the browser
      ['#filter-status', '#filter-date'].forEach((sel) => $(sel).addEventListener('change', () => table.reload()));
      $('[data-reload]').addEventListener('click', () => table.reload());

      const dialog = $('#order-dialog');
      let order = null;

      const actionsHTML = (o) => {
        const open = ['pending', 'confirmed', 'ready'].includes(o.status);
        const paid = o.paymentStatus === 'verified';
        if (!open) return `<p class="muted">This order is ${esc(labels.orderStatus[o.status].toLowerCase())}. No further steps.</p>`;
        return `
          <div class="order-action-row">
            ${o.status === 'pending' ? '<button class="btn-light" type="button" data-order-step="confirmed">Confirm order</button>' : ''}
            ${o.status !== 'ready' ? '<button class="btn-light" type="button" data-order-step="ready">Mark ready for pickup</button>' : ''}
          </div>
          <div class="order-action-row">
            ${paid
              ? '<button class="btn" type="button" data-order-complete>Hand over (picked up)</button>'
              : '<button class="btn" type="button" data-order-collect>Take payment…</button>'}
            ${paid ? '' : '<button class="btn-light btn-danger-light" type="button" data-order-cancel>Cancel order</button>'}
          </div>
          ${paid ? '<p class="muted">Paid orders cannot be cancelled (no refunds in the system).</p>' : ''}
          <div class="form-status" role="alert" hidden></div>`;
      };

      const render = (o) => {
        order = o;
        $('#order-title').textContent = `Order ${o.reference}`;
        $('#order-body').innerHTML = `
          <dl class="order-meta">
            <div><dt>Customer</dt><dd>${esc(o.customer || '—')} ${o.customerType === 'registered' ? T.badge('Account') : T.badge('Guest', 'muted')}</dd></div>
            <div><dt>Mobile</dt><dd>${o.phone ? `<a class="text-link" href="tel:${esc(o.phone)}">${esc(o.phone)}</a>` : '—'}</dd></div>
            <div><dt>Placed</dt><dd>${when(o.createdAt)}</dd></div>
            <div><dt>Pickup status</dt><dd>${statusBadge(o.status, labels.orderStatus)}</dd></div>
            <div><dt>Payment</dt><dd>${paymentCell(o.payment?.method, o.paymentStatus)}</dd></div>
            <div><dt>Transaction</dt><dd>${esc(o.transactionReference)}</dd></div>
          </dl>
          ${o.notes ? `<p class="order-note"><strong>Customer note:</strong> ${esc(o.notes)}</p>` : ''}
          <h3 class="detail-heading">Items</h3>
          ${itemsList(o.items)}
          <div class="summary-total"><span>Total</span><strong>${money(o.total)}</strong></div>
          ${o.payments.length ? `<h3 class="detail-heading">Payments</h3>${o.payments.map(paymentFacts).join('')}` : ''}
          <h3 class="detail-heading">History</h3>
          <ul class="history-list">${o.history
            .map((h) => `<li>${statusBadge(h.status, labels.orderStatus)} <span class="muted">${when(h.at)} · ${esc(h.by || 'Customer')}</span></li>`)
            .join('')}</ul>`;
        $('#order-actions').innerHTML = actionsHTML(o);
      };

      const openOrder = async (id) => {
        try {
          render((await A.order(id)).order);
          T.openDialog(dialog);
        } catch (error) {
          T.toast(errorText(error), 'error');
        }
      };

      // After any change: show the new state and refresh the list.
      const apply = async (button, work, label) => {
        await busy(button, async () => {
          try {
            const result = await work();
            render(result.order);
            T.toast(result.message || 'Saved');
            table.reload();
          } catch (error) {
            showFormStatus($('#order-actions'), errorText(error));
            if (error instanceof T.ApiError && error.status === 409) {
              // Someone else changed it: show the current state.
              A.order(order.id).then((r) => render(r.order)).catch(() => {});
            }
          }
        }, label);
      };

      document.addEventListener('click', async (e) => {
        const opener = e.target.closest('[data-order]');
        if (opener) return openOrder(Number(opener.dataset.order));
        if (!order) return;
        const step = e.target.closest('[data-order-step]');
        if (step) return apply(step, () => A.orderAction(order.id, 'status', { status: step.dataset.orderStep }), 'Updating…');
        const complete = e.target.closest('[data-order-complete]');
        if (complete) return apply(complete, () => A.orderAction(order.id, 'complete'), 'Handing over…');
        const cancel = e.target.closest('[data-order-cancel]');
        if (cancel) {
          const ok = await confirmChoice('Cancel this order?', `Order ${order.reference} will be cancelled and its reserved items go back on the shelf. This cannot be undone.`, 'Cancel order');
          if (ok) apply(cancel, () => A.orderAction(order.id, 'cancel'), 'Cancelling…');
          return;
        }
        if (e.target.closest('[data-order-collect]')) openCollect();
      });

      // ---- Take payment at the counter
      const collect = $('#collect-dialog');
      const collectForm = $('#collect-form');
      const showMethod = () => ($('#collect-gcash').hidden = collectForm.elements['collect-method'].value !== 'gcash');
      collectForm.addEventListener('change', showMethod);
      function openCollect() {
        resetForm(collectForm);
        collectForm.elements['collect-method'].value = order.payment?.method === 'gcash' ? 'gcash' : 'cash';
        $('#collect-complete').checked = true;
        $('#collect-summary').innerHTML = `
          <dl class="order-meta">
            <div><dt>Order</dt><dd>${esc(order.reference)} · ${esc(order.customer || '')}</dd></div>
            <div><dt>Amount to receive</dt><dd><strong>${money(order.total)}</strong></dd></div>
            <div><dt>Customer chose</dt><dd>${methodLabel(order.payment?.method)}</dd></div>
          </dl>`;
        showMethod();
        T.openDialog(collect);
      }
      collectForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        showFormStatus(collectForm, '');
        const method = collectForm.elements['collect-method'].value;
        if (method === 'gcash' && !T.validateForm(collectForm, {
          'collect-reference': (v) => (!/^[A-Za-z0-9 -]{6,40}$/.test(v) ? 'Enter the reference number you found in the store\'s GCash history.' : ''),
        })) return;
        await busy($('#collect-submit'), async () => {
          try {
            const result = await A.orderAction(order.id, 'collect', {
              method,
              gcashReference: method === 'gcash' ? $('#collect-reference').value.trim() : undefined,
              complete: $('#collect-complete').checked,
            });
            T.closeDialog(collect);
            render(result.order);
            T.toast(result.message);
            table.reload();
          } catch (error) {
            showFieldErrors(error, { gcashReference: 'collect-reference' });
            showFormStatus(collectForm, errorText(error));
          }
        }, 'Recording…');
      });

      if (params.get('order')) openOrder(Number(params.get('order')));
      if (params.get('status')) {
        $('#filter-status').value = params.get('status');
        table.reload();
      }
      return [table];
    },

    /* ===== Sales & Payments (cashiers and admins) ===== */
    async salesPayments() {
      const params = new URLSearchParams(location.search);
      [['channel', ['pos', 'online']], ['method', ['cash', 'gcash']], ['status', Object.keys(labels.paymentStatus)]].forEach(
        ([name, allowed]) => {
          const select = filterValue(name);
          if (select && allowed.includes(params.get(name))) select.value = params.get(name);
        }
      );
      const metrics = (rows) => {
        const attempts = rows.flatMap((r) => r.payments);
        const count = (status) => rows.filter((r) => r.paymentStatus === status).length;
        $('#metric-transactions').textContent = String(rows.length);
        $('#metric-pending').textContent = String(count('pending'));
        $('#metric-verified').textContent = String(count('verified'));
        $('#metric-rejected').textContent = String(attempts.filter((p) => p.status === 'rejected').length);
      };

      const table = mountTable($('#sales-table'), {
        columns: [
          {
            label: 'Transaction',
            type: 'title',
            cell: (r) => `<span class="sale-ref">${esc(r.reference)}</span><small class="sale-date">${when(r.createdAt)}</small>`,
          },
          {
            label: 'Customer / order',
            cell: (r) => [r.customer, r.orderReference].filter(Boolean).map(esc).join('<br>') +
              (r.orderStatus ? `<br>${statusBadge(r.orderStatus, labels.orderStatus)}` : ''),
          },
          { label: 'Channel', cell: (r) => esc(labels.channel[r.channel] || '—') + (r.cashier ? `<br><small class="muted">${esc(r.cashier)}</small>` : '') },
          { label: 'Total', cell: (r) => money(r.total) },
          {
            label: 'Payment',
            cell: (r) => (r.payment
              ? `${methodLabel(r.payment.method)}${r.payment.reference ? `<br><small class="muted">${esc(r.payment.reference)}</small>` : ''}<br>`
              : '') + statusBadge(r.paymentStatus, labels.paymentStatus),
          },
          {
            label: 'Actions',
            type: 'actions',
            cell: (r) =>
              `<button class="btn-light" type="button" data-sale="${r.id}">Details</button>` +
              (canReview(r) ? `<button class="btn" type="button" data-review="${r.id}">Review payment</button>` : ''),
          },
        ],
        load: async () => {
          const rows = (await A.sales({ from: $('#filter-date').value, to: $('#filter-date').value })).sales;
          $('#sales-connection').hidden = true;
          metrics(rows);
          return rows;
        },
        filter: (r) => {
          const pick = (name) => filterValue(name)?.value || 'all';
          return (
            (pick('channel') === 'all' || r.channel === pick('channel')) &&
            (pick('method') === 'all' || r.payment?.method === pick('method')) &&
            (pick('status') === 'all' || r.paymentStatus === pick('status'))
          );
        },
        emptyText: 'No sales recorded yet.',
      });
      $('#filter-date').addEventListener('change', () => table.reload());
      $('[data-reload]').addEventListener('click', () => table.reload());

      const find = (id) => table.rows().find((r) => r.id === Number(id));

      // Details
      const details = $('#sale-dialog');
      document.addEventListener('click', async (e) => {
        const button = e.target.closest('[data-sale]');
        if (!button) return;
        try {
          const { sale: r } = await A.sale(button.dataset.sale);
          $('#sale-title').textContent = `Transaction ${r.reference}`;
          $('#sale-body').innerHTML = `
            <dl class="order-meta">
              <div><dt>Date and time</dt><dd>${when(r.createdAt)}</dd></div>
              <div><dt>Channel</dt><dd>${esc(labels.channel[r.channel])}</dd></div>
              <div><dt>Customer / order</dt><dd>${[r.customer, r.orderReference].filter(Boolean).map(esc).join(' · ') || '—'}</dd></div>
              ${r.cashier ? `<div><dt>Cashier</dt><dd>${esc(r.cashier)}</dd></div>` : ''}
              <div><dt>Counts as a sale</dt><dd>${r.countsAsSale ? 'Yes' : 'Not yet (order not picked up)'}</dd></div>
            </dl>
            <h3 class="detail-heading">Items</h3>
            ${itemsList(r.items)}
            <div class="summary-total"><span>Transaction total</span><strong>${money(r.total)}</strong></div>
            <h3 class="detail-heading">Payment attempts</h3>
            ${r.payments.length ? r.payments.slice().reverse().map(paymentFacts).join('') : '<p class="muted">No payment recorded.</p>'}`;
          const review = $('[data-review-from-details]', details);
          review.hidden = !canReview(r);
          review.dataset.review = r.id;
          T.openDialog(details);
        } catch (error) {
          T.toast(errorText(error), 'error');
        }
      });
      $('[data-review-from-details]', details)?.addEventListener('click', () => T.closeDialog(details));

      // Review (verify / reject) one pending payment
      const reviewDialog = $('#review-dialog');
      let reviewing = null;
      document.addEventListener('click', (e) => {
        const button = e.target.closest('[data-review]');
        if (!button) return;
        const row = find(button.dataset.review);
        if (!row || !canReview(row)) return;
        reviewing = row;
        const p = row.payment;
        $('#review-title').textContent = p.method === 'gcash' ? 'Review GCash payment' : 'Record cash payment';
        $('#review-summary').innerHTML = `
          <dl class="order-meta">
            <div><dt>Transaction / order</dt><dd>${esc(row.reference)}${row.orderReference ? ' · ' + esc(row.orderReference) : ''}</dd></div>
            <div><dt>Customer</dt><dd>${esc(row.customer || '—')}</dd></div>
            <div><dt>Method</dt><dd>${methodLabel(p.method)}</dd></div>
            <div><dt>Amount to find</dt><dd><strong>${money(p.amount)}</strong></dd></div>
            ${p.reference ? `<div><dt>GCash reference</dt><dd>${esc(p.reference)}</dd></div>` : ''}
          </dl>`;
        $('#review-reference-wrap').hidden = !(p.method === 'gcash' && !p.reference);
        $('#review-reference').value = '';
        T.setFieldError($('#review-reference'), '');
        showFormStatus(reviewDialog, '');
        T.openDialog(reviewDialog);
      });
      $$('[data-review-decision]', reviewDialog).forEach((button) =>
        button.addEventListener('click', async () => {
          if (!reviewing) return;
          const decision = button.dataset.reviewDecision === 'verify' ? 'verified' : 'rejected';
          const needsRef = decision === 'verified' && !$('#review-reference-wrap').hidden;
          if (needsRef && !/^[A-Za-z0-9 -]{6,40}$/.test($('#review-reference').value.trim())) {
            T.setFieldError($('#review-reference'), 'Enter the reference number shown in the store\'s GCash history.');
            $('#review-reference').focus();
            return;
          }
          await busy(button, async () => {
            try {
              const result = await A.reviewPayment(reviewing.payment.id, decision, needsRef ? $('#review-reference').value.trim() : undefined);
              T.closeDialog(reviewDialog);
              T.toast(result.message);
              table.reload();
            } catch (error) {
              showFieldErrors(error, { gcashReference: 'review-reference' });
              showFormStatus(reviewDialog, errorText(error));
            }
          }, decision === 'verified' ? 'Verifying…' : 'Rejecting…');
        })
      );
      return [table];
    },

    /* ===== Users (admins) ===== */
    async users() {
      const me = await T.staffUser;
      const table = mountTable($('#users-table'), {
        columns: [
          { label: 'User', cell: (u) => `${esc(u.name)}${u.email === me?.email ? ' <small class="muted">(you)</small>' : ''}`, type: 'title' },
          { label: 'Email', cell: text('email') },
          { label: 'Role', cell: (u) => esc(labels.role[u.role] || u.role) + (u.phone ? `<br><small class="muted">${esc(u.phone)}</small>` : '') },
          { label: 'Created', cell: (u) => esc(T.formatDate(u.createdAt)) },
          { label: 'Status', cell: (u) => (u.active ? T.badge('Active') : T.badge('Inactive', 'danger')) },
          {
            label: 'Actions',
            type: 'actions',
            cell: (u) =>
              (u.customerId ? `<button class="btn-light" type="button" data-customer="${u.customerId}">Orders (${u.orders})</button>` : '') +
              (u.email === me?.email
                ? ''
                : `<button class="btn-light" type="button" data-user-toggle="${u.id}">${u.active ? 'Deactivate' : 'Activate'}</button>` +
                  `<button class="btn-light" type="button" data-user-password="${u.id}">Set password</button>`),
          },
        ],
        load: async () => (await A.users()).users,
        filter: (u) => {
          const wanted = filterValue('role')?.value || 'all';
          return wanted === 'all' || u.role === wanted;
        },
        emptyText: 'No user accounts yet.',
      });
      const find = (id) => table.rows().find((u) => u.id === Number(id));

      // Create a staff account
      const userDialog = $('#user-dialog');
      const userForm = $('#user-form');
      document.addEventListener('click', (e) => {
        if (e.target.closest('[data-open-dialog="user-dialog"]')) {
          resetForm(userForm);
          T.openDialog(userDialog);
          $('#user-name').focus();
        }
      });
      userForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        showFormStatus(userForm, '');
        const valid = T.validateForm(userForm, {
          'user-name': (v) => (v.length < 2 ? 'Enter the full name.' : ''),
          'user-email': (v) => (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? 'Enter a valid email address.' : ''),
          'user-role': (v) => (!['cashier', 'admin'].includes(v) ? 'Choose a staff role.' : ''),
          'user-password': (v, f) => (f.value.length < 8 ? 'Use at least 8 characters.' : ''),
        });
        if (!valid) return;
        await busy($('[type="submit"]', userForm), async () => {
          try {
            const result = await A.userAction('create', {
              name: $('#user-name').value.trim(),
              email: $('#user-email').value.trim(),
              role: $('#user-role').value,
              password: $('#user-password').value,
            });
            T.closeDialog(userDialog);
            table.setRows(result.users);
            T.toast(result.message);
          } catch (error) {
            showFieldErrors(error, { name: 'user-name', email: 'user-email', role: 'user-role', password: 'user-password' });
            showFormStatus(userForm, errorText(error));
          }
        }, 'Creating…');
      });

      // Activate / deactivate, set password, customer orders
      const passwordDialog = $('#password-dialog');
      const passwordForm = $('#password-form');
      let passwordFor = null;
      document.addEventListener('click', async (e) => {
        const toggle = e.target.closest('[data-user-toggle]');
        if (toggle) {
          const u = find(toggle.dataset.userToggle);
          if (!u) return;
          const ok = await confirmChoice(
            u.active ? `Deactivate ${u.name}?` : `Activate ${u.name}?`,
            u.active ? 'They will be signed out at once and cannot sign in until the account is activated again. Their records stay.' : 'They will be able to sign in again.',
            u.active ? 'Deactivate' : 'Activate'
          );
          if (!ok) return;
          try {
            const result = await A.userAction(u.active ? 'deactivate' : 'activate', { id: u.id });
            table.setRows(result.users);
            T.toast(result.message);
          } catch (error) {
            T.toast(errorText(error), 'error');
          }
        }
        const pw = e.target.closest('[data-user-password]');
        if (pw) {
          passwordFor = find(pw.dataset.userPassword);
          if (!passwordFor) return;
          resetForm(passwordForm);
          $('#password-user').textContent = `${passwordFor.name} (${passwordFor.email})`;
          T.openDialog(passwordDialog);
          $('#password-value').focus();
        }
        const customer = e.target.closest('[data-customer]');
        if (customer) {
          try {
            const { customer: c } = await A.customer(customer.dataset.customer);
            $('#customer-title').textContent = c.name;
            $('#customer-body').innerHTML = `
              <dl class="order-meta">
                <div><dt>Email</dt><dd>${esc(c.email)}</dd></div>
                <div><dt>Mobile</dt><dd>${esc(c.phone)}</dd></div>
                <div><dt>Customer since</dt><dd>${esc(T.formatDate(c.createdAt))}</dd></div>
                <div><dt>Orders</dt><dd>${c.orders} (${c.openOrders} open)</dd></div>
                <div><dt>Picked-up total</dt><dd>${money(c.spent)}</dd></div>
              </dl>
              <h3 class="detail-heading">Orders</h3>
              ${c.orderHistory.length
                ? `<ul class="history-list">${c.orderHistory
                    .map((o) => `<li><a class="text-link" href="orders.html?order=${o.id}">${esc(o.reference)}</a>
                      ${statusBadge(o.status, labels.orderStatus)} ${statusBadge(o.paymentStatus, labels.paymentStatus)}
                      <span class="muted">${when(o.createdAt)} · ${money(o.total)}</span></li>`)
                    .join('')}</ul>`
                : '<p class="muted">No orders yet.</p>'}`;
            T.openDialog($('#customer-dialog'));
          } catch (error) {
            T.toast(errorText(error), 'error');
          }
        }
      });
      passwordForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!passwordFor) return;
        if (!T.validateForm(passwordForm, { 'password-value': (v, f) => (f.value.length < 8 ? 'Use at least 8 characters.' : '') })) return;
        try {
          const result = await A.userAction('password', { id: passwordFor.id, password: $('#password-value').value });
          T.closeDialog(passwordDialog);
          T.toast(result.message);
        } catch (error) {
          showFormStatus(passwordForm, errorText(error));
        }
      });
      return [table];
    },

    /* ===== Reports (admins) ===== */
    async reports() {
      const form = $('#report-form');
      const today = T.storeToday();
      const showFor = () => $$('[data-for="sales"]').forEach((el) => (el.hidden = $('#report-type').value !== 'sales'));
      $('#report-type').addEventListener('change', showFor);
      showFor();

      const metric = (label, value, note = '') =>
        `<div class="metric"><div class="metric-top">${esc(label)}</div><strong>${esc(value)}</strong><small>${esc(note) || '&nbsp;'}</small></div>`;
      const table = (el, config) => mountTable(el, { search: false, ...config });

      async function show() {
        $('#report-error').hidden = true;
        const type = $('#report-type').value;
        let report;
        try {
          ({ report } = await A.report({ type, period: $('#report-period').value, from: $('#report-from').value, to: $('#report-to').value }));
        } catch (error) {
          $('#report-error').innerHTML = `${icon('triangle-alert')}<span>${esc(errorText(error, 'The report could not be loaded.'))}</span>`;
          $('#report-error').hidden = false;
          return;
        }
        $('#report-from').value = report.from;
        $('#report-to').value = report.to;
        $('#report-range').textContent = `${T.formatDate(report.from + ' 12:00:00')} – ${T.formatDate(report.to + ' 12:00:00')}`;
        $('#report-extra').hidden = type === 'transactions';

        if (type === 'sales') {
          const t = report.totals;
          $('#report-metrics').innerHTML =
            metric('Total sales', money(t.total), `${t.transactions} sales · ${t.items} items`) +
            metric('POS', money(t.pos), `${t.posCount} sales`) +
            metric('Online pickup', money(t.online), `${t.onlineCount} picked up`) +
            metric('Paid by', `${money(t.cash)} cash`, `${money(t.gcash)} GCash · ${money(t.awaiting)} awaiting verification`);
          $('#report-main-title').textContent = { daily: 'Sales by day', weekly: 'Sales by week', monthly: 'Sales by month' }[report.period];
          table($('#report-main'), {
            columns: [
              { label: 'Period', cell: text('label'), type: 'title' },
              { label: 'POS', cell: (r) => money(r.pos) },
              { label: 'Online', cell: (r) => money(r.online) },
              { label: 'Total', cell: (r) => `<strong>${money(r.total)}</strong>` },
              { label: 'Sales', cell: (r) => String(r.transactions) },
              { label: 'Cash / GCash', cell: (r) => `${money(r.cash)} / ${money(r.gcash)}${r.awaiting ? `<br><small class="muted">${money(r.awaiting)} awaiting</small>` : ''}` },
            ],
            load: async () => report.rows,
          });
          $('#report-extra-a-title').textContent = 'Products sold';
          $('#report-extra-b-title').textContent = 'By category';
          const breakdown = [
            { label: 'Name', cell: (r) => `${esc(r.name)}${r.sku ? ` <small class="muted">${esc(r.sku)}</small>` : ''}`, type: 'title' },
            { label: 'Quantity', cell: (r) => String(r.quantity) },
            { label: 'Sales', cell: (r) => money(r.total) },
          ];
          table($('#report-extra-a'), { columns: breakdown, load: async () => report.products, emptyText: 'No sales in this period.' });
          table($('#report-extra-b'), { columns: breakdown, load: async () => report.categories, emptyText: 'No sales in this period.' });
        } else if (type === 'inventory') {
          const s = report.summary;
          $('#report-metrics').innerHTML =
            metric('Products', String(s.products), `${s.outOfStock} out of stock · ${s.lowStock} low`) +
            metric('Units on hand', String(s.unitsOnHand), `${s.unitsReserved} reserved for orders`) +
            metric('Stock value', money(s.stockValue), 'At current selling prices');
          $('#report-main-title').textContent = 'Stock levels (now)';
          table($('#report-main'), {
            columns: [
              { label: 'Product', cell: (l) => `${esc(l.name)} <small class="muted">${esc(l.sku)}</small>`, type: 'title' },
              { label: 'On hand', cell: (l) => String(l.onHand) },
              { label: 'Reserved', cell: (l) => String(l.reserved) },
              { label: 'Available', cell: (l) => String(l.available) },
              { label: 'Status', cell: (l) => (l.available <= 0 ? T.badge('Out', 'danger') : l.lowStock ? T.badge('Low', 'warn') : T.badge('OK')) },
            ],
            load: async () => report.levels.filter((l) => l.active),
          });
          $('#report-extra-a-title').textContent = 'Stock changes in this period';
          $('#report-extra-b-title').textContent = 'Low or out of stock';
          table($('#report-extra-a'), {
            columns: [
              { label: 'Change', cell: (m) => esc(labels.movement[m.type] || m.type), type: 'title' },
              { label: 'Entries', cell: (m) => String(m.count) },
              { label: 'On hand', cell: (m) => String(m.quantityChange) },
              { label: 'Reserved', cell: (m) => String(m.reservedChange) },
            ],
            load: async () => report.movements,
          });
          table($('#report-extra-b'), {
            columns: [
              { label: 'Product', cell: (l) => esc(l.name), type: 'title' },
              { label: 'Available', cell: (l) => String(l.available) },
              { label: 'Low at', cell: (l) => String(l.lowStockThreshold) },
            ],
            load: async () => report.levels.filter((l) => l.active && l.lowStock),
            emptyText: 'Nothing is low on stock.',
          });
        } else {
          const rows = report.rows;
          const sum = (list) => list.reduce((n, r) => n + r.total, 0);
          $('#report-metrics').innerHTML =
            metric('Transactions', String(rows.length), `${rows.filter((r) => r.channel === 'pos').length} POS · ${rows.filter((r) => r.channel === 'online').length} online`) +
            metric('Counted as sales', money(sum(rows.filter((r) => r.countsAsSale))), 'POS + picked-up orders') +
            metric('Awaiting payment', String(rows.filter((r) => ['pending', 'unpaid'].includes(r.paymentStatus)).length), 'Unpaid cash or unverified GCash');
          $('#report-main-title').textContent = 'Transactions';
          table($('#report-main'), {
            columns: [
              { label: 'Transaction', cell: (r) => `${esc(r.reference)}<br><small class="muted">${when(r.createdAt)}</small>`, type: 'title' },
              { label: 'Channel', cell: (r) => esc(labels.channel[r.channel]) },
              { label: 'Customer / order', cell: (r) => [r.customer, r.orderReference].filter(Boolean).map(esc).join('<br>') || '—' },
              { label: 'Total', cell: (r) => money(r.total) },
              { label: 'Payment', cell: (r) => paymentCell(r.payment?.method, r.paymentStatus) },
              { label: 'Sale?', cell: (r) => (r.countsAsSale ? 'Yes' : statusBadge(r.orderStatus, labels.orderStatus)) },
            ],
            load: async () => rows,
          });
        }
        hydrateIcons($('#report-metrics'));
      }

      if (!$('#report-to').value) $('#report-to').value = today;
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        show();
      });
      $('#report-type').addEventListener('change', () => {
        $('#report-from').value = '';
        show();
      });
      $('#report-period').addEventListener('change', () => {
        $('#report-from').value = '';
        show();
      });
      await show();
      return [];
    },
  };

  const canReview = (row) =>
    row && row.payment && row.payment.status === 'pending' && row.paymentStatus !== 'void' &&
    (row.payment.method === 'gcash' || row.channel === 'online');

  /* ---------- Product and category editors ---------- */

  const PLACEHOLDER_IMAGE = 'assets/images/products/placeholder.svg';
  const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
  const PRICE_PATTERN = /^\d{1,7}(\.\d{1,2})?$/;

  function connectProductEditor({ current, reload }) {
    const dialog = $('#product-dialog');
    const form = $('form[data-product-form]', dialog);
    const deleteDialog = $('#delete-product-dialog');
    const field = (id) => $('#' + id, form);
    const imageInput = field('product-image-file');
    const previewImg = $('#product-image-preview img', form);
    const removeImage = $('#product-image-remove', form);
    const imageNote = $('#product-image-note', form);
    let image = '';
    let editing = null;

    const showImage = () => {
      previewImg.src = T.assetUrl(image || PLACEHOLDER_IMAGE);
      previewImg.alt = image ? 'Selected product photo' : 'No photo selected';
      removeImage.hidden = !image;
      if (!imageNote.dataset.busy) imageNote.textContent = image ? '' : 'No photo yet: a plain placeholder picture is shown in the store.';
    };

    const rules = {
      'product-name': (v) => (v.length < 2 ? 'Enter the product name (at least 2 letters).' : ''),
      'product-sku': (v) => (v && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(v) ? 'Use letters, numbers, dashes, or dots only, or leave it empty.' : ''),
      'product-category': (v) => (!v ? 'Choose a category.' : ''),
      'product-unit': (v) => (!v ? 'Enter the selling unit, for example "Per pack".' : ''),
      'product-price': (v) =>
        !PRICE_PATTERN.test(v) || Number(v) <= 0 ? 'Enter a price above 0, like 18 or 18.50 (no ₱ sign or commas).' : '',
      'product-threshold': (v) => (v && !/^\d{1,6}$/.test(v) ? 'Enter a whole number, 0 or more.' : ''),
    };

    function open(product) {
      editing = product;
      resetForm(form);
      T.setFieldError(imageInput, '');
      $('#product-dialog-title').textContent = product ? 'Edit product' : 'Add product';
      $('#product-submit').textContent = product ? 'Save changes' : 'Add product';
      field('product-name').value = product?.name || '';
      field('product-sku').value = product?.sku || '';
      field('product-category').value = product?.categoryId || '';
      field('product-unit').value = product?.unit || '';
      field('product-price').value = product ? String(product.price) : '';
      field('product-threshold').value = product ? String(product.lowStockThreshold) : '';
      field('product-description').value = product?.description || '';
      form.elements.active.value = !product || product.active ? 'yes' : 'no';
      image = product?.image || '';
      showImage();
      T.openDialog(dialog);
      field('product-name').focus();
    }

    imageInput.addEventListener('change', async () => {
      const file = imageInput.files[0];
      imageInput.value = '';
      if (!file) return;
      T.setFieldError(imageInput, '');
      if (!IMAGE_TYPES.includes(file.type)) return T.setFieldError(imageInput, 'Choose a JPG, PNG, or WebP image.');
      if (file.size > MAX_IMAGE_BYTES) return T.setFieldError(imageInput, 'That image is larger than 2 MB. Choose a smaller one.');
      imageNote.dataset.busy = '1';
      imageNote.textContent = 'Uploading the photo…';
      try {
        image = (await A.uploadImage(file, 'product')).path;
        imageNote.textContent = 'Photo uploaded. Save the product to use it.';
      } catch (error) {
        T.setFieldError(imageInput, errorText(error));
        imageNote.textContent = '';
      } finally {
        delete imageNote.dataset.busy;
        showImage();
      }
    });
    removeImage.addEventListener('click', () => {
      image = '';
      showImage();
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      showFormStatus(form, '');
      if (!T.validateForm(form, rules)) return;
      const payload = {
        id: editing?.dbId,
        name: field('product-name').value.trim(),
        sku: field('product-sku').value.trim().toUpperCase(),
        categoryId: field('product-category').value,
        unit: field('product-unit').value.trim(),
        price: field('product-price').value.trim(),
        description: field('product-description').value.trim(),
        active: form.elements.active.value === 'yes',
        lowStockThreshold: field('product-threshold').value.trim() === '' ? null : Number(field('product-threshold').value),
        image,
      };
      await busy($('#product-submit'), async () => {
        try {
          const { product, message } = await A.saveProduct(payload);
          T.closeDialog(dialog);
          await reload();
          T.toast(`${product.name}: ${message.toLowerCase()}`);
          $(`[data-edit-product="${product.dbId}"]`)?.focus();
        } catch (error) {
          showFieldErrors(error, {
            name: 'product-name', sku: 'product-sku', categoryId: 'product-category', unit: 'product-unit',
            price: 'product-price', lowStockThreshold: 'product-threshold', description: 'product-description', image: 'product-image-file',
          });
          showFormStatus(form, errorText(error));
        }
      });
    });

    // Remove: deleted if never used, archived otherwise (the server decides).
    let pending = null;
    const confirmButton = $('[data-confirm-delete]', deleteDialog);
    function askDelete(product) {
      pending = product;
      $('#delete-product-summary').innerHTML = `
        <div class="product-cell">
          <img src="${esc(T.assetUrl(product.image || PLACEHOLDER_IMAGE))}" alt="" width="56" height="56" data-product-image>
          <span><strong>${esc(product.name)}</strong><small>${esc(product.sku)} · ${money(product.price)} · ${product.onHand} on hand</small></span>
        </div>`;
      showFormStatus(deleteDialog, '');
      T.openDialog(deleteDialog);
      $('.dialog-actions [data-close-dialog]', deleteDialog).focus();
    }
    confirmButton.addEventListener('click', () =>
      busy(confirmButton, async () => {
        if (!pending) return;
        try {
          const result = await A.deleteProduct(pending.dbId);
          T.closeDialog(deleteDialog);
          await reload();
          T.toast(result.message);
        } catch (error) {
          showFormStatus(deleteDialog, errorText(error));
        }
      }, 'Removing…')
    );

    document.addEventListener('click', async (e) => {
      if (e.target.closest('[data-product-add]')) open(null);
      const find = (id) => current().find((p) => p.dbId === Number(id));
      const edit = e.target.closest('[data-edit-product]');
      if (edit && find(edit.dataset.editProduct)) open(find(edit.dataset.editProduct));
      const del = e.target.closest('[data-delete-product]');
      if (del && find(del.dataset.deleteProduct)) askDelete(find(del.dataset.deleteProduct));
      const restore = e.target.closest('[data-restore-product]');
      if (restore) {
        try {
          const { product } = await A.setProductActive(Number(restore.dataset.restoreProduct), true);
          await reload();
          T.toast(`${product.name} is back in the store.`);
        } catch (error) {
          T.toast(errorText(error), 'error');
        }
      }
    });
  }

  function connectCategoryEditor({ reload, current }) {
    const dialog = $('#category-dialog');
    const form = $('form[data-admin-form="category"]', dialog);
    if (!form) return;
    document.addEventListener('click', async (e) => {
      if (e.target.closest('[data-open-dialog="category-dialog"]')) {
        resetForm(form);
        T.openDialog(dialog);
        $('#category-name').focus();
      }
      const del = e.target.closest('[data-delete-category]');
      if (del) {
        const category = current().find((c) => c.dbId === Number(del.dataset.deleteCategory));
        if (!category) return;
        const ok = await confirmChoice(`Delete ${category.name}?`, 'This category has no products. It is removed from the store and from Website Content.', 'Delete category');
        if (!ok) return;
        try {
          await A.deleteCategory(category.dbId);
          await reload();
          T.toast('Category deleted');
        } catch (error) {
          T.toast(errorText(error), 'error');
        }
      }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      showFormStatus(form, '');
      const valid = T.validateForm(form, {
        'category-name': (v) => (v.length < 2 ? 'Enter the category name.' : ''),
        'category-slug': (v) => (v && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(v) ? 'Use lowercase letters, numbers and dashes, like "canned-goods".' : ''),
      });
      if (!valid) return;
      await busy($('[type="submit"]', form), async () => {
        try {
          await A.createCategory({ name: $('#category-name').value.trim(), slug: $('#category-slug').value.trim() });
          T.closeDialog(dialog);
          await reload();
          T.toast('Category added. Set its picture and description in Website Content.');
        } catch (error) {
          showFieldErrors(error, { name: 'category-name', slug: 'category-slug' });
          showFormStatus(form, errorText(error));
        }
      });
    });
  }

  /* ---------- 4. Start-up ---------- */

  document.addEventListener('DOMContentLoaded', async () => {
    const main = $('[data-admin-page]');
    const screen = screens[main?.dataset.adminPage];
    if (!screen) return;

    // Without a store server there is nothing real to show: say so plainly.
    const user = await T.staffUser;
    if (!user) {
      $$('.data-table').forEach((table) => {
        table.innerHTML = `<tbody><tr class="table-state is-error"><td>The store server cannot be reached, so no records are shown and nothing can be saved.</td></tr></tbody>`;
      });
      $('#sales-connection')?.removeAttribute('hidden');
      return;
    }
    try {
      const tables = await screen();
      connectToolbar(tables);
    } catch (error) {
      console.error(error);
      T.toast(errorText(error, 'Some records could not be loaded. Please refresh the page.'), 'error');
    }
  });
})();

/*
 * Point of sale (pos.html), for cashiers and admins.
 *
 * Products, prices and available stock come from the server (api/admin/pos.php).
 * "Complete sale" records the sale on the server, which re-checks every price and
 * the stock under a database lock, deducts the stock, records the payment, and
 * returns the receipt. Nothing is recorded in the browser.
 *   Cash  -> recorded as paid. "Cash received" is optional; it only shows the change.
 *   GCash -> paid only if the cashier ticks that they found the payment in the
 *            store's GCash account and enters its reference; otherwise the sale is
 *            saved as "awaiting verification" for Sales & Payments.
 * Needs data.js, icons.js and core.js loaded first.
 */
(function () {
  'use strict';

  const T = window.StoreApp;
  const { $, escapeHTML: esc, money } = T;
  const MAX_QTY = 99;
  const MONEY_PATTERN = /^\d{1,7}(\.\d{1,2})?$/;

  let products = [];
  let methods = [];
  let sale = {}; // { productId: quantity } — lives only in memory until the sale is recorded
  let busy = false;

  const byId = (id) => products.find((p) => p.id === id);
  const lines = () =>
    Object.entries(sale)
      .map(([id, qty]) => {
        const product = byId(id);
        return product ? { product, qty, lineTotal: product.price * qty } : null;
      })
      .filter(Boolean);
  const total = (list) => Math.round(list.reduce((sum, l) => sum + l.lineTotal, 0) * 100) / 100;
  const itemCount = (list) => list.reduce((sum, l) => sum + l.qty, 0);
  const methodId = () => document.querySelector('input[name="pos-payment"]:checked')?.value;

  /* ---------- Rendering ---------- */

  function renderProducts() {
    const query = $('#pos-search').value.trim().toLowerCase();
    const category = $('#pos-category').value;
    const matches = products.filter(
      (p) =>
        (p.name.toLowerCase().includes(query) || (p.sku || '').toLowerCase().includes(query)) &&
        (category === 'all' || p.categoryId === category)
    );

    $('#pos-products').innerHTML = matches.length
      ? matches
          .map((p) => {
            const left = p.available - (sale[p.id] || 0);
            return `
              <button class="pos-item" type="button" data-pos-add="${esc(p.id)}"
                ${left > 0 ? '' : 'disabled'} aria-label="Add ${esc(p.name)}, ${money(p.price)}, ${p.available} available">
                <img src="${esc(T.assetUrl(p.image || 'assets/images/products/placeholder.svg'))}" alt="" width="600" height="600" data-product-image
                  loading="lazy" decoding="async">
                <div>
                  <strong>${esc(p.name)}</strong>
                  <small>${esc(p.unit)} · ${money(p.price)}${p.demoPrice ? ' <span class="demo-price">(demo)</span>' : ''}</small>
                  ${p.available > 0
                    ? `<small class="stock ${p.available <= 5 ? 'low' : ''}">${p.available} available</small>`
                    : '<small class="stock out">Out of stock</small>'}
                </div>
              </button>`;
          })
          .join('')
      : `<div class="panel state-panel">${icon('search')}
           <div><strong>${products.length ? 'No products match.' : 'No products to sell yet.'}</strong>
           <p>${products.length ? 'Try another name or category.' : 'Add products and record stock in Admin first.'}</p></div></div>`;
  }

  function renderSale() {
    const list = lines();
    const box = $('#pos-lines');

    box.innerHTML = list.length
      ? list
          .map(
            ({ product, qty, lineTotal }) => `
              <div class="receipt-line">
                <div>
                  ${esc(product.name)}
                  <div class="muted">${money(product.price)} each</div>
                </div>
                <div class="qty qty-dark" role="group" aria-label="Quantity of ${esc(product.name)}">
                  <button type="button" data-pos-qty="${esc(product.id)}" data-delta="-1"
                    aria-label="Remove one ${esc(product.name)}">${icon('minus')}</button>
                  <output>${qty}</output>
                  <button type="button" data-pos-qty="${esc(product.id)}" data-delta="1"
                    aria-label="Add one ${esc(product.name)}" ${qty >= Math.min(MAX_QTY, product.available) ? 'disabled' : ''}>${icon('plus')}</button>
                </div>
                <div class="receipt-line-end">
                  <strong>${money(lineTotal)}</strong>
                  <button type="button" class="icon-btn" data-pos-remove="${esc(product.id)}"
                    aria-label="Remove ${esc(product.name)} from sale">${icon('x')}</button>
                </div>
              </div>`
          )
          .join('')
      : '<p class="muted">No items added yet. Tap a product to add it.</p>';

    const sum = total(list);
    const count = itemCount(list);
    $('#pos-count').textContent = `${count} ${count === 1 ? 'item' : 'items'}`;
    $('#pos-subtotal').textContent = money(sum);
    $('#pos-total').textContent = money(sum);
    $('#pos-mobile-total').textContent = money(sum);
    $('#pos-mobile-count').textContent = `${count} ${count === 1 ? 'item' : 'items'}`;
    $('#pos-complete').disabled = !list.length || busy;
    $('#pos-clear').disabled = !list.length || busy;
    const demoNote = $('#pos-demo-note');
    if (demoNote) demoNote.hidden = !list.some((l) => l.product.demoPrice);
    renderPayment();
  }

  function renderPayment() {
    const method = methodId();
    $('#pos-cash-fields').hidden = method !== 'cash';
    $('#pos-gcash-fields').hidden = method !== 'gcash';
    const received = $('#pos-cash-received').value.trim();
    const change = $('#pos-change');
    const sum = total(lines());
    if (method === 'cash' && received && MONEY_PATTERN.test(received) && sum > 0) {
      const diff = Math.round((Number(received) - sum) * 100) / 100;
      change.textContent = diff >= 0 ? `Change: ${money(diff)}` : `Short by ${money(-diff)}`;
      change.classList.toggle('is-short', diff < 0);
    } else {
      change.textContent = '';
    }
  }

  function changeQty(id, next) {
    const product = byId(id);
    if (!product) return;
    if (next <= 0) delete sale[id];
    else if (next > product.available) {
      T.toast(`Only ${product.available} of ${product.name} available.`, 'error');
      return;
    } else if (next > MAX_QTY) {
      T.toast(`Up to ${MAX_QTY} of one product per sale.`, 'error');
      return;
    } else sale[id] = next;
    renderSale();
    renderProducts();
  }

  const showError = (message) => {
    const box = $('#pos-error');
    box.innerHTML = `${icon('triangle-alert')}<span>${esc(message)}</span>`;
    box.hidden = !message;
  };

  /* ---------- Recording the sale ---------- */

  async function completeSale() {
    if (busy) return;
    showError('');
    const list = lines();
    if (!list.length) {
      T.toast('Add at least one product first.', 'error');
      return;
    }
    const method = methodId();
    const payload = {
      paymentMethod: method,
      items: list.map((l) => ({ productId: Number(l.product.id), quantity: l.qty })),
    };
    if (method === 'cash') {
      const received = $('#pos-cash-received').value.trim();
      if (received) {
        if (!MONEY_PATTERN.test(received)) return showError('Enter the cash received like 500 or 120.50, or leave it empty.');
        if (Number(received) < total(list)) return showError('The cash received is less than the total.');
        payload.cashReceived = received;
      }
    } else {
      payload.gcashReference = $('#pos-gcash-reference').value.trim();
      payload.gcashVerified = $('#pos-gcash-checked').checked;
      if (payload.gcashVerified && !payload.gcashReference) {
        $('#pos-gcash-reference').focus();
        return showError('Enter the GCash reference number you found in the store\'s GCash account.');
      }
    }

    busy = true;
    const button = $('#pos-complete');
    button.textContent = 'Recording sale…';
    renderSale();
    try {
      const { sale: receipt } = await T.api.admin.posSale(payload);
      showReceipt(receipt);
      sale = {};
      $('#pos-cash-received').value = '';
      $('#pos-gcash-reference').value = '';
      $('#pos-gcash-checked').checked = false;
      await loadProducts();
    } catch (error) {
      if (error instanceof T.ApiError && error.code === 'INSUFFICIENT_STOCK') {
        await loadProducts();
        showError(`${error.message} ${Object.values(error.fields).join(' ')}`);
      } else if (error instanceof T.OfflineError) {
        showError('The store server cannot be reached, so the sale was NOT recorded. Check the connection and try again.');
      } else {
        showError(error.message);
      }
    } finally {
      busy = false;
      button.textContent = 'Complete sale';
      renderSale();
      renderProducts();
    }
  }

  function showReceipt(r) {
    const payment = r.payment || {};
    const paid = r.paymentStatus === 'verified';
    const paymentLine = payment.method === 'gcash'
      ? `GCash${payment.reference ? ` · Ref ${payment.reference}` : ''} — ${paid ? 'verified by staff' : 'AWAITING VERIFICATION (not yet paid)'}`
      : 'Cash — paid';
    $('#receipt-body').innerHTML = `
      <div class="receipt-print" id="receipt-print-area">
        <p class="receipt-store"><strong data-site-text="identity.storeName">${esc($('[data-site-text="identity.storeName"]')?.textContent || 'Janet Store')}</strong></p>
        <dl class="order-meta">
          <div><dt>Receipt</dt><dd>${esc(r.reference)}</dd></div>
          <div><dt>Date</dt><dd>${esc(T.formatDate(r.createdAt, true))}</dd></div>
          <div><dt>Cashier</dt><dd>${esc(r.cashier || '—')}</dd></div>
        </dl>
        <ul class="summary-list">
          ${r.items
            .map(
              (item) =>
                `<li><span>${esc(item.name)} <span class="muted">× ${item.quantity} · ${money(item.unitPrice)}</span></span>
                 <span>${money(item.lineTotal)}</span></li>`
            )
            .join('')}
        </ul>
        <div class="summary-total"><span>Total</span><strong>${money(r.total)}</strong></div>
        ${r.cashReceived != null ? `<div class="summary-row"><span>Cash received</span><span>${money(r.cashReceived)}</span></div>
          <div class="summary-row"><span>Change</span><strong>${money(r.change)}</strong></div>` : ''}
        <p><strong>Payment:</strong> ${esc(paymentLine)}</p>
        ${products.some((p) => p.demoPrice && r.items.some((i) => i.productId === p.id))
          ? '<p class="muted">Demo prices: Janet Store has not published its actual prices yet.</p>' : ''}
      </div>
      <p class="form-status info">${icon('circle-check')}<span>Sale recorded and stock updated.</span></p>`;
    T.openDialog($('#receipt-dialog'));
  }

  async function loadProducts() {
    const data = await T.api.admin.posProducts();
    products = data.products;
    // Drop sale lines for products that are no longer sold.
    Object.keys(sale).forEach((id) => {
      if (!byId(id)) delete sale[id];
    });
  }

  /* ---------- Setup ---------- */

  document.addEventListener('DOMContentLoaded', async () => {
    if (!$('#pos-products')) return;

    try {
      const [categories, loadedMethods] = await Promise.all([T.api.getCategories(), T.api.getPaymentMethods()]);
      await loadProducts();
      methods = loadedMethods;
      const used = new Set(products.map((p) => p.categoryId));
      $('#pos-category').insertAdjacentHTML(
        'beforeend',
        categories.filter((c) => used.has(c.id)).map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')
      );
      // Added after the fieldset's <legend>, which must stay as the group's label.
      $('#pos-payment-options').insertAdjacentHTML(
        'beforeend',
        methods
          .map(
            (m, i) => `
              <label class="choice choice-dark">
                <input type="radio" name="pos-payment" value="${esc(m.id)}" ${i === 0 ? 'checked' : ''}>
                <span>${esc(m.posLabel)}</span>
              </label>`
          )
          .join('')
      );
    } catch (error) {
      const offline = error instanceof T.OfflineError;
      if (!offline) console.error(error);
      $('#pos-connection').textContent = offline ? 'Not connected: sales cannot be recorded' : 'Counter transaction';
      $('#pos-products').innerHTML = `<div class="panel state-panel state-error" role="alert">
        ${icon('triangle-alert')}<span>${offline
          ? 'The POS needs the store server, and it cannot be reached right now. No sale can be recorded.'
          : 'Products could not be loaded. Please refresh the page.'}</span></div>`;
      $('#pos-complete').disabled = true;
      return;
    }

    renderProducts();
    renderSale();

    $('#pos-search').addEventListener('input', renderProducts);
    $('#pos-category').addEventListener('change', renderProducts);
    $('#pos-payment-options').addEventListener('change', renderPayment);
    $('#pos-cash-received').addEventListener('input', renderPayment);
    $('#pos-complete').addEventListener('click', completeSale);
    $('#pos-clear').addEventListener('click', () => {
      sale = {};
      showError('');
      renderSale();
      renderProducts();
      T.toast('Sale cleared');
    });
    $('#receipt-print').addEventListener('click', () => window.print());
    $('#receipt-new-sale').addEventListener('click', () => {
      T.closeDialog($('#receipt-dialog'));
      renderSale();
      renderProducts();
      $('#pos-search').focus();
    });

    // Product buttons and sale lines are re-drawn often, so one listener handles them all.
    document.addEventListener('click', (e) => {
      if (busy) return;
      const add = e.target.closest('[data-pos-add]');
      if (add && !add.disabled) {
        const id = add.dataset.posAdd;
        changeQty(id, (sale[id] || 0) + 1);
        return;
      }
      const qty = e.target.closest('[data-pos-qty]');
      if (qty) {
        const id = qty.dataset.posQty;
        changeQty(id, (sale[id] || 0) + Number(qty.dataset.delta));
        return;
      }
      const remove = e.target.closest('[data-pos-remove]');
      if (remove) changeQty(remove.dataset.posRemove, 0);
    });
  });
})();

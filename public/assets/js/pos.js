/*
 * Point of sale (pos.html). Sales are not recorded on the server yet, so nothing
 * is saved and no stock changes: completing a sale shows a receipt preview that says so.
 * Needs data.js, icons.js and core.js loaded first.
 */
(function () {
  'use strict';

  const T = window.StoreApp;
  const { $, escapeHTML: esc, money } = T;
  const MAX_QTY = 99;

  let products = [];
  let methods = [];
  let sale = {}; // { productId: quantity } — lives only in memory, cleared on refresh

  const lines = () =>
    Object.entries(sale)
      .map(([id, qty]) => {
        const product = products.find((p) => p.id === id);
        return product ? { product, qty, lineTotal: product.price * qty } : null;
      })
      .filter(Boolean);
  const total = (list) => list.reduce((sum, l) => sum + l.lineTotal, 0);
  const itemCount = (list) => list.reduce((sum, l) => sum + l.qty, 0);

  /* ---------- Rendering ---------- */

  function renderProducts() {
    const query = $('#pos-search').value.trim().toLowerCase();
    const category = $('#pos-category').value;
    const matches = products.filter(
      (p) => p.name.toLowerCase().includes(query) && (category === 'all' || p.categoryId === category)
    );

    $('#pos-products').innerHTML = matches.length
      ? matches
          .map(
            (p) => `
              <button class="pos-item" type="button" data-pos-add="${esc(p.id)}"
                ${p.inStock ? '' : 'disabled'} aria-label="Add ${esc(p.name)}, ${money(p.price)}">
                <img src="${esc(T.assetUrl(p.image))}" alt="" width="600" height="600" data-product-image
                  loading="lazy" decoding="async">
                <div>
                  <strong>${esc(p.name)}</strong>
                  <small>${esc(p.unit)} · ${money(p.price)}${p.demoPrice ? ' <span class="demo-price">(demo)</span>' : ''}</small>
                  ${p.inStock ? '' : '<small class="stock out">Out of stock</small>'}
                </div>
              </button>`
          )
          .join('')
      : `<div class="panel state-panel">${icon('search')}
           <div><strong>No products match.</strong><p>Try another name or category.</p></div></div>`;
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
                    aria-label="Add one ${esc(product.name)}" ${qty >= MAX_QTY ? 'disabled' : ''}>${icon('plus')}</button>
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
    $('#pos-complete').disabled = !list.length;
    $('#pos-clear').disabled = !list.length;
    const demoNote = $('#pos-demo-note');
    if (demoNote) demoNote.hidden = !list.some((l) => l.product.demoPrice);
  }

  function changeQty(id, next) {
    if (next <= 0) delete sale[id];
    else if (next > MAX_QTY) {
      T.toast(`Up to ${MAX_QTY} of one product per sale.`, 'error');
      return;
    } else sale[id] = next;
    renderSale();
  }

  /* ---------- Receipt preview ---------- */

  function showReceipt() {
    const list = lines();
    if (!list.length) {
      T.toast('Add at least one product first.', 'error');
      return;
    }
    const methodId = document.querySelector('input[name="pos-payment"]:checked')?.value;
    const method = methods.find((m) => m.id === methodId);
    if (!method) {
      T.toast('Choose a payment method.', 'error');
      return;
    }

    const paymentLine =
      method.id === 'gcash'
        ? 'GCash — must be verified by authorized staff before it counts as paid.'
        : 'Cash — would be recorded as paid once the server confirms the sale.';

    $('#receipt-body').innerHTML = `
      <ul class="summary-list">
        ${list
          .map(
            ({ product, qty, lineTotal }) =>
              `<li><span>${esc(product.name)} <span class="muted">× ${qty}</span></span>
               <span>${money(lineTotal)}</span></li>`
          )
          .join('')}
      </ul>
      <div class="summary-total"><span>Total</span><strong>${money(total(list))}</strong></div>
      <p><strong>Payment:</strong> ${esc(paymentLine)}</p>
      ${list.some((l) => l.product.demoPrice) ? '<p class="muted">Prices are demo values: Janet Store has not published its actual prices yet.</p>' : ''}
      <p class="notice">Not recorded: the sales server is not connected yet, so no transaction was saved and no stock was deducted.</p>`;
    T.openDialog($('#receipt-dialog'));
  }

  /* ---------- Setup ---------- */

  document.addEventListener('DOMContentLoaded', async () => {
    if (!$('#pos-products')) return;

    try {
      const [categories, loadedProducts, loadedMethods] = await Promise.all([
        T.api.getCategories(),
        T.api.getProducts(),
        T.api.getPaymentMethods(),
      ]);
      products = loadedProducts;
      methods = loadedMethods;
      $('#pos-category').insertAdjacentHTML(
        'beforeend',
        categories.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')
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
      console.error(error);
      $('#pos-products').innerHTML = `<div class="panel state-panel state-error" role="alert">
        ${icon('triangle-alert')}<span>Products could not be loaded. Please refresh the page.</span></div>`;
      return;
    }

    renderProducts();
    renderSale();

    $('#pos-search').addEventListener('input', renderProducts);
    $('#pos-category').addEventListener('change', renderProducts);
    $('#pos-complete').addEventListener('click', showReceipt);
    $('#pos-clear').addEventListener('click', () => {
      sale = {};
      renderSale();
      T.toast('Sale cleared');
    });
    $('#receipt-new-sale').addEventListener('click', () => {
      sale = {};
      renderSale();
      T.closeDialog($('#receipt-dialog'));
      $('#pos-search').focus();
    });

    // Product buttons and sale lines are re-drawn often, so one listener handles them all.
    document.addEventListener('click', (e) => {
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

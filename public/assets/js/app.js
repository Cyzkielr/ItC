/*
 * Storefront script (all public pages and the login page).
 * Needs data.js, icons.js and core.js loaded first.
 *
 * Sections:
 *   1. Cart (saved in this browser only)
 *   2. Rendering helpers
 *   3. Home page
 *   4. Products page
 *   5. Cart page
 *   6. Checkout page
 *   7. Order status page
 *   8. Login page
 *   9. Start-up
 *
 * Online orders are not sent to the store's system yet; the order pages say so.
 */
(function () {
  'use strict';

  const T = window.StoreApp;
  const { $, $$, escapeHTML: esc, money } = T;

  /* ---------- 1. Cart ---------- */

  const CART_KEY = 'store_cart'; // { productId: quantity }
  const ORDER_KEY = 'store_last_order'; // the last order placed in this browser
  const MAX_QTY = 99;

  // Carry over a cart or order saved under the previous key names (one time).
  [
    ['tindahan_demo_cart', CART_KEY],
    ['tindahan_last_order', ORDER_KEY],
  ].forEach(([oldKey, newKey]) => {
    try {
      const old = localStorage.getItem(oldKey);
      if (old !== null && localStorage.getItem(newKey) === null) localStorage.setItem(newKey, old);
      localStorage.removeItem(oldKey);
    } catch (error) {
      /* storage unavailable: nothing to migrate */
    }
  });

  const isValidQty = (qty) => Number.isInteger(qty) && qty >= 1 && qty <= MAX_QTY;
  const isCartShape = (value) =>
    value !== null && typeof value === 'object' && !Array.isArray(value);

  // Reads the cart and quietly drops any broken entries.
  function getCart() {
    const saved = T.storage.get(CART_KEY, {}, isCartShape);
    const cart = {};
    Object.entries(saved).forEach(([id, qty]) => {
      if (isValidQty(qty)) cart[id] = qty;
    });
    return cart;
  }

  function saveCart(cart) {
    T.storage.set(CART_KEY, cart);
    updateCartCount();
  }

  // Counts only products that still exist, so old or edited saved data never inflates the badge.
  async function updateCartCount() {
    let products = [];
    try {
      products = await T.api.getProducts();
    } catch (error) {
      console.error(error);
    }
    const count = cartLines(products).reduce((sum, line) => sum + line.qty, 0);
    $$('[data-cart-count]').forEach((el) => (el.textContent = count));
    $$('.cart-link').forEach((el) =>
      el.setAttribute('aria-label', `Shopping cart, ${count} ${count === 1 ? 'item' : 'items'}`)
    );
  }

  // Changes one product's quantity. Returns false when the change is not allowed.
  function setQuantity(productId, qty) {
    const cart = getCart();
    if (qty <= 0) delete cart[productId];
    else if (!isValidQty(qty)) return false;
    else cart[productId] = qty;
    saveCart(cart);
    return true;
  }

  // Joins the saved cart with current product data. Unknown products are dropped.
  function cartLines(products, cart = getCart()) {
    return Object.entries(cart)
      .map(([id, qty]) => {
        const product = products.find((p) => p.id === id);
        return product ? { product, qty, lineTotal: product.price * qty } : null;
      })
      .filter(Boolean);
  }

  const cartTotal = (lines) => lines.reduce((sum, line) => sum + line.lineTotal, 0);

  /* ---------- 2. Rendering helpers ---------- */

  const categoryName = (categories, id) => categories.find((c) => c.id === id)?.name || 'Product';

  function productCard(product, categories) {
    const action = product.inStock
      ? `<button class="add-btn" type="button" data-add="${esc(product.id)}"
           aria-label="Add ${esc(product.name)} to cart">${icon('plus')} Add</button>`
      : `<button class="add-btn" type="button" disabled>Unavailable</button>`;
    // Only "Out of stock" is shown: availability is not tracked yet, so "In stock" would be a claim.
    const stock = product.inStock ? '' : '<span class="stock out">Out of stock</span>';
    const demo = product.demoPrice ? '<small class="demo-price">Demo price</small>' : '';

    // The whole card opens the product details (the name is the keyboard/screen-reader button);
    // the Add button keeps adding one straight to the cart.
    return `
      <article class="product-card" data-product-card="${esc(product.id)}">
        <div class="product-image">
          <img src="${esc(T.assetUrl(product.image))}" alt="${esc(product.name)}" data-product-image
            width="600" height="600" loading="lazy" decoding="async">
        </div>
        <div class="product-info">
          <div class="cat">${esc(categoryName(categories, product.categoryId))}</div>
          <h3><button class="product-open" type="button" data-product-open="${esc(product.id)}"
            aria-haspopup="dialog">${esc(product.name)}</button></h3>
          <div class="unit">${esc(product.unit)}</div>
          ${stock}
          <div class="product-bottom">
            <span class="price-block"><span class="price">${money(product.price)}</span>${demo}</span>
            ${action}
          </div>
        </div>
      </article>`;
  }

  // One line under a price list when any of the prices are demo values.
  const demoPriceNote = (products, id = '') =>
    products.some((p) => p && p.demoPrice)
      ? `<p class="demo-price-note"${id ? ` id="${id}"` : ''}>${icon('info')}
           <span>Demo prices: Janet Store has not published its actual prices yet.</span></p>`
      : '';

  // Keeps exactly one demo-price note after an element (added, kept, or removed).
  function placeDemoNote(after, products, id) {
    document.getElementById(id)?.remove();
    if (after) after.insertAdjacentHTML('afterend', demoPriceNote(products, id));
  }

  // Shows a short message in place of content that could not load.
  const errorBlock = (message) => `
    <div class="panel state-panel state-error" role="alert">
      ${icon('triangle-alert')}<span>${esc(message)}</span>
    </div>`;

  /* ---------- 3. Home page ---------- */

  async function initHome() {
    const categoryGrid = $('#category-grid');
    const featured = $('#featured-products');

    $('#home-search-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const query = $('#home-search').value.trim();
      location.href = 'products.html' + (query ? '?q=' + encodeURIComponent(query) : '');
    });

    if (!categoryGrid && !featured) return;
    try {
      const [categories, products] = await Promise.all([T.api.getCategories(), T.api.getProducts()]);
      if (categoryGrid) {
        categoryGrid.innerHTML = categories
          .map(
            (c) => `
              <a class="category" href="products.html?category=${encodeURIComponent(c.id)}">
                <span class="category-icon">${
                  c.image
                    ? `<img src="${esc(T.assetUrl(c.image))}" alt="" width="44" height="44" loading="lazy">`
                    : icon(c.icon)
                }</span>
                <span>${esc(c.name)}</span>
              </a>`
          )
          .join('');
      }
      if (featured) {
        // One product from each of the first categories, so the home page shows variety.
        const picks = [];
        for (const c of categories) {
          const p = products.find((x) => x.categoryId === c.id && x.inStock && !picks.includes(x));
          if (p) picks.push(p);
          if (picks.length === 4) break;
        }
        for (const p of products) if (picks.length < 4 && !picks.includes(p)) picks.push(p);
        featured.innerHTML = picks.map((p) => productCard(p, categories)).join('');
        featured.insertAdjacentHTML('afterend', demoPriceNote(picks));
      }
    } catch (error) {
      console.error(error);
      if (featured) featured.innerHTML = errorBlock('Products could not be loaded. Please refresh the page.');
    }
  }

  /* ---------- 4. Products page ---------- */

  const SORTERS = {
    default: null,
    az: (a, b) => a.name.localeCompare(b.name),
    za: (a, b) => b.name.localeCompare(a.name),
    low: (a, b) => a.price - b.price || a.name.localeCompare(b.name),
    high: (a, b) => b.price - a.price || a.name.localeCompare(b.name),
  };

  // Pure filtering, kept apart from the page so it is easy to test and reuse.
  function filterProducts(products, { query, category, sort }) {
    const q = query.trim().toLowerCase();
    const results = products.filter(
      (p) => (category === 'all' || p.categoryId === category) && p.name.toLowerCase().includes(q)
    );
    const sorter = SORTERS[sort];
    return sorter ? results.sort(sorter) : results;
  }

  async function initCatalog() {
    const grid = $('#catalog-grid');
    if (!grid) return;

    const search = $('#product-search');
    const categoryFilter = $('#category-filter');
    const sortSelect = $('#sort-products');
    const resultCount = $('#result-count');

    let categories;
    let products;
    try {
      [categories, products] = await Promise.all([T.api.getCategories(), T.api.getProducts()]);
    } catch (error) {
      console.error(error);
      grid.innerHTML = errorBlock('Products could not be loaded. Please refresh the page.');
      resultCount.textContent = '';
      return;
    }

    categoryFilter.innerHTML =
      '<option value="all">All categories</option>' +
      categories.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');

    // Read ?q=, ?category= and ?sort= from the link. Unknown values fall back to the defaults.
    const params = new URLSearchParams(location.search);
    search.value = (params.get('q') || '').slice(0, 80);
    const wantedCategory = params.get('category');
    categoryFilter.value = categories.some((c) => c.id === wantedCategory) ? wantedCategory : 'all';
    sortSelect.value = params.get('sort') in SORTERS ? params.get('sort') : 'default';

    // Keep the current filters in the address bar, so refresh and Back keep them.
    const syncUrl = () => {
      const next = new URLSearchParams();
      if (search.value.trim()) next.set('q', search.value.trim());
      if (categoryFilter.value !== 'all') next.set('category', categoryFilter.value);
      if (sortSelect.value !== 'default') next.set('sort', sortSelect.value);
      const query = next.toString();
      history.replaceState(null, '', location.pathname + (query ? '?' + query : ''));
    };

    const update = () => {
      const results = filterProducts(products, {
        query: search.value,
        category: categoryFilter.value,
        sort: sortSelect.value,
      });

      if (results.length) {
        grid.innerHTML = results.map((p) => productCard(p, categories)).join('');
      } else {
        grid.innerHTML = `
          <div class="panel state-panel">
            ${icon('search')}
            <div>
              <strong>No products found.</strong>
              <p>Try another word, or show every category.</p>
              <button class="btn-light" type="button" data-clear-filters>Clear filters</button>
            </div>
          </div>`;
      }
      resultCount.textContent = `${results.length} ${results.length === 1 ? 'item' : 'items'} found`;
      placeDemoNote(resultCount, results, 'catalog-demo-note');
      syncUrl();
    };

    const clearFilters = () => {
      search.value = '';
      categoryFilter.value = 'all';
      sortSelect.value = 'default';
      update();
      search.focus();
    };

    search.addEventListener('input', update);
    categoryFilter.addEventListener('change', update);
    sortSelect.addEventListener('change', update);
    $('#clear-filters')?.addEventListener('click', clearFilters);
    grid.addEventListener('click', (e) => {
      if (e.target.closest('[data-clear-filters]')) clearFilters();
    });

    update();
  }

  /* ---------- 5. Cart page ---------- */

  async function renderCart() {
    const box = $('#cart-lines');
    if (!box) return;

    let lines;
    try {
      lines = cartLines(await T.api.getProducts());
    } catch (error) {
      console.error(error);
      box.innerHTML = errorBlock('Your cart could not be loaded. Please refresh the page.');
      return;
    }

    const checkoutLink = $('#checkout-link');
    const isEmpty = !lines.length;
    checkoutLink?.classList.toggle('is-disabled', isEmpty);
    checkoutLink?.setAttribute('aria-disabled', String(isEmpty));
    $('[data-clear-cart]')?.toggleAttribute('disabled', isEmpty);

    if (isEmpty) {
      box.innerHTML = `
        <div class="state-panel">
          ${icon('shopping-basket')}
          <div>
            <strong>Your cart is empty.</strong>
            <p><a class="text-link" href="products.html">Browse products →</a></p>
          </div>
        </div>`;
      $('#cart-total').textContent = money(0);
      placeDemoNote(null, [], 'cart-demo-note');
      return;
    }

    box.innerHTML = lines
      .map(
        ({ product, qty, lineTotal }) => `
          <div class="cart-line">
            <div class="cart-item">
              <img class="cart-thumb" src="${esc(T.assetUrl(product.image))}" alt="" width="64" height="64"
                loading="lazy" decoding="async" data-product-image>
              <div>
                <strong>${esc(product.name)}</strong>
                <div class="unit">${esc(product.unit)} · ${money(product.price)} each</div>
              </div>
            </div>
            <div class="qty" role="group" aria-label="Quantity of ${esc(product.name)}">
              <button type="button" data-qty="${esc(product.id)}" data-delta="-1"
                aria-label="Remove one ${esc(product.name)}">${icon('minus')}</button>
              <output aria-live="polite">${qty}</output>
              <button type="button" data-qty="${esc(product.id)}" data-delta="1"
                aria-label="Add one ${esc(product.name)}" ${qty >= MAX_QTY ? 'disabled' : ''}>${icon('plus')}</button>
              <button type="button" class="qty-remove" data-remove="${esc(product.id)}"
                aria-label="Remove ${esc(product.name)} from cart">${icon('trash-2')}</button>
            </div>
            <strong class="line-price">${money(lineTotal)}</strong>
          </div>`
      )
      .join('');

    $('#cart-total').textContent = money(cartTotal(lines));
    placeDemoNote($('#cart-total').closest('.cart-summary'), lines.map((l) => l.product), 'cart-demo-note');
  }

  /* ---------- 6. Checkout page ---------- */

  const PHONE_PATTERN = /^(09\d{9}|\+639\d{9})$/; // 09XXXXXXXXX or +639XXXXXXXXX
  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const summaryHTML = (lines) =>
    lines
      .map(
        ({ product, qty, lineTotal }) => `
          <li>
            <span>${esc(product.name)} <span class="muted">× ${qty}</span></span>
            <span>${money(lineTotal)}</span>
          </li>`
      )
      .join('');

  async function initCheckout() {
    const form = $('#checkout-form');
    if (!form) return;

    const summary = $('#checkout-summary');
    const submit = $('#place-order');
    const options = $('#payment-options');
    const note = $('#payment-note');

    let products;
    let methods;
    try {
      [products, methods] = await Promise.all([T.api.getProducts(), T.api.getPaymentMethods()]);
    } catch (error) {
      console.error(error);
      summary.innerHTML = errorBlock('Your order could not be loaded. Please refresh the page.');
      submit.disabled = true;
      return;
    }

    // Order summary (recalculated from current product data, never from saved totals).
    const showSummary = () => {
      const lines = cartLines(products);
      const isEmpty = !lines.length;
      summary.innerHTML = isEmpty
        ? `<div class="state-panel">${icon('shopping-basket')}
             <div><strong>Your cart is empty.</strong>
             <p>Add products before placing a pickup order.
             <a class="text-link" href="products.html">Browse products →</a></p></div></div>`
        : `<ul class="summary-list">${summaryHTML(lines)}</ul>`;
      $('#checkout-total').textContent = money(cartTotal(lines));
      placeDemoNote($('#checkout-total').closest('.summary-total') || $('#checkout-total'),
        lines.map((l) => l.product), 'checkout-demo-note');
      submit.disabled = isEmpty;
      return lines;
    };
    showSummary();

    // Payment choices come from the approved list: Cash on pickup and GCash only.
    // Added after the fieldset's <legend>, which must stay as the group's label.
    options.insertAdjacentHTML(
      'beforeend',
      methods
        .map(
          (m, i) => `
            <label class="choice">
              <input type="radio" name="payment-method" value="${esc(m.id)}" ${i === 0 ? 'checked' : ''}>
              <span>${esc(m.label)}</span>
            </label>`
        )
        .join('')
    );
    const showNote = () => {
      const chosen = methods.find((m) => m.id === form.elements['payment-method'].value);
      note.textContent = chosen ? chosen.note : '';
    };
    options.addEventListener('change', showNote);
    showNote();

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const lines = showSummary();
      if (!lines.length) {
        T.toast('Your cart is empty.', 'error');
        return;
      }

      const valid = T.validateForm(form, {
        'customer-name': (v) =>
          !v ? 'Please enter your full name.' : v.length < 2 ? 'Name is too short.' : '',
        'customer-phone': (v) =>
          !v
            ? 'Please enter your mobile number.'
            : !PHONE_PATTERN.test(v.replace(/[\s-]/g, ''))
              ? 'Use a PH mobile number, for example 0917 123 4567.'
              : '',
        'customer-email': (v) => (v && !EMAIL_PATTERN.test(v) ? 'Please check the email address.' : ''),
      });
      if (!valid) return;

      submit.disabled = true;
      submit.textContent = 'Placing order…';

      // Saved in this browser only, so the status page can show it. Not sent to the store's system.
      const reference = 'WEB-' + Date.now().toString().slice(-8);
      const method = form.elements['payment-method'].value;
      T.storage.set(ORDER_KEY, {
        reference,
        createdAt: new Date().toISOString(),
        name: $('#customer-name').value.trim(),
        paymentMethod: method,
        paymentStatus: method === 'gcash' ? 'pending' : 'unpaid',
        items: lines.map(({ product, qty }) => ({
          name: product.name,
          unit: product.unit,
          price: product.price,
          demoPrice: product.demoPrice === true,
          qty,
        })),
        total: cartTotal(lines),
      });
      saveCart({});
      location.href = 'order-status.html?ref=' + encodeURIComponent(reference);
    });
  }

  /* ---------- 7. Order status page ---------- */

  const isOrderShape = (o) =>
    o && typeof o.reference === 'string' && Array.isArray(o.items) && Number.isFinite(o.total);

  function initOrderStatus() {
    const box = $('#order-details');
    if (!box) return;

    const wanted = (new URLSearchParams(location.search).get('ref') || '').trim().toUpperCase();
    const lookup = $('#order-lookup');
    if (lookup) $('#lookup-ref').value = wanted;

    if (!wanted) {
      box.innerHTML = `
        <div class="state-panel">${icon('receipt')}
          <div><strong>Enter your order reference.</strong>
          <p>You can find it on the confirmation screen after checkout.</p></div></div>`;
      return;
    }

    const order = T.storage.get(ORDER_KEY, null, isOrderShape);
    if (!order || order.reference !== wanted) {
      box.innerHTML = `
        <div class="state-panel state-error" role="alert">${icon('triangle-alert')}
          <div><strong>We couldn't find ${esc(wanted)} in this browser.</strong>
          <p>Order lookup is not connected to the store yet, so only the last order placed
          on this device can be shown.</p></div></div>`;
      return;
    }

    const paymentLabel =
      order.paymentMethod === 'gcash'
        ? 'GCash — awaiting staff verification'
        : 'Cash on pickup — unpaid until you pay at the counter';

    box.innerHTML = `
      <p class="muted">Order reference</p>
      <h2 class="order-ref">${esc(order.reference)}</h2>
      <dl class="order-meta">
        <div><dt>Name</dt><dd>${esc(order.name)}</dd></div>
        <div><dt>Placed</dt><dd>${esc(T.formatDate(order.createdAt, true))}</dd></div>
        <div><dt>Pickup status</dt><dd>${T.badge("Not yet sent to the store's system", 'warn')}</dd></div>
        <div><dt>Payment</dt><dd>${T.badge(paymentLabel, 'warn')}</dd></div>
      </dl>
      <ul class="summary-list">
        ${order.items
          .map(
            (item) => `
              <li><span>${esc(item.name)} <span class="muted">× ${Number(item.qty)}</span></span>
              <span>${money(item.price * item.qty)}</span></li>`
          )
          .join('')}
      </ul>
      <div class="summary-total"><span>Total</span><strong>${money(order.total)}</strong></div>
      ${demoPriceNote(order.items)}`;
  }

  /* ---------- 8. Login page ---------- */

  // Only same-site staff pages may be opened after sign-in (no open redirects).
  const safeNext = (value) => (/^(admin\/[a-z-]+\.html|pos\.html)$/.test(value || '') ? value : '');

  function initLogin() {
    const form = $('#login-form');
    if (!form) return;
    const message = $('#login-message');
    const submit = $('#login-submit');
    const next = safeNext(new URLSearchParams(location.search).get('next'));

    const showMessage = (text, tone = 'error') => {
      message.className = tone === 'info' ? 'form-status info' : 'form-status';
      message.innerHTML = `${icon(tone === 'info' ? 'info' : 'triangle-alert')}<span></span>`;
      message.querySelector('span').textContent = text;
      message.hidden = false;
    };

    // Already signed in? Offer to continue.
    T.auth
      .session()
      .then(({ user }) => {
        if (user) showMessage(`You are signed in as ${user.name}.`, 'info');
      })
      .catch(() => {});

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      message.hidden = true;
      const valid = T.validateForm(form, {
        'login-email': (v) =>
          !v ? 'Please enter your email.' : !EMAIL_PATTERN.test(v) ? 'Please check the email address.' : '',
        'login-password': (v) => (!v ? 'Please enter your password.' : ''),
      });
      if (!valid) return;

      submit.disabled = true;
      submit.textContent = 'Signing in…';
      try {
        const { user } = await T.auth.login($('#login-email').value.trim(), $('#login-password').value);
        const destination = next || (user.role === 'admin' ? 'admin/index.html' : user.role === 'cashier' ? 'pos.html' : 'index.html');
        location.href = T.assetUrl(destination);
        return;
      } catch (error) {
        $('#login-password').value = '';
        showMessage(
          error instanceof T.OfflineError
            ? 'Sign-in needs the store server, and it cannot be reached right now.'
            : error.message
        );
      } finally {
        submit.disabled = false;
        submit.textContent = 'Sign in';
      }
    });
  }

  /* ---------- 8b. Product details (modal on desktop/tablet, bottom sheet on phones) ---------- */

  /*
   * Opened by clicking a product card (or its name button). Uses the same
   * product data and the same cart as the rest of the site. Stock counts are not
   * available to the website yet, so the quantity limit is the cart's limit of
   * 99 per product (minus what is already in the cart); if the catalogue ever
   * provides a number in product.available, that becomes the limit.
   */
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let detail = null; // { dialog, product, opener }

  function detailDialog() {
    let dialog = $('#product-detail');
    if (dialog) return dialog;
    document.body.insertAdjacentHTML(
      'beforeend',
      `<dialog class="product-detail" id="product-detail" aria-labelledby="pd-name" aria-describedby="pd-summary">
        <div class="pd-panel">
          <div class="pd-grabber" aria-hidden="true"><span></span></div>
          <button class="icon-btn pd-close" type="button" data-pd-close aria-label="Close product details">${icon('x')}</button>
          <div class="pd-scroll">
            <figure class="pd-media">
              <img id="pd-image" alt="" width="600" height="600" data-product-image>
            </figure>
            <div class="pd-info">
              <p class="cat" id="pd-category"></p>
              <h2 id="pd-name" tabindex="-1"></h2>
              <p class="pd-description" id="pd-description" hidden></p>
              <dl class="pd-facts" id="pd-summary">
                <div><dt>Price</dt><dd><span class="price" id="pd-price"></span>
                  <small class="demo-price" id="pd-demo" hidden>Demo price</small></dd></div>
                <div><dt>Unit</dt><dd id="pd-unit"></dd></div>
                <div><dt>Availability</dt><dd id="pd-availability"></dd></div>
              </dl>
              <p class="pd-note" id="pd-in-cart" hidden></p>
            </div>
          </div>
          <div class="pd-buy">
            <div class="qty pd-qty" role="group" aria-label="Quantity">
              <button type="button" data-pd-step="-1" aria-label="Decrease quantity">${icon('minus')}</button>
              <input id="pd-qty" type="number" inputmode="numeric" min="1" max="99" value="1" aria-label="Quantity">
              <button type="button" data-pd-step="1" aria-label="Increase quantity">${icon('plus')}</button>
            </div>
            <button class="btn pd-add" type="button" id="pd-add">Add to cart</button>
            <p class="pd-limit" id="pd-limit" aria-live="polite"></p>
          </div>
        </div>
      </dialog>`
    );
    dialog = $('#product-detail');
    wireDetail(dialog);
    return dialog;
  }

  // Highest quantity that can still be added: stock when known, otherwise the cart limit.
  function detailLimit(product) {
    if (!product.inStock) return 0;
    const stock = Number.isFinite(product.available) ? Math.max(0, Math.floor(product.available)) : MAX_QTY;
    return Math.max(0, Math.min(MAX_QTY, stock) - (getCart()[product.id] || 0));
  }

  function setDetailQty(value) {
    const { product } = detail;
    const limit = detailLimit(product);
    const input = $('#pd-qty');
    const qty = limit === 0 ? 1 : Math.min(Math.max(1, Math.floor(Number(value)) || 1), limit);
    input.value = String(qty);
    input.max = String(Math.max(1, limit));
    input.disabled = limit === 0;
    $('[data-pd-step="-1"]').disabled = limit === 0 || qty <= 1;
    $('[data-pd-step="1"]').disabled = limit === 0 || qty >= limit;
    const add = $('#pd-add');
    add.disabled = limit === 0;
    add.textContent = !product.inStock
      ? 'Out of stock'
      : limit === 0
        ? 'Cart limit reached'
        : `Add to cart · ${money(product.price * qty)}`;
    $('#pd-limit').textContent =
      product.inStock && limit > 0 && qty >= limit && limit < MAX_QTY
        ? `You can add ${limit} more of this product.`
        : product.inStock && limit === 0
          ? `Your cart already has the most allowed (${MAX_QTY}) of this product.`
          : '';
  }

  async function openDetail(id, opener) {
    const [products, categories] = await Promise.all([T.api.getProducts(), T.api.getCategories()]);
    const product = products.find((p) => p.id === id);
    if (!product) {
      T.toast('This product is no longer available.', 'error');
      return;
    }
    const dialog = detailDialog();
    detail = { dialog, product, opener };

    const img = $('#pd-image');
    delete img.dataset.fallback;
    img.src = T.assetUrl(product.image);
    img.alt = product.name;
    $('#pd-category').textContent = categoryName(categories, product.categoryId);
    $('#pd-name').textContent = product.name;
    const description = typeof product.description === 'string' ? product.description.trim() : '';
    $('#pd-description').textContent = description;
    $('#pd-description').hidden = !description; // no description yet: nothing is made up
    $('#pd-price').textContent = money(product.price);
    $('#pd-demo').hidden = !product.demoPrice;
    $('#pd-unit').textContent = product.unit || '—';
    $('#pd-availability').innerHTML = product.inStock
      ? `${T.badge('Available to order')}${
          Number.isFinite(product.available)
            ? ` <span class="muted">${product.available} left</span>`
            : '<small class="pd-stock-note">Stock counts are not tracked yet</small>'
        }`
      : T.badge('Out of stock', 'danger');
    const inCart = getCart()[product.id] || 0;
    $('#pd-in-cart').textContent = inCart ? `Already in your cart: ${inCart}` : '';
    $('#pd-in-cart').hidden = !inCart;
    setDetailQty(1);

    dialog.classList.remove('is-closing');
    $('.pd-panel', dialog).style.transform = '';
    $('.pd-scroll', dialog).scrollTop = 0;
    document.documentElement.classList.add('modal-open'); // stops the page behind from scrolling
    T.openDialog(dialog);
    // Focus starts on the product name (announced with the dialog); Tab reaches Close and the controls.
    $('#pd-name').focus({ preventScroll: true });
  }

  // Closes with a short slide/fade (none when reduced motion is preferred).
  function closeDetail() {
    const dialog = detail?.dialog;
    if (!dialog || !dialog.open || dialog.classList.contains('is-closing')) return;
    if (reduceMotion()) {
      T.closeDialog(dialog);
      return;
    }
    dialog.classList.add('is-closing');
    setTimeout(() => T.closeDialog(dialog), 180);
  }

  function wireDetail(dialog) {
    $('[data-pd-close]', dialog).addEventListener('click', closeDetail);
    // A click on the dimmed backdrop lands on the <dialog> itself, not on the panel.
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) closeDetail();
    });
    // Escape: animate the close instead of the instant default.
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      closeDetail();
    });
    dialog.addEventListener('close', () => {
      dialog.classList.remove('is-closing');
      document.documentElement.classList.remove('modal-open');
      const opener = detail?.opener;
      detail = null;
      if (opener && document.contains(opener)) opener.focus();
    });

    $$('[data-pd-step]', dialog).forEach((button) =>
      button.addEventListener('click', () => setDetailQty(Number($('#pd-qty').value) + Number(button.dataset.pdStep)))
    );
    $('#pd-qty').addEventListener('change', (e) => setDetailQty(e.target.value));
    $('#pd-qty').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        setDetailQty(e.target.value);
        $('#pd-add').click();
      }
    });

    $('#pd-add').addEventListener('click', () => {
      if (!detail) return;
      const { product } = detail;
      setDetailQty($('#pd-qty').value);
      const qty = Number($('#pd-qty').value);
      const limit = detailLimit(product);
      if (!product.inStock || limit === 0 || qty < 1 || qty > limit) return;
      setQuantity(product.id, (getCart()[product.id] || 0) + qty); // the same cart as the card's Add button
      closeDetail();
      T.toast(`Added ${qty} × ${product.name} to your cart`);
    });

    // Phones: drag the sheet down by its top (handle or photo) to close it.
    const panel = $('.pd-panel', dialog);
    let startY = null;
    let dy = 0;
    panel.addEventListener(
      'touchstart',
      (e) => {
        const fromTop = e.target.closest('.pd-grabber, .pd-media') || $('.pd-scroll', dialog).scrollTop === 0;
        if (!window.matchMedia('(max-width: 640px)').matches || !fromTop || e.target.closest('button, input')) return;
        startY = e.touches[0].clientY;
        dy = 0;
      },
      { passive: true }
    );
    panel.addEventListener(
      'touchmove',
      (e) => {
        if (startY === null) return;
        dy = Math.max(0, e.touches[0].clientY - startY);
        if (dy > 0 && !reduceMotion()) panel.style.transform = `translateY(${dy}px)`;
      },
      { passive: true }
    );
    panel.addEventListener('touchend', () => {
      if (startY === null) return;
      startY = null;
      panel.style.transform = '';
      if (dy > 90) closeDetail();
    });
  }

  // Clicking a card (anywhere but its Add button) opens the details.
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-add], a, input, select')) return;
    const trigger = e.target.closest('[data-product-open], [data-product-card]');
    if (!trigger) return;
    const card = trigger.closest('[data-product-card]');
    const id = trigger.dataset.productOpen || card?.dataset.productCard;
    if (id) openDetail(id, $('[data-product-open]', card) || trigger);
  });

  /* ---------- 9. Start-up ---------- */

  // Add, change and remove buttons anywhere on the page (one listener for all of them).
  document.addEventListener('click', async (e) => {
    const addButton = e.target.closest('[data-add]');
    if (addButton) {
      const id = addButton.dataset.add;
      const product = (await T.api.getProducts()).find((p) => p.id === id);
      if (!product || !product.inStock) {
        T.toast('This product is not available right now.', 'error');
        return;
      }
      const current = getCart()[id] || 0;
      if (current >= MAX_QTY) {
        T.toast(`You can add up to ${MAX_QTY} of one product.`, 'error');
        return;
      }
      setQuantity(id, current + 1);
      T.toast(`${product.name} added to cart`);
      return;
    }

    const qtyButton = e.target.closest('[data-qty]');
    if (qtyButton) {
      const id = qtyButton.dataset.qty;
      setQuantity(id, (getCart()[id] || 0) + Number(qtyButton.dataset.delta));
      renderCart();
      return;
    }

    const removeButton = e.target.closest('[data-remove]');
    if (removeButton) {
      setQuantity(removeButton.dataset.remove, 0);
      renderCart();
      return;
    }

    if (e.target.closest('[data-clear-cart]')) {
      saveCart({});
      renderCart();
      T.toast('Cart cleared');
      return;
    }

    // A disabled checkout link should not navigate.
    const disabledLink = e.target.closest('a.is-disabled');
    if (disabledLink) e.preventDefault();
  });

  // Keep every open tab in step when the cart changes in another tab.
  window.addEventListener('storage', (e) => {
    if (e.key === CART_KEY) {
      updateCartCount();
      renderCart();
    }
  });

  document.addEventListener('DOMContentLoaded', () => {
    updateCartCount();
    initHome();
    initCatalog();
    renderCart();
    initCheckout();
    initOrderStatus();
    initLogin();
  });
})();

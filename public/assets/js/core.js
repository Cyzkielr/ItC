/*
 * Shared core — loaded on every page, after data.js and icons.js.
 *
 * Everything lives on one global object, window.StoreApp:
 *   1. DOM and text helpers   ($, $$, escapeHTML, money, formatDate)
 *   2. Safe browser storage   (storage.get / storage.set)
 *   3. Toast messages         (toast)
 *   4. Site paths             (siteRoot, assetUrl)
 *   5. Data access            (request, auth, api) <- the only layer that knows where data comes from
 *   6. Shared UI              (navigation menu, labels, form errors, dialogs)
 */
(function () {
  'use strict';

  const T = (window.StoreApp = window.StoreApp || {});

  /* ---------- 1. DOM and text helpers ---------- */

  T.$ = (selector, root = document) => root.querySelector(selector);
  T.$$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  // Always escape text before putting it into innerHTML.
  const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  T.escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);

  // Formats pesos. Non-numbers show a dash instead of "₱NaN".
  T.money = (amount) => {
    const n = Number(amount);
    if (!Number.isFinite(n)) return '₱ --.--';
    return '₱' + n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  // Server times are store time (Philippines, UTC+8) written as "2026-12-14 09:30:00".
  T.parseDate = (value) => {
    const text = String(value ?? '');
    const server = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(text);
    return new Date(server ? text.replace(' ', 'T') + '+08:00' : text);
  };
  // Dates are always shown in store time, whatever the device's time zone.
  T.formatDate = (iso, withTime = false) => {
    const d = T.parseDate(iso);
    if (Number.isNaN(d.getTime())) return '—';
    const options = withTime
      ? { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' }
      : { month: 'short', day: '2-digit', year: 'numeric', timeZone: 'Asia/Manila' };
    return d.toLocaleString('en-PH', options);
  };
  // Today's date in store time as YYYY-MM-DD (for date filters).
  T.storeToday = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);

  /* ---------- 2. Safe browser storage ---------- */

  // localStorage can be missing, full, or hold broken JSON. Never let that crash a page.
  T.storage = {
    get(key, fallback, isValid = () => true) {
      try {
        const raw = localStorage.getItem(key);
        if (raw === null) return fallback;
        const value = JSON.parse(raw);
        if (isValid(value)) return value;
        console.warn(`[Store] Ignoring invalid saved data in "${key}".`);
      } catch (error) {
        console.warn(`[Store] Could not read "${key}" from browser storage.`, error);
      }
      return fallback;
    },
    set(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
        return true;
      } catch (error) {
        console.warn(`[Store] Could not save "${key}" to browser storage.`, error);
        T.toast('Your browser blocked saving. Changes may be lost on refresh.', 'error');
        return false;
      }
    },
  };

  /* ---------- 3. Toast messages ---------- */

  let toastTimer;
  T.toast = (message, type = 'info') => {
    let el = T.$('#toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.className = 'toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.append(el);
    }
    el.textContent = message;
    el.dataset.type = type;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  };

  /* ---------- 4. Site paths ---------- */

  /*
   * The site root is worked out from this script's own URL (…/assets/js/core.js),
   * so asset and API links resolve correctly from any page depth (index.html,
   * admin/*.html) and under any folder the preview server uses.
   */
  const scriptUrl = document.currentScript ? document.currentScript.src : location.href;
  T.siteRoot = new URL('../../', scriptUrl).href;
  T.assetUrl = (path) => {
    if (!path) return '';
    if (/^(https?:|data:|blob:)/.test(path)) return path;
    return new URL(String(path).replace(/^\/+/, ''), T.siteRoot).href;
  };

  /* ---------- 5. Data access ---------- */

  /*
   * Every page asks StoreApp.api for data and gets a Promise back.
   *  - With the PHP API running, everything comes from the database (public/api/*.php):
   *    catalogue, orders, POS sales, stock, payments, reports, accounts.
   *  - Without it (for example a static preview), only READ-ONLY pages fall back to
   *    the bundled files (assets/data/site-content.json and the catalogue in data.js).
   *    Every write (orders, sales, stock, payments, products) needs the server and
   *    fails with OfflineError: nothing is ever pretended to be saved.
   * A real server error (JSON error response) is never hidden by the fallback.
   */
  const FALLBACK = window.STORE_FALLBACK_DATA;

  class NotConnectedError extends Error {
    constructor(action) {
      super(`${action} is not available yet. The store's server is not connected, so nothing was saved.`);
      this.name = 'NotConnectedError';
    }
  }
  T.NotConnectedError = NotConnectedError;

  // The API answered with an error (validation, sign-in, server problem).
  class ApiError extends Error {
    constructor(status, error) {
      super(error?.message || 'The request failed. Please try again.');
      this.name = 'ApiError';
      this.status = status;
      this.code = error?.code || 'ERROR';
      this.fields = error?.fields || {};
    }
  }
  T.ApiError = ApiError;

  // No PHP server answered (static preview, offline, or PHP not running).
  class OfflineError extends Error {
    constructor() {
      super('The store server cannot be reached right now.');
      this.name = 'OfflineError';
    }
  }
  T.OfflineError = OfflineError;

  let csrfToken = '';

  /** Calls public/api/<path>. Resolves with the JSON body; rejects with ApiError or OfflineError. */
  T.request = async (path, { method = 'GET', body, form } = {}) => {
    const headers = { Accept: 'application/json' };
    if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let response;
    try {
      response = await fetch(new URL('api/' + path, T.siteRoot), {
        method,
        headers,
        credentials: 'same-origin',
        cache: 'no-store',
        body: form || (body !== undefined ? JSON.stringify(body) : undefined),
      });
    } catch (error) {
      throw new OfflineError();
    }
    const type = response.headers.get('Content-Type') || '';
    if (!type.includes('application/json')) throw new OfflineError(); // e.g. PHP not running
    let data;
    try {
      data = await response.json();
    } catch (error) {
      throw new OfflineError();
    }
    if (data && typeof data.csrfToken === 'string') csrfToken = data.csrfToken;
    if (!response.ok || !data || data.ok !== true) throw new ApiError(response.status, data && data.error);
    return data;
  };

  T.auth = {
    /** { user, csrfToken } from the server; rejects with OfflineError when there is no server. */
    session: () => T.request('auth.php'),
    async login(email, password) {
      if (!csrfToken) await T.request('auth.php');
      return T.request('auth.php', { method: 'POST', body: { action: 'login', email, password } });
    },
    async logout() {
      if (!csrfToken) await T.request('auth.php');
      return T.request('auth.php', { method: 'POST', body: { action: 'logout' } });
    },
  };

  const copy = (value) => JSON.parse(JSON.stringify(value));
  const fallback = (key) =>
    FALLBACK && key in FALLBACK
      ? Promise.resolve(copy(FALLBACK[key]))
      : Promise.reject(new Error('Store data could not be loaded.'));

  // Content and catalogue are fetched once per page and shared.
  let contentPromise = null;
  let catalogPromise = null;

  const isPreview = () => new URLSearchParams(location.search).get('preview') === 'draft';

  async function loadContent() {
    try {
      const preview = isPreview();
      const data = await T.request('content.php' + (preview ? '?version=draft' : '')).catch((error) => {
        // A visitor without admin rights simply sees the published site.
        if (preview && error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          return T.request('content.php');
        }
        throw error;
      });
      return { content: data.content, version: data.version, source: 'server' };
    } catch (error) {
      if (!(error instanceof OfflineError)) throw error;
      const response = await fetch(T.assetUrl('assets/data/site-content.json'));
      if (!response.ok) throw new Error('Website content could not be loaded.');
      return { content: await response.json(), version: 'published', source: 'bundled' };
    }
  }

  async function loadCatalog() {
    let catalog;
    try {
      const data = await T.request('catalog.php');
      // Category icons are part of the design, not the database: keep them by slug.
      const icons = {
        ...(FALLBACK?.categoryIcons || {}),
        ...Object.fromEntries((FALLBACK?.categories || []).map((c) => [c.id, c.icon])),
      };
      data.categories.forEach((c) => (c.icon = icons[c.id] || 'package'));
      catalog = { categories: data.categories, products: data.products, source: 'server' };
    } catch (error) {
      if (!(error instanceof OfflineError)) throw error;
      catalog = {
        categories: await fallback('categories'),
        products: await fallback('products'),
        source: 'bundled',
      };
    }
    return catalog;
  }

  // Product changes used to be kept in this browser by the frontend prototype.
  // Products now live in the database, so that old local copy is removed.
  try {
    localStorage.removeItem('store_prototype_products');
  } catch (error) {
    /* storage unavailable */
  }

  // Makes sure a CSRF token is known before the first write of the page.
  const ensureToken = async () => {
    if (!csrfToken) await T.request('auth.php');
  };
  // POST helper: { action, ...fields } -> response body.
  const post = async (path, body) => {
    await ensureToken();
    return T.request(path, { method: 'POST', body });
  };
  const query = (params) => {
    const clean = Object.fromEntries(Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== 'all'));
    const text = new URLSearchParams(clean).toString();
    return text ? '?' + text : '';
  };

  T.api = {
    // ----- Public website
    getSiteContent: () => (contentPromise ||= loadContent()),
    getCatalog: () => (catalogPromise ||= loadCatalog()),
    refreshCatalog: () => {
      catalogPromise = null;
      return T.api.getCatalog();
    },
    getCategories: async () => copy((await T.api.getCatalog()).categories),
    getProducts: async () => copy((await T.api.getCatalog()).products),
    getPaymentMethods: () => fallback('paymentMethods'),

    // ----- Customer: orders and account
    placeOrder: (order) => post('orders.php', { action: 'place', ...order }),
    lookupOrder: (reference, phone) => T.request('orders.php' + query({ reference, phone })),
    cancelOrder: (reference, phone) => post('orders.php', { action: 'cancel', reference, phone }),
    register: (fields) => post('auth.php', { action: 'register', ...fields }),
    getAccount: () => T.request('account.php'),
    updateProfile: (fields) => post('account.php', { action: 'update', ...fields }),
    changePassword: (currentPassword, newPassword) => post('account.php', { action: 'password', currentPassword, newPassword }),

    // ----- Staff (every call is also checked on the server)
    admin: {
      dashboard: () => T.request('admin/dashboard.php'),
      products: () => T.request('admin/products.php'),
      saveProduct: (product) => post('admin/products.php', { action: product.id ? 'update' : 'create', ...product }),
      deleteProduct: (id) => post('admin/products.php', { action: 'delete', id }),
      setProductActive: (id, active) => post('admin/products.php', { action: active ? 'activate' : 'archive', id }),
      categories: () => T.request('admin/categories.php'),
      createCategory: (fields) => post('admin/categories.php', { action: 'create', ...fields }),
      deleteCategory: (id) => post('admin/categories.php', { action: 'delete', id }),
      async uploadImage(file, purpose) {
        await ensureToken();
        const form = new FormData();
        form.append('purpose', purpose);
        form.append('image', file);
        return T.request('admin/upload.php', { method: 'POST', form });
      },
      inventory: () => T.request('admin/inventory.php'),
      movements: (filters) => T.request('admin/inventory.php' + query({ view: 'movements', ...filters })),
      adjustStock: (fields) => post('admin/inventory.php', { action: 'adjust', ...fields }),
      setThreshold: (productId, lowStockThreshold) => post('admin/inventory.php', { action: 'threshold', productId, lowStockThreshold }),
      orders: (filters) => T.request('admin/orders.php' + query(filters)),
      order: (id) => T.request('admin/orders.php' + query({ id })),
      orderAction: (id, action, fields = {}) => post('admin/orders.php', { action, id, ...fields }),
      sales: (filters) => T.request('admin/payments.php' + query(filters)),
      sale: (id) => T.request('admin/payments.php' + query({ id })),
      reviewPayment: (paymentId, decision, gcashReference) =>
        post('admin/payments.php', { action: 'review', paymentId, decision, gcashReference }),
      posProducts: () => T.request('admin/pos.php'),
      posSale: (sale) => post('admin/pos.php', { action: 'sale', ...sale }),
      report: (params) => T.request('admin/reports.php' + query(params)),
      users: () => T.request('admin/users.php'),
      customer: (customerId) => T.request('admin/users.php' + query({ customerId })),
      userAction: (action, fields) => post('admin/users.php', { action, ...fields }),
    },
  };

  /* ---------- 6. Shared UI ---------- */

  // Readable labels for status values, shared by every page.
  T.labels = {
    orderStatus: {
      pending: 'Pending',
      confirmed: 'Confirmed',
      ready: 'Ready for pickup',
      completed: 'Completed',
      cancelled: 'Cancelled',
    },
    paymentStatus: {
      unpaid: 'Unpaid',
      pending: 'Awaiting verification',
      verified: 'Paid',
      rejected: 'Rejected',
      void: 'Not needed (cancelled)',
    },
    paymentMethod: { cash: 'Cash', gcash: 'GCash' },
    movement: {
      stock_in: 'Stock received',
      adjustment: 'Correction',
      pos_sale: 'POS sale',
      pickup_sale: 'Picked up',
      reservation: 'Reserved for order',
      release: 'Reservation released',
    },
    channel: { pos: 'POS', online: 'Online pickup' },
    role: { admin: 'Admin', cashier: 'Cashier', customer: 'Customer' },
  };

  // Tone of each status badge: '' (teal), 'warn' (gold), 'danger' (orange).
  T.statusTone = (value) =>
    ({
      pending: 'warn',
      unpaid: 'warn',
      confirmed: '',
      ready: '',
      completed: '',
      verified: '',
      rejected: 'danger',
      cancelled: 'danger',
      void: 'muted',
    })[value] ?? '';

  T.badge = (text, tone = '') => `<span class="status ${tone}">${T.escapeHTML(text)}</span>`;

  // Form helpers: show one error message under a field, or clear it.
  T.setFieldError = (field, message) => {
    const wrap = field.closest('.field-wrap') || field.parentElement;
    let error = wrap.querySelector('.field-error');
    if (!error) {
      error = document.createElement('p');
      error.className = 'field-error';
      error.id = `${field.id || field.name}-error`;
      wrap.append(error);
    }
    error.textContent = message || '';
    error.hidden = !message;
    field.setAttribute('aria-invalid', message ? 'true' : 'false');
    if (message) field.setAttribute('aria-describedby', error.id);
    else field.removeAttribute('aria-describedby');
  };

  // Runs { fieldId: () => 'error' | '' } checks. Focuses the first invalid field.
  T.validateForm = (form, rules) => {
    let firstInvalid = null;
    Object.entries(rules).forEach(([id, check]) => {
      const field = T.$('#' + id, form);
      if (!field) return;
      const message = check(field.value.trim(), field);
      T.setFieldError(field, message);
      if (message && !firstInvalid) firstInvalid = field;
    });
    firstInvalid?.focus();
    return !firstInvalid;
  };

  // Dialogs use the browser's own <dialog> element (Escape closes it automatically).
  T.openDialog = (dialog) => {
    if (!dialog) return;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  };
  T.closeDialog = (dialog) => {
    if (!dialog) return;
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  };
  // Any button with data-close-dialog closes the dialog it sits in.
  document.addEventListener('click', (e) => {
    const closer = e.target.closest('[data-close-dialog]');
    if (closer) T.closeDialog(closer.closest('dialog'));
  });

  // Mobile menu: opens and closes, announces its state, and closes after a choice.
  function initNav() {
    const toggle = T.$('.menu-toggle');
    const links = T.$('.navlinks');
    if (!toggle || !links) return;

    const setOpen = (open) => {
      links.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', String(open));
    };
    setOpen(false);

    toggle.addEventListener('click', () => setOpen(!links.classList.contains('open')));
    links.addEventListener('click', (e) => {
      if (e.target.closest('a')) setOpen(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && links.classList.contains('open')) {
        setOpen(false);
        toggle.focus();
      }
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.navlinks, .menu-toggle')) setOpen(false);
    });
    // Close the phone menu if the screen is rotated or resized to desktop width.
    window.matchMedia('(min-width: 641px)').addEventListener('change', (e) => {
      if (e.matches) setOpen(false);
    });
  }

  /*
   * Staff pages (admin/*, pos.html). Each page says who may open it:
   *   <main data-admin-page="..." data-roles="admin,cashier">   (default: admin only)
   * A visitor without the right role is sent to the sign-in page, and links
   * marked data-admin-only are hidden from cashiers. This only improves the
   * experience: every request is checked again on the server.
   * T.staffUser resolves with the signed-in staff user (or null without a server).
   */
  let resolveStaff;
  T.staffUser = new Promise((resolve) => (resolveStaff = resolve));

  function initStaffSession() {
    const main = T.$('[data-admin-page]');
    const isPosPage = document.body.classList.contains('pos-page');
    if (!main && !isPosPage) {
      resolveStaff(null);
      return;
    }
    const roles = (main?.dataset.roles || (isPosPage ? 'admin,cashier' : 'admin')).split(',');

    T.auth
      .session()
      .then(({ user }) => {
        if (!user || !roles.includes(user.role)) {
          const here = location.href.slice(T.siteRoot.length).split(/[?#]/)[0];
          location.replace(T.assetUrl('login.html?next=' + encodeURIComponent(here)));
          return;
        }
        document.documentElement.dataset.role = user.role;
        if (user.role !== 'admin') {
          T.$$('[data-admin-only]').forEach((el) => (el.hidden = true));
          // The admin overview is for admins; a cashier's "home" is the order list.
          T.$$('.navbar a.brand[href="index.html"]').forEach((a) => (a.href = 'orders.html'));
        }
        T.$$('[data-staff-name]').forEach((el) => (el.textContent = user.name));
        T.$$('[data-sign-out]').forEach((button) => {
          button.hidden = false;
          button.title = `Signed in as ${user.name}`;
          button.addEventListener('click', async () => {
            button.disabled = true;
            try {
              await T.auth.logout();
              location.href = T.assetUrl('login.html');
            } catch (error) {
              button.disabled = false;
              T.toast('Sign-out failed. Please try again.', 'error');
            }
          });
        });
        resolveStaff(user);
      })
      .catch((error) => {
        if (!(error instanceof T.OfflineError)) console.warn('[Store] Session check failed.', error);
        resolveStaff(null);
      });
  }

  /*
   * Admin sections menu. On tablets and phones the sidebar becomes one button
   * ("Sections: Products") that opens a two-column list of every admin page,
   * instead of a strip of links that has to be swiped sideways.
   * Without JavaScript the full list simply stays visible.
   */
  function initAdminSections() {
    const nav = T.$('.sidebar');
    if (!nav) return;
    const current = T.$('a[aria-current="page"], a.active', nav);
    const list = document.createElement('div');
    list.className = 'sidebar-links';
    list.id = 'admin-sections';
    while (nav.firstChild) list.append(nav.firstChild);

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'sidebar-toggle';
    toggle.setAttribute('aria-controls', list.id);
    toggle.innerHTML = `<span><span class="sidebar-toggle-label">Sections</span>
      <strong>${T.escapeHTML(current ? current.textContent.trim() : 'Admin')}</strong></span>
      <i data-icon="chevron-down"></i>`;
    nav.append(toggle, list);
    nav.classList.add('is-collapsible');
    if (typeof window.hydrateIcons === 'function') window.hydrateIcons(toggle);

    const setOpen = (open) => {
      nav.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', String(open));
    };
    setOpen(false);
    toggle.addEventListener('click', () => setOpen(!nav.classList.contains('open')));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && nav.classList.contains('open')) {
        setOpen(false);
        toggle.focus();
      }
    });
  }

  /*
   * Product photo fallback: if a product image cannot load (missing file, bad
   * saved data, offline), show the plain placeholder picture instead of a broken
   * image. Error events do not bubble, so this listens in the capture phase.
   */
  const PLACEHOLDER = 'assets/images/products/placeholder.svg';
  document.addEventListener(
    'error',
    (e) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement) || img.dataset.fallback === 'done') return;
      if (!img.matches('[data-product-image]')) return;
      img.dataset.fallback = 'done';
      img.src = T.assetUrl(PLACEHOLDER);
    },
    true
  );

  document.addEventListener('DOMContentLoaded', () => {
    initNav();
    initAdminSections();
    initStaffSession();
  });
})();

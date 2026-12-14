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

  T.formatDate = (iso, withTime = false) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    const options = withTime
      ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
      : { month: 'short', day: '2-digit', year: 'numeric' };
    return d.toLocaleString('en-PH', options);
  };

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
   *  - With the PHP API running, data comes from the database (public/api/*.php).
   *  - Without it (for example a static preview), pages fall back to the bundled
   *    files: assets/data/site-content.json and the catalogue in data.js.
   * A real server error (JSON error response) is never hidden by the fallback.
   *
   * Write actions that have no server endpoint yet (orders, POS sales, stock,
   * payments) reject with NotConnectedError so the page shows an honest message.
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
    // Product changes made on Admin > Products in this browser (prototype only).
    catalog.baseProducts = copy(catalog.products);
    catalog.products = T.prototypeProducts.apply(catalog.products, catalog.source);
    return catalog;
  }

  /*
   * Prototype product changes (frontend only, TEMPORARY).
   *
   * Admin > Products can add, edit, and delete products so the screens can be
   * reviewed before the backend exists. Those changes are kept ONLY in this
   * browser's localStorage, as a list of differences on top of the catalogue:
   *   { v: 1, source: 'bundled' | 'server', added: [product], changed: { id: product }, removed: [id] }
   * Nothing is sent to a server, other devices never see it, and clearing the
   * browser's site data (or "Undo all product changes") brings back the catalogue.
   * Replace this with real product API calls in the backend phase.
   */
  const PROTOTYPE_KEY = 'store_prototype_products';
  const IMAGE_PATTERN = /^(assets\/images\/[\w./-]+\.(webp|png|jpe?g|svg)|data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+)$/;
  const PRODUCT_LIMITS = { name: 120, sku: 40, unit: 40 };

  // Returns a clean product, or null when the saved data is not a usable product.
  function cleanProduct(p) {
    if (!p || typeof p !== 'object') return null;
    const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    const product = {
      id: text(p.id, 60),
      sku: text(p.sku, PRODUCT_LIMITS.sku), // optional: the store has not assigned codes yet
      name: text(p.name, PRODUCT_LIMITS.name),
      unit: text(p.unit, PRODUCT_LIMITS.unit),
      price: Math.round(Number(p.price) * 100) / 100,
      demoPrice: p.demoPrice === true,
      categoryId: text(p.categoryId, 60),
      image: typeof p.image === 'string' && IMAGE_PATTERN.test(p.image) ? p.image : '',
      inStock: p.inStock !== false,
    };
    const valid = product.id && product.name && product.unit && product.categoryId &&
      Number.isFinite(product.price) && product.price > 0 && product.price <= 1000000;
    return valid ? product : null;
  }

  const emptyChanges = (source) => ({ v: 1, source, added: [], changed: {}, removed: [] });

  T.prototypeProducts = {
    key: PROTOTYPE_KEY,

    /** The saved differences, cleaned. Always returns a usable object. */
    read(source) {
      const saved = T.storage.get(PROTOTYPE_KEY, null, (v) => v && typeof v === 'object' && v.v === 1);
      if (!saved || (source && saved.source !== source)) return emptyChanges(source || 'bundled');
      return {
        v: 1,
        source: saved.source,
        added: (Array.isArray(saved.added) ? saved.added : []).map(cleanProduct).filter(Boolean),
        changed: Object.fromEntries(
          Object.entries(saved.changed && typeof saved.changed === 'object' ? saved.changed : {})
            .map(([id, p]) => [id, cleanProduct(p)])
            .filter(([id, p]) => p && p.id === id)
        ),
        removed: (Array.isArray(saved.removed) ? saved.removed : []).filter((id) => typeof id === 'string'),
      };
    },

    /** Applies the saved differences to a catalogue product list. */
    apply(products, source) {
      const changes = this.read(source);
      const removed = new Set(changes.removed);
      return products
        .filter((p) => !removed.has(p.id))
        .map((p) => (changes.changed[p.id] ? { ...p, ...changes.changed[p.id] } : p))
        .concat(changes.added.filter((p) => !removed.has(p.id)));
    },

    hasChanges(source) {
      const c = this.read(source);
      return c.added.length + Object.keys(c.changed).length + c.removed.length > 0;
    },

    /** Adds or updates one product. Resolves with the saved product; rejects when the browser cannot save. */
    async save(product, source) {
      const clean = cleanProduct(product);
      if (!clean) throw new Error('The product details are incomplete.');
      const catalog = await T.api.getCatalog();
      const changes = this.read(source);
      const isBase = catalog.baseProducts.some((p) => p.id === clean.id);
      if (isBase) changes.changed[clean.id] = clean;
      else {
        const at = changes.added.findIndex((p) => p.id === clean.id);
        if (at >= 0) changes.added[at] = clean;
        else changes.added.push(clean);
      }
      changes.removed = changes.removed.filter((id) => id !== clean.id);
      this.write(changes);
      return clean;
    },

    /** Deletes one product from this browser's catalogue. */
    async remove(id, source) {
      const catalog = await T.api.getCatalog();
      const changes = this.read(source);
      if (catalog.baseProducts.some((p) => p.id === id)) {
        delete changes.changed[id];
        if (!changes.removed.includes(id)) changes.removed.push(id);
      } else {
        changes.added = changes.added.filter((p) => p.id !== id);
      }
      this.write(changes);
    },

    /** Forgets every prototype change in this browser. */
    reset() {
      try {
        localStorage.removeItem(PROTOTYPE_KEY);
      } catch (error) {
        /* storage unavailable: nothing saved */
      }
      catalogPromise = null;
    },

    write(changes) {
      if (!T.storage.set(PROTOTYPE_KEY, changes)) {
        throw new Error('This browser could not save the change (storage may be full). Try a smaller image.');
      }
      catalogPromise = null; // the next read rebuilds the catalogue with the change
    },

    /** Lets a page reload its catalogue after another tab changed it. */
    refresh() {
      catalogPromise = null;
    },
  };

  T.api = {
    getSiteContent: () => (contentPromise ||= loadContent()),
    getCatalog: () => (catalogPromise ||= loadCatalog()),
    getCategories: async () => copy((await T.api.getCatalog()).categories),
    getProducts: async () => copy((await T.api.getCatalog()).products),
    getPaymentMethods: () => fallback('paymentMethods'),
    // Staff records: no server endpoints yet, so these lists start empty.
    getInventory: () => fallback('inventory'),
    getOrders: () => fallback('orders'),
    getTransactions: () => fallback('transactions'),
    getPayments: () => fallback('payments'),
    /*
     * Admin > Sales & Payments. Transactions and payments stay separate records
     * (separate tables and, later, separate endpoints); the page only shows them
     * together. connected: false = no sales/payment endpoints yet, so the page
     * shows "not connected" instead of zero totals. When the endpoints exist, load
     * both lists from them here and return connected: true.
     */
    getSalesRecords: async () => {
      const [transactions, payments] = await Promise.all([fallback('transactions'), fallback('payments')]);
      return { transactions, payments, connected: false };
    },
    getUsers: () => fallback('users'),
    getSalesSummary: () => fallback('salesSummary'),
    // Not connected yet: every write without an endpoint is refused honestly.
    notConnected: (action) => Promise.reject(new NotConnectedError(action)),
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
    },
    paymentMethod: { cash: 'Cash on pickup', gcash: 'GCash' },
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
   * Staff pages (admin/*, pos.html). When the server is running, a visitor without
   * the right role is sent to the sign-in page. This only improves the experience:
   * every protected action is also checked on the server.
   * Without a server (static preview) the pages keep working with local data only.
   */
  function initStaffSession() {
    const isAdminPage = Boolean(T.$('[data-admin-page]'));
    const isPosPage = document.body.classList.contains('pos-page');
    if (!isAdminPage && !isPosPage) return;

    T.auth
      .session()
      .then(({ user }) => {
        const allowed = user && (user.role === 'admin' || (isPosPage && user.role === 'cashier'));
        if (!allowed) {
          const here = location.href.slice(T.siteRoot.length).split(/[?#]/)[0];
          location.replace(T.assetUrl('login.html?next=' + encodeURIComponent(here)));
          return;
        }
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
      })
      .catch((error) => {
        if (!(error instanceof T.OfflineError)) console.warn('[Store] Session check failed.', error);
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

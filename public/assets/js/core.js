/*
 * Tindahan shared core — loaded on every page, after data.js and icons.js.
 *
 * Everything lives on one global object, window.Tindahan:
 *   1. DOM and text helpers   ($, $$, escapeHTML, money, formatDate)
 *   2. Safe browser storage   (storage.get / storage.set)
 *   3. Toast messages         (toast)
 *   4. Data access            (api)  <- the only layer that knows where data comes from
 *   5. Shared UI              (navigation menu, labels, form errors)
 */
(function () {
  'use strict';

  const T = (window.Tindahan = window.Tindahan || {});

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
        console.warn(`[Tindahan] Ignoring invalid saved data in "${key}".`);
      } catch (error) {
        console.warn(`[Tindahan] Could not read "${key}" from browser storage.`, error);
      }
      return fallback;
    },
    set(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
        return true;
      } catch (error) {
        console.warn(`[Tindahan] Could not save "${key}" to browser storage.`, error);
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

  /* ---------- 4. Data access ---------- */

  /*
   * Every page asks Tindahan.api for data and gets a Promise back.
   * Right now the answers come from the sample data in data.js (mode: 'sample').
   * When the PHP API exists, replace each method body with a fetch() call to the
   * matching endpoint (see the comments). The pages themselves should not change.
   *
   * Write actions (saving products, verifying payments, placing real orders) are
   * NOT simulated: they reject with NotConnectedError so the UI shows an honest message.
   */
  const SAMPLE = window.TINDAHAN_SAMPLE;

  class NotConnectedError extends Error {
    constructor(action) {
      super(`${action} is not available yet. The store's server is not connected, so nothing was saved.`);
      this.name = 'NotConnectedError';
    }
  }
  T.NotConnectedError = NotConnectedError;

  // Returns a copy, so pages can never change the shared sample data by accident.
  const read = (key) => {
    if (!SAMPLE || !(key in SAMPLE)) {
      return Promise.reject(new Error('Store data could not be loaded.'));
    }
    return Promise.resolve(JSON.parse(JSON.stringify(SAMPLE[key])));
  };

  T.api = {
    mode: 'sample',
    getStore: () => read('store'), //             GET backend/api/store
    getPaymentMethods: () => read('paymentMethods'),
    getCategories: () => read('categories'), //   GET backend/api/categories
    getProducts: () => read('products'), //       GET backend/api/products
    getInventory: () => read('inventory'), //     GET backend/api/inventory      (staff)
    getOrders: () => read('orders'), //           GET backend/api/orders         (staff)
    getTransactions: () => read('transactions'), // GET backend/api/transactions (staff)
    getPayments: () => read('payments'), //       GET backend/api/payments       (staff)
    getUsers: () => read('users'), //             GET backend/api/users          (admin)
    getSalesSummary: () => read('salesSummary'), // GET backend/api/reports      (admin)
    // Not connected yet: every write goes through here and is refused honestly.
    notConnected: (action) => Promise.reject(new NotConnectedError(action)),
  };

  /* ---------- 5. Shared UI ---------- */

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

  document.addEventListener('DOMContentLoaded', initNav);
})();

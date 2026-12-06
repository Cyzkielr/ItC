/*
 * Admin > Website Content editor (admin/content.html).
 * Needs core.js (StoreApp.request) and the PHP API.
 *
 * Workflow: each form saves one section into the DRAFT -> "Preview" opens the
 * public site showing the draft (admins only) -> "Publish" makes it live.
 * Categories are catalogue records, so their changes are saved live directly.
 * All checks shown here are repeated on the server; the server decides.
 */
(function () {
  'use strict';

  const T = window.StoreApp;
  const { $, $$ } = T;

  const LINK_LABELS = {
    'products.html': 'Products page',
    'visit.html': 'Visit Us page',
    'index.html#categories': 'Categories on the home page',
    'cart.html': 'Cart',
  };
  const ICON_LABELS = {
    clock: 'Clock', 'shopping-basket': 'Basket', house: 'House', store: 'Store', package: 'Package',
    banknote: 'Money', phone: 'Phone', 'map-pin': 'Map pin', wallet: 'Wallet', users: 'People',
    receipt: 'Receipt', 'circle-check': 'Check mark', landmark: 'Landmark', info: 'Info',
  };
  const DEFAULT_HERO_IMAGE = 'assets/images/hero-products.webp';
  const MAX_UPLOAD = 2 * 1024 * 1024;
  const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

  let state = null; // { draft, hasDraft, draftSavedAt, publishedAt }
  let icons = [];
  let links = [];
  const dirtyForms = new Set();

  /* ---------- Field definitions (paths are inside the form's section) ---------- */

  const text = (path, label, max, extra = {}) => ({ type: 'text', path, label, max, ...extra });
  const area = (path, label, max, extra = {}) => ({ type: 'textarea', path, label, max, ...extra });
  const check = (path, label, extra = {}) => ({ type: 'checkbox', path, label, ...extra });
  const image = (path, label, purpose, extra = {}) => ({ type: 'image', path, label, purpose, ...extra });
  const heading = (label) => ({ type: 'heading', label });

  const FORMS = {
    identity: [{
      section: 'identity',
      title: 'Store identity',
      intro: 'Shown in the header, footer, and browser tab on every page.',
      fields: [
        text('storeName', 'Store name', 60, { required: true }),
        text('tagline', 'Tagline (small text under the name)', 40),
        text('logoText', 'Logo letter', 2, { required: true, help: 'Shown in the logo square when there is no logo image.' }),
        image('logoImage', 'Logo image (optional)', 'logo', { help: 'A square image works best. JPG, PNG, or WebP up to 2 MB.' }),
        area('description', 'Store description', 300, { help: 'A short introduction to the store.' }),
      ],
    }],
    info: [{
      section: 'info',
      title: 'Store information',
      intro: 'Leave a field empty to hide it on the website.',
      fields: [
        area('address', 'Full address', 200),
        text('area', 'Short location (top bar and home page)', 80, { placeholder: 'Barangay and city' }),
        { type: 'tel', path: 'phone', label: 'Contact number', max: 20 },
        { type: 'email', path: 'email', label: 'Email address', max: 190 },
        text('openDays', 'Open days', 60, { placeholder: 'Monday – Saturday' }),
        { type: 'time', path: 'openingTime', label: 'Opening time' },
        { type: 'time', path: 'closingTime', label: 'Closing time' },
        text('closedDays', 'Closed days', 60, { placeholder: 'Sunday' }),
      ],
    }],
    homepage: [
      {
        section: 'hero',
        title: 'Hero section',
        intro: 'The large photo area at the top of the home page.',
        fields: [
          check('visible', 'Show the hero section'),
          text('badge', 'Badge', 40),
          text('heading', 'Heading', 90, { required: true }),
          text('highlight', 'Highlighted words', 40, { help: 'Must appear in the heading. Leave empty for no highlight.' }),
          area('description', 'Description', 260),
          image('image', 'Hero image', 'hero', { resetTo: DEFAULT_HERO_IMAGE, removeLabel: 'Use original photo' }),
          text('imageAlt', 'Image description (for screen readers)', 160),
          text('searchPlaceholder', 'Search box hint', 60),
          text('buttonLabel', 'Button label', 30, { required: true }),
          { type: 'select', path: 'buttonLink', label: 'Button opens', options: () => links.map((l) => [l, LINK_LABELS[l] || l]) },
        ],
      },
      {
        section: 'sections',
        title: 'Home page sections',
        intro: 'Headings for the sections below the hero.',
        fields: [
          heading('Highlights'),
          check('highlights.visible', 'Show the highlights section'),
          text('highlights.eyebrow', 'Small label', 40),
          text('highlights.heading', 'Heading', 80, { required: true }),
          heading('Categories'),
          check('categories.visible', 'Show the categories section'),
          text('categories.eyebrow', 'Small label', 40),
          text('categories.heading', 'Heading', 80, { required: true }),
          area('categories.description', 'Description', 200),
          heading('Featured products'),
          check('featured.visible', 'Show the featured products section'),
          text('featured.eyebrow', 'Small label', 40),
          text('featured.heading', 'Heading', 80, { required: true }),
          area('featured.description', 'Description', 200),
        ],
      },
    ],
    highlights: [{
      section: 'highlights',
      title: 'Highlights',
      intro: 'The cards under the hero. Use the arrows to change their order.',
      items: { idKey: 'id', fields: [
        text('title', 'Title', 50, { required: true }),
        area('description', 'Description', 160),
        { type: 'select', path: 'icon', label: 'Icon', options: () => icons.map((i) => [i, ICON_LABELS[i] || i]) },
        check('visible', 'Show this card'),
      ] },
    }],
    store: [
      {
        section: 'storeSection',
        title: 'Store section (home page)',
        intro: 'The dark teal section near the bottom of the home page.',
        fields: [
          check('visible', 'Show this section'),
          text('eyebrow', 'Small label', 40),
          text('heading', 'Heading', 80, { required: true }),
          area('description', 'Description', 300),
          text('buttonLabel', 'Button label', 30, { required: true }),
          image('image', 'Supporting image (optional)', 'store'),
          text('imageAlt', 'Image description', 160),
        ],
      },
      {
        section: 'visitPage',
        title: 'Visit Us page',
        fields: [
          text('eyebrow', 'Small label', 40),
          text('heading', 'Heading', 80, { required: true }),
          area('description', 'Description', 300),
          heading('Storefront photos (shown only when at least one photo is added)'),
          text('photosHeading', 'Photos heading', 60, { required: true }),
          text('photosDescription', 'Photos description', 160),
          image('photos.0.image', 'Photo 1', 'visit'),
          text('photos.0.alt', 'Photo 1 description', 160),
          image('photos.1.image', 'Photo 2', 'visit'),
          text('photos.1.alt', 'Photo 2 description', 160),
          image('photos.2.image', 'Photo 3', 'visit'),
          text('photos.2.alt', 'Photo 3 description', 160),
          heading('Nearby landmarks (shown only when at least one is added)'),
          text('landmarksHeading', 'Landmarks heading', 60, { required: true }),
          text('landmarksDescription', 'Landmarks description', 160),
          ...[0, 1, 2, 3, 4].map((i) => text(`landmarks.${i}`, `Landmark ${i + 1}`, 80, { list: 'landmarks' })),
        ],
      },
    ],
    footer: [{
      section: 'footer',
      title: 'Footer',
      fields: [
        check('visible', 'Show the footer'),
        area('description', 'Footer description', 200),
        text('copyright', 'Copyright text', 80),
        check('showContact', 'Show address and contact details (from Store Information)'),
        heading('Footer links'),
        check('links.visit', 'Visit Us'),
        check('links.products', 'Products'),
        check('links.login', 'Staff Login'),
      ],
    }],
    navigation: [{
      section: 'navigation',
      title: 'Navigation',
      intro: 'Menu labels and order. Home and Products always stay visible so visitors can always reach them.',
      items: { idKey: 'id', fields: [
        text('label', 'Label', 20, { required: true }),
        check('visible', 'Show in the menu', { lockedFor: ['home', 'products'] }),
      ] },
    }],
    appearance: [{
      section: 'appearance',
      title: 'Appearance',
      intro: 'Only approved colors from the store design can be chosen.',
      fields: [
        { type: 'radio', path: 'highlightColor', label: 'Highlighted heading color', options: [
          ['deep', 'Deep teal (default)'], ['orange', 'Orange'],
        ] },
        check('banigStripe', 'Show the woven banig stripe above the footer'),
      ],
    }],
  };

  /* ---------- Small helpers ---------- */

  const getPath = (obj, path) => path.split('.').reduce((v, k) => (v == null ? undefined : v[k]), obj);
  const setPath = (obj, path, value) => {
    const keys = path.split('.');
    const last = keys.pop();
    const target = keys.reduce((v, k) => v[k], obj);
    target[last] = value;
  };
  const clone = (value) => JSON.parse(JSON.stringify(value));
  let uid = 0;
  const nextId = () => `cf-${++uid}`;

  function formatWhen(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? '' : T.formatDate(iso, true);
  }

  function showFormStatus(form, message, tone) {
    const status = $('.form-status', form);
    status.className = `form-status${tone === 'ok' ? ' info' : ''}`;
    status.innerHTML = `${icon(tone === 'ok' ? 'circle-check' : 'triangle-alert')}<span></span>`;
    status.querySelector('span').textContent = message;
    status.hidden = false;
  }

  function errorMessage(error) {
    if (error instanceof T.OfflineError) return 'The store server cannot be reached. Nothing was saved.';
    return error.message || 'Something went wrong. Nothing was saved.';
  }

  function showFieldErrors(form, fields, prefix) {
    let first = null;
    Object.entries(fields || {}).forEach(([key, message]) => {
      const relative = prefix && key.startsWith(prefix + '.') ? key.slice(prefix.length + 1) : key;
      const input = form.querySelector(`[data-path="${CSS.escape(relative)}"]`);
      if (input) {
        T.setFieldError(input, message);
        first ||= input;
      }
    });
    first?.focus();
  }

  function clearFieldErrors(form) {
    $$('[aria-invalid="true"]', form).forEach((input) => T.setFieldError(input, ''));
  }

  function markDirty(form, dirty = true) {
    if (dirty) dirtyForms.add(form);
    else dirtyForms.delete(form);
    updateStatus();
  }

  /* ---------- Field rendering ---------- */

  function fieldHTML(field, id) {
    const help = field.help ? `<p class="help">${T.escapeHTML(field.help)}</p>` : '';
    const label = T.escapeHTML(field.label);
    const common = `id="${id}" data-path="${T.escapeHTML(field.path || '')}"`;
    switch (field.type) {
      case 'heading':
        return `<h3 class="form-subheading">${label}</h3>`;
      case 'checkbox':
        return `<label class="check"><input type="checkbox" ${common}> ${label}</label>`;
      case 'textarea':
        return `<div class="field-wrap"><label for="${id}">${label}</label>
          <textarea class="field" ${common} maxlength="${field.max}" rows="3"${field.required ? ' required' : ''}></textarea>${help}</div>`;
      case 'select': {
        const options = field.options().map(([v, l]) => `<option value="${T.escapeHTML(v)}">${T.escapeHTML(l)}</option>`).join('');
        return `<div class="field-wrap"><label for="${id}">${label}</label><select class="field" ${common}>${options}</select>${help}</div>`;
      }
      case 'radio':
        return `<fieldset class="choice-group" ${common.replace(`id="${id}"`, '')}><legend>${label}</legend>${field.options
          .map(([v, l]) => `<label class="choice"><input type="radio" name="${id}" value="${T.escapeHTML(v)}">
            <span class="swatch swatch-${T.escapeHTML(v)}" aria-hidden="true"></span><span>${T.escapeHTML(l)}</span></label>`)
          .join('')}</fieldset>`;
      case 'image':
        return `<div class="field-wrap image-field" ${common.replace(`id="${id}"`, '')} data-purpose="${field.purpose}">
          <span class="field-label" id="${id}-label">${label}</span>
          <div class="image-preview" aria-live="polite"></div>
          <input type="hidden" id="${id}" data-image-value>
          <div class="image-actions">
            <label class="btn-light file-button"><i data-icon="image"></i> <span>Upload image</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" aria-labelledby="${id}-label"></label>
            <button class="btn-light" type="button" data-image-remove>${T.escapeHTML(field.removeLabel || 'Remove image')}</button>
          </div>
          <p class="help">${T.escapeHTML(field.help || 'JPG, PNG, or WebP up to 2 MB.')}</p></div>`;
      default: {
        const type = field.type === 'text' ? 'text' : field.type;
        const max = field.max ? ` maxlength="${field.max}"` : '';
        const placeholder = field.placeholder ? ` placeholder="${T.escapeHTML(field.placeholder)}"` : '';
        return `<div class="field-wrap"><label for="${id}">${label}</label>
          <input class="field" type="${type}" ${common}${max}${placeholder}${field.required ? ' required' : ''}>${help}</div>`;
      }
    }
  }

  function setImagePreview(wrap, path) {
    const preview = $('.image-preview', wrap);
    preview.textContent = '';
    if (path) {
      const img = document.createElement('img');
      img.src = T.assetUrl(path);
      img.alt = 'Current image';
      preview.append(img);
    } else {
      const empty = document.createElement('span');
      empty.className = 'image-empty';
      empty.textContent = 'No image';
      preview.append(empty);
    }
    $('[data-image-value]', wrap).value = path || '';
    $('[data-image-remove]', wrap).hidden = !path || path === wrap.dataset.resetTo;
  }

  function writeValue(container, field, value) {
    if (field.type === 'heading') return;
    const el = container.querySelector(`[data-path="${CSS.escape(field.path)}"]`);
    if (!el) return;
    if (field.type === 'checkbox') el.checked = Boolean(value);
    else if (field.type === 'radio') $$('input', el).forEach((r) => (r.checked = r.value === value));
    else if (field.type === 'image') setImagePreview(el, value);
    else el.value = value ?? '';
  }

  function readValue(container, field) {
    const el = container.querySelector(`[data-path="${CSS.escape(field.path)}"]`);
    if (field.type === 'checkbox') return el.checked;
    if (field.type === 'radio') return $('input:checked', el)?.value ?? '';
    if (field.type === 'image') return $('[data-image-value]', el).value;
    return el.value.trim();
  }

  /* ---------- Image upload ---------- */

  async function uploadImage(wrap, file, form) {
    const status = $('.help', wrap);
    if (!UPLOAD_TYPES.includes(file.type)) {
      T.setFieldError($('[data-image-value]', wrap), 'Choose a JPG, PNG, or WebP image.');
      return;
    }
    if (file.size > MAX_UPLOAD) {
      T.setFieldError($('[data-image-value]', wrap), 'The image is larger than 2 MB.');
      return;
    }
    T.setFieldError($('[data-image-value]', wrap), '');
    const data = new FormData();
    data.append('purpose', wrap.dataset.purpose);
    data.append('image', file);
    const original = status.textContent;
    status.textContent = 'Uploading…';
    try {
      const result = await T.request('admin/upload.php', { method: 'POST', form: data });
      setImagePreview(wrap, result.path);
      markDirty(form);
      status.textContent = 'Uploaded. Save to keep this image.';
    } catch (error) {
      status.textContent = original;
      T.setFieldError($('[data-image-value]', wrap), errorMessage(error));
    }
  }

  function connectImageField(wrap, field, form) {
    if (field.resetTo) wrap.dataset.resetTo = field.resetTo;
    $('input[type="file"]', wrap).addEventListener('change', (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (file) uploadImage(wrap, file, form);
    });
    $('[data-image-remove]', wrap).addEventListener('click', () => {
      setImagePreview(wrap, field.resetTo || '');
      markDirty(form);
    });
  }

  /* ---------- Section forms ---------- */

  function buildSectionForm(config) {
    const form = document.createElement('form');
    form.className = 'content-form';
    form.noValidate = true;
    form.dataset.section = config.section;
    const intro = config.intro ? `<p class="muted">${T.escapeHTML(config.intro)}</p>` : '';
    form.innerHTML = `<h2>${T.escapeHTML(config.title)}</h2>${intro}<div class="content-fields"></div>
      <p class="form-status" role="status" hidden></p>
      <div class="form-actions"><button class="btn" type="submit">Save draft</button></div>`;
    const box = $('.content-fields', form);

    if (config.items) {
      renderItems(box, config, form);
    } else {
      box.innerHTML = config.fields.map((f) => fieldHTML(f, nextId())).join('');
      config.fields.forEach((f) => {
        if (f.type === 'image') connectImageField(box.querySelector(`[data-path="${CSS.escape(f.path)}"]`), f, form);
      });
    }
    hydrateIcons(form);
    fillSectionForm(form, config);

    form.addEventListener('input', () => markDirty(form));
    form.addEventListener('change', () => markDirty(form));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      saveSection(form, config);
    });
    return form;
  }

  function fillSectionForm(form, config) {
    const data = state.draft[config.section];
    if (config.items) {
      renderItems($('.content-fields', form), config, form);
      return;
    }
    config.fields.forEach((field) => {
      if (field.type === 'heading') return;
      const value = field.list ? data[field.list][Number(field.path.split('.')[1])] ?? '' : getPath(data, field.path);
      writeValue(form, field, value);
    });
  }

  // Highlights / navigation: one card per item, reorderable with arrow buttons.
  function renderItems(box, config, form) {
    const items = state.draft[config.section];
    box.innerHTML = '';
    items.forEach((item, index) => {
      const card = document.createElement('div');
      card.className = 'item-card';
      card.dataset.itemId = item[config.items.idKey];
      card.innerHTML = `<div class="item-card-head"><strong></strong><span class="item-moves">
          <button class="icon-btn" type="button" data-move="-1" aria-label="Move up">${icon('chevron-up')}</button>
          <button class="icon-btn" type="button" data-move="1" aria-label="Move down">${icon('chevron-down')}</button>
        </span></div>` + config.items.fields.map((f) => fieldHTML(f, nextId())).join('');
      card.querySelector('strong').textContent = `${index + 1}. ${item.title || item.label}`;
      config.items.fields.forEach((field) => {
        writeValue(card, field, item[field.path]);
        if (field.lockedFor?.includes(item.id)) {
          const input = card.querySelector(`[data-path="${field.path}"]`);
          input.checked = true;
          input.disabled = true;
          input.closest('label').title = 'Always visible';
        }
      });
      box.append(card);
    });
    box.querySelectorAll('[data-move]').forEach((button) => {
      button.addEventListener('click', () => {
        const card = button.closest('.item-card');
        const sibling = button.dataset.move === '-1' ? card.previousElementSibling : card.nextElementSibling;
        if (!sibling) return;
        if (button.dataset.move === '-1') box.insertBefore(card, sibling);
        else box.insertBefore(sibling, card);
        $$('.item-card', box).forEach((c, i) => {
          const title = c.querySelector('strong');
          title.textContent = title.textContent.replace(/^\d+\./, `${i + 1}.`);
        });
        markDirty(form);
        button.focus();
      });
    });
    hydrateIcons(box);
  }

  function collectSection(form, config) {
    if (config.items) {
      return $$('.item-card', form).map((card) => {
        const item = { [config.items.idKey]: card.dataset.itemId };
        config.items.fields.forEach((field) => (item[field.path] = readValue(card, field)));
        return item;
      });
    }
    const data = clone(state.draft[config.section]); // keeps fields this form does not show
    const lists = {};
    config.fields.forEach((field) => {
      if (field.type === 'heading') return;
      const value = readValue(form, field);
      if (field.list) {
        (lists[field.list] ||= []).push(value);
        return;
      }
      setPath(data, field.path, value);
    });
    Object.entries(lists).forEach(([key, values]) => (data[key] = values.filter((v) => v !== '')));
    return data;
  }

  function validateLocally(form) {
    let first = null;
    $$('[required]', form).forEach((input) => {
      const message = input.value.trim() === '' ? 'This field is required.' : '';
      T.setFieldError(input, message);
      if (message) first ||= input;
    });
    first?.focus();
    return !first;
  }

  async function saveSection(form, config) {
    clearFieldErrors(form);
    $('.form-status', form).hidden = true;
    if (!validateLocally(form)) {
      showFormStatus(form, 'Some fields need attention.', 'error');
      return;
    }
    const button = $('button[type="submit"]', form);
    button.disabled = true;
    button.textContent = 'Saving…';
    try {
      const result = await T.request('admin/content.php', {
        method: 'POST',
        body: { action: 'save', section: config.section, data: collectSection(form, config) },
      });
      applyState(result);
      fillSectionForm(form, config);
      markDirty(form, false);
      showFormStatus(form, 'Draft saved. Preview it, then publish when ready.', 'ok');
    } catch (error) {
      if (error.status === 401) return showGate('signin');
      showFieldErrors(form, error.fields, config.section);
      showFormStatus(form, errorMessage(error), 'error');
    } finally {
      button.disabled = false;
      button.textContent = 'Save draft';
    }
  }

  /* ---------- Categories (saved live) ---------- */

  async function renderCategories(panel) {
    panel.innerHTML = `<h2>Categories</h2>
      <p class="muted">Category changes are saved to the catalogue and appear on the website right away.
      Hidden categories and their products are not shown to visitors.</p><div class="category-cards"><p class="muted">Loading…</p></div>`;
    const list = $('.category-cards', panel);
    let categories;
    try {
      categories = (await T.request('admin/categories.php')).categories;
    } catch (error) {
      list.innerHTML = '<p class="form-status"></p>';
      list.firstChild.textContent = errorMessage(error);
      return;
    }
    list.innerHTML = '';
    categories.forEach((category) => list.append(categoryForm(category, panel)));
    hydrateIcons(list);
  }

  function categoryForm(category, panel) {
    const form = document.createElement('form');
    form.className = 'item-card category-form';
    form.noValidate = true;
    const fields = [
      text('name', 'Name', 100, { required: true }),
      area('description', 'Description (optional)', 300),
      image('image', 'Category image (optional)', 'category', { help: 'Replaces the icon on the home page. JPG, PNG, or WebP up to 2 MB.' }),
      { type: 'number', path: 'sortOrder', label: 'Display order (lower first)' },
      check('visible', 'Show on the website'),
    ];
    form.innerHTML = `<div class="item-card-head"><strong></strong><span class="muted"></span></div>
      ${fields.map((f) => fieldHTML(f, nextId())).join('')}
      <p class="form-status" role="status" hidden></p>
      <div class="form-actions"><button class="btn" type="submit">Save category</button></div>`;
    form.querySelector('strong').textContent = category.name;
    form.querySelector('.item-card-head .muted').textContent =
      `${category.productCount} ${category.productCount === 1 ? 'product' : 'products'}`;
    const sort = form.querySelector('[data-path="sortOrder"]');
    sort.min = 0;
    sort.max = 9999;
    sort.step = 1;
    sort.inputMode = 'numeric';
    fields.forEach((f) => writeValue(form, f, category[f.path]));
    connectImageField(form.querySelector('[data-path="image"]'), fields[2], form);
    form.addEventListener('input', () => markDirty(form));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearFieldErrors(form);
      if (!validateLocally(form)) return;
      const order = Number(sort.value);
      if (!Number.isInteger(order) || order < 0 || order > 9999) {
        T.setFieldError(sort, 'Use a whole number from 0 to 9999.');
        sort.focus();
        return;
      }
      const button = $('button[type="submit"]', form);
      button.disabled = true;
      try {
        const body = { action: 'update', id: category.dbId, sortOrder: order };
        ['name', 'description', 'image', 'visible'].forEach((key) => (body[key] = readValue(form, fields.find((f) => f.path === key))));
        const result = await T.request('admin/categories.php', { method: 'POST', body });
        markDirty(form, false);
        T.toast(result.message || 'Category saved.');
        await renderCategories(panel);
      } catch (error) {
        if (error.status === 401) return showGate('signin');
        showFieldErrors(form, error.fields);
        showFormStatus(form, errorMessage(error), 'error');
      } finally {
        button.disabled = false;
      }
    });
    return form;
  }

  /* ---------- Status bar, publish, discard ---------- */

  function applyState(result) {
    state = { draft: result.draft, hasDraft: result.hasDraft, draftSavedAt: result.draftSavedAt, publishedAt: result.publishedAt };
    updateStatus();
  }

  function updateStatus() {
    if (!state) return;
    const status = $('#content-status');
    const parts = [];
    if (state.hasDraft) {
      parts.push(`Draft saved ${formatWhen(state.draftSavedAt)}. Not published yet.`);
    } else {
      parts.push(state.publishedAt ? `Everything is published (last published ${formatWhen(state.publishedAt)}).` : 'The website shows the original content.');
    }
    if (dirtyForms.size) parts.push('You have unsaved edits.');
    status.textContent = parts.join(' ');
    $('#content-publish').disabled = !state.hasDraft;
    $('#content-discard').disabled = !state.hasDraft;
  }

  function confirmAction(title, message, confirmLabel) {
    return new Promise((resolve) => {
      const dialog = document.createElement('dialog');
      dialog.className = 'sheet';
      dialog.innerHTML = `<div class="dialog-head"><h2></h2></div><div class="dialog-body"><p></p>
        <div class="dialog-actions"><button class="btn-light" type="button" value="no">Cancel</button
        ><button class="btn" type="button" value="yes"></button></div></div>`;
      dialog.querySelector('h2').textContent = title;
      dialog.querySelector('p').textContent = message;
      dialog.querySelector('[value="yes"]').textContent = confirmLabel;
      document.body.append(dialog);
      const finish = (answer) => {
        T.closeDialog(dialog);
        dialog.remove();
        resolve(answer);
      };
      dialog.addEventListener('click', (e) => {
        if (e.target.value) finish(e.target.value === 'yes');
      });
      dialog.addEventListener('cancel', (e) => {
        e.preventDefault();
        finish(false);
      });
      T.openDialog(dialog);
      dialog.querySelector('[value="no"]').focus();
    });
  }

  async function runAction(action, button, busyLabel) {
    const label = button.textContent;
    button.disabled = true;
    button.textContent = busyLabel;
    try {
      const result = await T.request('admin/content.php', { method: 'POST', body: { action } });
      applyState(result);
      $$('.content-form').forEach((form) => {
        const config = Object.values(FORMS).flat().find((c) => c.section === form.dataset.section);
        if (config) {
          fillSectionForm(form, config);
          markDirty(form, false);
        }
      });
      T.toast(result.message);
    } catch (error) {
      if (error.status === 401) return showGate('signin');
      T.toast(errorMessage(error), 'error');
    } finally {
      button.textContent = label;
      updateStatus();
    }
  }

  /* ---------- Tabs and start-up ---------- */

  function showTab(key) {
    $$('.tab').forEach((tab) => {
      const active = tab.dataset.tab === key;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    });
    $$('.content-panel').forEach((panel) => (panel.hidden = panel.id !== `panel-${key}`));
    const panel = $(`#panel-${key}`);
    if (!panel.dataset.built) {
      panel.dataset.built = '1';
      if (key === 'categories') renderCategories(panel);
      else FORMS[key].forEach((config) => panel.append(buildSectionForm(config)));
    }
    history.replaceState(null, '', '#' + key);
  }

  function showGate(kind) {
    $('#content-editor').hidden = true;
    $('#content-bar').hidden = true;
    const gate = $('#content-gate');
    const link = $('#content-gate-link');
    gate.hidden = false;
    if (kind === 'offline') {
      $('#content-gate-title').textContent = 'The store server is not running';
      $('#content-gate-text').textContent =
        'Website Content saves to the database, so it needs the PHP server and the database. Start them and reload this page.';
      link.hidden = true;
    } else if (kind === 'forbidden') {
      $('#content-gate-title').textContent = 'Administrator access required';
      $('#content-gate-text').textContent = 'Your account cannot edit website content. Sign in with an administrator account.';
      link.hidden = false;
    } else if (kind === 'error') {
      $('#content-gate-title').textContent = 'Website content could not be loaded';
      $('#content-gate-text').textContent = 'The server reported a problem. Please try again in a moment.';
      link.hidden = true;
    } else {
      link.hidden = false;
    }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    if (!$('#content-editor')) return;
    let result;
    try {
      result = await T.request('admin/content.php');
    } catch (error) {
      if (error instanceof T.OfflineError) return showGate('offline');
      if (error.status === 401) return showGate('signin');
      if (error.status === 403) return showGate('forbidden');
      return showGate('error');
    }
    icons = result.icons;
    links = result.links;
    applyState(result);
    $('#content-bar').hidden = false;
    $('#content-editor').hidden = false;

    $$('.tab').forEach((tab) => tab.addEventListener('click', () => showTab(tab.dataset.tab)));
    $('.tabs').addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const tabs = $$('.tab');
      const index = tabs.indexOf(document.activeElement);
      const next = tabs[(index + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      next.focus();
      showTab(next.dataset.tab);
    });
    const start = location.hash.slice(1);
    showTab($(`#panel-${CSS.escape(start)}`) ? start : 'identity');

    $('#content-preview').addEventListener('click', () => {
      if ([...dirtyForms].some((form) => form.classList.contains('content-form'))) T.toast('Unsaved edits are not in the preview. Save the draft first.', 'error');
    });
    // Draft forms only: category edits are saved live and never block publishing.
    const unsavedDraftEdits = () => [...dirtyForms].some((form) => form.classList.contains('content-form'));
    $('#content-publish').addEventListener('click', async (e) => {
      if (unsavedDraftEdits()) {
        T.toast('Save or undo your unsaved edits before publishing.', 'error');
        return;
      }
      const ok = await confirmAction('Publish changes?', 'Visitors will see the saved draft on the public website right away.', 'Publish');
      if (ok) runAction('publish', e.target, 'Publishing…');
    });
    $('#content-discard').addEventListener('click', async (e) => {
      const ok = await confirmAction('Discard the draft?', 'All saved but unpublished changes will be removed. The public website is not affected.', 'Discard draft');
      if (ok) runAction('discard', e.target, 'Discarding…');
    });
    addEventListener('beforeunload', (e) => {
      if (dirtyForms.size) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  });
})();

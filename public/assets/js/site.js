/*
 * Website Content renderer — fills every page from the shared content source
 * (StoreApp.api.getSiteContent(): the database when the PHP API runs, otherwise
 * assets/data/site-content.json). Loaded after core.js on every page.
 *
 * Hooks in the HTML:
 *   data-site-text="path"        text content (plain text only, never HTML)
 *   data-hide-empty              hide the element when its value is empty
 *   data-site-show="path"        hide the element when the value is false
 *   data-site-img / -alt         image src (resolved from the site root) and alt text
 *   data-site-placeholder="path" input placeholder
 *   data-site-href="path"        link target (only approved internal pages)
 *   data-site-logo, data-site-heading, data-nav, data-fact, data-store-card,
 *   data-site-topline, data-site-footer-contact, data-footer-link, #highlights-grid,
 *   [data-visit-photos], [data-visit-landmarks]   built below
 * Empty store details are hidden; nothing is ever invented.
 */
(function () {
  'use strict';

  const T = window.StoreApp;
  const { $, $$ } = T;
  const ALLOWED_LINKS = ['products.html', 'visit.html', 'index.html#categories', 'cart.html'];
  const DEFAULT_NAME = 'Janet Store';

  const get = (content, path) => path.split('.').reduce((value, key) => (value == null ? undefined : value[key]), content);
  const setHidden = (el, hidden) => {
    if (el) el.hidden = Boolean(hidden);
  };

  // "07:00" -> "7:00 AM"
  function formatTime(value) {
    const match = /^(\d{2}):(\d{2})$/.exec(value || '');
    if (!match) return '';
    const hours = Number(match[1]);
    return `${hours % 12 || 12}:${match[2]} ${hours < 12 ? 'AM' : 'PM'}`;
  }

  T.formatHours = (info) => {
    const open = formatTime(info.openingTime);
    const close = formatTime(info.closingTime);
    const times = open && close ? `${open} – ${close}` : '';
    if (info.openDays && times) return `${info.openDays}: ${times}`;
    return times || info.openDays || '';
  };

  /*
   * Temporary testing address. "124 Conch Street, Bikini Bottom" is a fictional
   * place used for presentations; wherever it is shown, the site adds a note so
   * it is not mistaken for the store's real location. The note disappears by
   * itself once an admin enters the real address in Website Content.
   */
  const TEST_ADDRESSES = ['124 conch street, bikini bottom'];
  const isTestAddress = (value) => TEST_ADDRESSES.includes(String(value || '').trim().toLowerCase());
  const TEST_NOTE = 'Temporary test address, not the real store location';

  /** Builds an icon + label + value row (used in the dark store cards). */
  function infoRow(iconName, label, value, note = '') {
    const row = document.createElement('div');
    row.className = 'visit-row';
    row.innerHTML = `<span class="visit-icon">${icon(iconName)}</span><div><small></small><strong></strong></div>`;
    row.querySelector('small').textContent = label;
    row.querySelector('strong').textContent = value;
    if (note) {
      const em = document.createElement('em');
      em.className = 'test-note';
      em.textContent = note;
      row.querySelector('div').append(em);
    }
    return row;
  }

  function renderBrand(content) {
    const identity = content.identity;
    $$('[data-site-logo]').forEach((mark) => {
      mark.textContent = '';
      if (identity.logoImage) {
        const img = document.createElement('img');
        img.src = T.assetUrl(identity.logoImage);
        img.alt = '';
        img.width = 39;
        img.height = 39;
        mark.classList.add('has-image');
        mark.append(img);
      } else {
        mark.classList.remove('has-image');
        mark.textContent = identity.logoText || identity.storeName.charAt(0);
      }
    });
    if (identity.storeName && identity.storeName !== DEFAULT_NAME) {
      document.title = document.title.split(DEFAULT_NAME).join(identity.storeName);
    }
  }

  function renderBindings(content) {
    $$('[data-site-text]').forEach((el) => {
      const value = get(content, el.dataset.siteText);
      if (typeof value === 'string') el.textContent = value;
      if (el.hasAttribute('data-hide-empty')) setHidden(el, !value);
    });
    $$('[data-site-show]').forEach((el) => setHidden(el, get(content, el.dataset.siteShow) === false));
    $$('[data-site-placeholder]').forEach((el) => {
      const value = get(content, el.dataset.sitePlaceholder);
      if (value) el.placeholder = value;
    });
    $$('[data-site-href]').forEach((el) => {
      const value = get(content, el.dataset.siteHref);
      if (ALLOWED_LINKS.includes(value)) el.setAttribute('href', value);
    });
    $$('img[data-site-img]').forEach((img) => {
      const path = get(content, img.dataset.siteImg);
      const alt = img.dataset.siteAlt ? get(content, img.dataset.siteAlt) : null;
      if (typeof alt === 'string') img.alt = alt;
      if (path) {
        const url = T.assetUrl(path);
        if (img.src !== url) img.src = url;
      }
    });
  }

  // Hero heading with the highlighted words wrapped in <span>, built from text nodes.
  function renderHeading(content) {
    const h1 = $('[data-site-heading]');
    if (!h1) return;
    const { heading, highlight } = content.hero;
    h1.textContent = '';
    const at = highlight ? heading.toLowerCase().indexOf(highlight.toLowerCase()) : -1;
    if (at < 0) {
      h1.textContent = heading;
      return;
    }
    const span = document.createElement('span');
    span.textContent = heading.slice(at, at + highlight.length);
    h1.append(heading.slice(0, at), span, heading.slice(at + highlight.length));
  }

  function renderInfo(content) {
    const info = content.info;
    const hours = T.formatHours(info);
    const location = info.area || info.address;

    // Top line above the header
    const topline = $('[data-site-topline]');
    if (topline) {
      setHidden($('[data-site-phone-line]', topline), !info.phone);
      setHidden(topline, !info.area && !info.phone);
    }

    // Home: quick facts under the hero
    const facts = { location, hours };
    $$('[data-fact]').forEach((fact) => {
      const value = facts[fact.dataset.fact];
      $('[data-fact-value]', fact).textContent = value || '';
      $('.test-note', fact)?.remove();
      if (fact.dataset.fact === 'location' && isTestAddress(value)) {
        $('[data-fact-value]', fact).insertAdjacentHTML('afterend', `<em class="test-note">${TEST_NOTE}</em>`);
      }
      setHidden(fact, !value);
    });

    // Dark store cards (home and Visit Us)
    $$('[data-store-card]').forEach((card) => {
      const isVisit = card.dataset.storeCard === 'visit';
      card.textContent = '';
      const section = content.storeSection;
      if (!isVisit && section.image) {
        const img = document.createElement('img');
        img.className = 'visit-card-photo';
        img.src = T.assetUrl(section.image);
        img.alt = section.imageAlt || '';
        img.loading = 'lazy';
        card.append(img);
      }
      const rows = [
        ['map-pin', isVisit ? 'Store address' : 'Find us', info.address || info.area],
        ['clock', isVisit ? 'Operating hours' : 'Store hours', hours],
        ['clock', 'Closed', info.closedDays],
        ['phone', isVisit ? 'Phone' : 'Contact', info.phone],
        ['mail', 'Email', isVisit ? info.email : ''],
      ].filter(([, , value]) => value);
      rows.forEach(([name, label, value]) =>
        card.append(infoRow(name, label, value, name === 'map-pin' && isTestAddress(value) ? TEST_NOTE : ''))
      );
      setHidden(card, card.childElementCount === 0);
      // Visit Us with no store details yet: a short, honest note instead of an empty column.
      if (isVisit) setHidden($('[data-visit-empty]'), card.childElementCount > 0);
    });

    // Footer contact line
    const footerContact = $('[data-site-footer-contact]');
    if (footerContact) {
      const place = info.address || info.area;
      const parts = [place && isTestAddress(place) ? `${place} (temporary test address)` : place, info.phone, info.email].filter(Boolean);
      footerContact.textContent = parts.join('  ·  ');
      setHidden(footerContact, !content.footer.showContact || parts.length === 0);
    }
    $$('[data-footer-link]').forEach((link) => setHidden(link, content.footer.links[link.dataset.footerLink] === false));
  }

  function renderHighlights(content) {
    const grid = $('#highlights-grid');
    if (!grid) return;
    const items = content.highlights.filter((item) => item.visible);
    grid.textContent = '';
    items.forEach((item) => {
      const card = document.createElement('article');
      card.className = 'highlight';
      card.innerHTML = `<span class="fact-icon">${icon(item.icon)}</span><h3></h3><p></p>`;
      card.querySelector('h3').textContent = item.title;
      card.querySelector('p').textContent = item.description;
      setHidden(card.querySelector('p'), !item.description);
      grid.append(card);
    });
    const section = grid.closest('section');
    if (items.length === 0) setHidden(section, true);
  }

  function renderVisitPage(content) {
    const visit = content.visitPage;
    const photosSection = $('[data-visit-photos]');
    if (photosSection) {
      const grid = $('#photo-grid', photosSection);
      grid.textContent = '';
      visit.photos.filter((photo) => photo.image).forEach((photo) => {
        const figure = document.createElement('figure');
        figure.className = 'photo';
        const img = document.createElement('img');
        img.src = T.assetUrl(photo.image);
        img.alt = photo.alt || '';
        img.loading = 'lazy';
        figure.append(img);
        grid.append(figure);
      });
      setHidden(photosSection, grid.childElementCount === 0);
    }
    const landmarksSection = $('[data-visit-landmarks]');
    if (landmarksSection) {
      const list = $('#landmark-list', landmarksSection);
      list.textContent = '';
      visit.landmarks.forEach((text) => {
        const li = document.createElement('li');
        li.innerHTML = `<span class="fact-icon">${icon('landmark')}</span>`;
        li.append(text);
        list.append(li);
      });
      setHidden(landmarksSection, visit.landmarks.length === 0);
    }
  }

  function renderNavigation(content) {
    const nav = $('#site-nav');
    content.navigation.forEach((item) => {
      $$(`[data-nav="${item.id}"]`).forEach((link) => {
        const essential = item.id === 'home' || item.id === 'products';
        setHidden(link, !essential && !item.visible);
        if (link.closest('#site-nav')) link.textContent = item.label;
      });
    });
    if (nav) {
      content.navigation.forEach((item) => {
        const link = $(`[data-nav="${item.id}"]`, nav);
        if (link) nav.append(link); // re-append in the saved order
      });
      // Links that are not part of Website Content (My account) always come last.
      $$('[data-nav-fixed]', nav).forEach((link) => nav.append(link));
    }
  }

  function renderAppearance(content) {
    const root = document.documentElement;
    root.dataset.highlight = content.appearance.highlightColor === 'orange' ? 'orange' : 'deep';
    root.dataset.banig = content.appearance.banigStripe ? 'on' : 'off';
  }

  function showPreviewBanner(version) {
    if (version !== 'draft') return;
    const banner = document.createElement('div');
    banner.className = 'preview-banner';
    banner.setAttribute('role', 'status');
    banner.innerHTML =
      '<span>Preview of unpublished changes. Visitors still see the published website.</span>';
    const back = document.createElement('a');
    back.href = T.assetUrl('admin/content.html');
    back.textContent = 'Back to editor';
    banner.append(back);
    document.body.prepend(banner);
  }

  // Hero image safety net: if the image fails (e.g. a stale cached copy), retry once from the network.
  function guardHeroImage() {
    const img = $('.hero-photo');
    if (!img) return;
    const retry = () => {
      if (img.dataset.retried) return;
      img.dataset.retried = '1';
      const url = new URL(img.currentSrc || img.src, location.href);
      url.searchParams.set('v', Date.now().toString(36));
      img.src = url.href;
    };
    img.addEventListener('error', retry);
    if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) retry();
  }

  T.renderSiteContent = (content, version) => {
    renderAppearance(content);
    renderBrand(content);
    renderBindings(content);
    renderHeading(content);
    renderInfo(content);
    renderHighlights(content);
    renderVisitPage(content);
    renderNavigation(content);
    showPreviewBanner(version);
  };

  document.addEventListener('DOMContentLoaded', async () => {
    guardHeroImage();
    try {
      const { content, version } = await T.api.getSiteContent();
      T.renderSiteContent(content, version);
    } catch (error) {
      // The built-in page text stays in place; nothing breaks.
      console.warn('[Store] Website content could not be loaded.', error);
    }
  });
})();

const $ = (s, r = document) => r.querySelector(s),
  $$ = (s, r = document) => [...r.querySelectorAll(s)];
const money = n => n > 0 ? '₱' + Number(n).toFixed(2) : '₱ --.--';
const cartKey = 'tindahan_demo_cart';
const getCart = () => JSON.parse(localStorage.getItem(cartKey) || '{}');
const saveCart = c => { localStorage.setItem(cartKey, JSON.stringify(c));
  updateCartCount() };
const updateCartCount = () => { const n = Object.values(getCart()).reduce((a, b) => a + b, 0);
  $$('[data-cart-count]').forEach(x => x.textContent = n) };
const addToCart = id => { const p = STORE_DATA.products.find(x => x.id === id); if (!p || !p.stock) return; const c = getCart();
  c[id] = (c[id] || 0) + 1;
  saveCart(c);
  toast('Added to cart') };
const toast = msg => { let el = $('#toast'); if (!el) { el = document.createElement('div');
    el.id = 'toast';
    el.style.cssText = 'position:fixed;z-index:100;bottom:90px;left:50%;transform:translateX(-50%);background:#25252b;color:#f3f0d8;padding:12px 18px;border-radius:10px;font-size:13px;box-shadow:0 8px 24px #0003';
    document.body.append(el) } el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(window.toastTimer);
  window.toastTimer = setTimeout(() => el.classList.add('hidden'), 1800) };

function productCard(p) { const c = STORE_DATA.categories.find(x => x[0] === p.category); return `<article class="product-card"><div class="product-image"><img src="assets/images/products/${p.image}" alt="${p.name}" loading="lazy"></div><div class="product-info"><div class="cat">${c?.[1]||'Product'}</div><h3>${p.name}</h3><div class="unit">${p.unit}</div><div class="product-bottom"><span class="price">${money(p.price)}</span>${p.stock?`<button class="add-btn" data-add="${p.id}">${icon('plus')} Add</button>`:`<span class="out">OUT OF STOCK</span>`}</div></div></article>` }

function renderProducts(target, items) { if (!target) return;
  target.innerHTML = items.length ? items.map(productCard).join('') : '<div class="panel" style="grid-column:1/-1;text-align:center;padding:45px">No products found. Try another search or category.</div>' }

function initHome() { const cats = $('#category-grid'); if (cats) { cats.innerHTML = STORE_DATA.categories.map(c => `<button class="category" data-category="${c[0]}"><span class="emoji">${icon(c[2])}</span><span>${c[1]}</span></button>`).join('');
    cats.addEventListener('click', e => { const b = e.target.closest('[data-category]'); if (b) { location.href = 'products.html?category=' + encodeURIComponent(b.dataset.category) } }) } renderProducts($('#featured-products'), STORE_DATA.products.slice(0, 4)) }

function initCatalog() { const grid = $('#catalog-grid'); if (!grid) return; const search = $('#product-search'),
    filter = $('#category-filter'),
    sort = $('#sort-products');
  filter.innerHTML = '<option value="all">All categories</option>' + STORE_DATA.categories.map(c => `<option value="${c[0]}">${c[1]}</option>`).join(''); const params = new URLSearchParams(location.search); if (params.has('q')) search.value = params.get('q'); if (params.has('category')) filter.value = params.get('category'); const update = () => { let a = STORE_DATA.products.filter(p => (filter.value === 'all' || p.category === filter.value) && p.name.toLowerCase().includes(search.value.toLowerCase())); if (sort.value === 'az') a.sort((x, y) => x.name.localeCompare(y.name)); if (sort.value === 'za') a.sort((x, y) => y.name.localeCompare(x.name)); if (sort.value === 'low') a.sort((x, y) => x.price - y.price); if (sort.value === 'high') a.sort((x, y) => y.price - x.price);
    renderProducts(grid, a);
    $('#result-count').textContent = `${a.length} ${a.length===1?'item':'items'} found` };
  [search, filter, sort].forEach(x => x.addEventListener('input', update));
  $('#clear-filters')?.addEventListener('click', () => { search.value = '';
    filter.value = 'all';
    sort.value = 'default';
    update() });
  update() }

function renderCart() { const box = $('#cart-lines'); if (!box) return; const c = getCart(); const entries = Object.entries(c).filter(([id, q]) => q > 0); if (!entries.length) { box.innerHTML = '<div class="panel">Your cart is empty. <a href="products.html" style="color:var(--deep);font-weight:800">Browse products →</a></div>';
    $('#cart-total').textContent = '₱0.00'; return } let total = 0;
  box.innerHTML = entries.map(([id, q]) => { const p = STORE_DATA.products.find(x => x.id === id); if (!p) return '';
    total += p.price * q; return `<div class="cart-line"><div><strong>${p.name}</strong><div class="unit">${p.unit} · ${money(p.price)}</div></div><div class="qty"><button data-qty="${id}" data-delta="-1">${icon('minus')}</button><strong>${q}</strong><button data-qty="${id}" data-delta="1">${icon('plus')}</button></div><strong class="line-price">${money(p.price*q)}</strong></div>` }).join('');
  $('#cart-total').textContent = money(total) }
document.addEventListener('click', e => { const add = e.target.closest('[data-add]'); if (add) addToCart(add.dataset.add); const q = e.target.closest('[data-qty]'); if (q) { const c = getCart(),
      id = q.dataset.qty;
    c[id] = (c[id] || 0) + Number(q.dataset.delta); if (c[id] <= 0) delete c[id];
    saveCart(c);
    renderCart() } if (e.target.closest('[data-clear-cart]')) { saveCart({});
    renderCart() } if (e.target.closest('.menu-toggle')) $('.navlinks')?.classList.toggle('open') });
document.addEventListener('DOMContentLoaded', () => { updateCartCount();
  initHome();
  initCatalog();
  renderCart();
  $('#checkout-form')?.addEventListener('submit', e => { e.preventDefault(); const ref = 'PICK-' + Date.now().toString().slice(-8);
    localStorage.setItem('tindahan_last_order', JSON.stringify({ ref, at: new Date().toISOString(), name: $('#customer-name').value }));
    saveCart({});
    location.href = 'order-status.html?ref=' + ref }); const ref = new URLSearchParams(location.search).get('ref'); if (ref) { $('#order-reference')?.replaceChildren(document.createTextNode(ref)) } $('#demo-search')?.addEventListener('submit', e => { e.preventDefault();
    location.href = 'products.html?q=' + encodeURIComponent($('#home-search').value) }) });
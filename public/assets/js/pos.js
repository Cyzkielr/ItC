const peso = n => '₱' + n.toFixed(2);
let sale = {};
const getProducts = () => STORE_DATA.products;

function renderPosProducts() { const q = document.querySelector('#pos-search').value.toLowerCase(),
    cat = document.querySelector('#pos-category').value; const list = getProducts().filter(p => p.name.toLowerCase().includes(q) && (cat === 'all' || p.category === cat));
  document.querySelector('#pos-products').innerHTML = list.map(p => `<button class="pos-item" data-pos-add="${p.id}"><img src="assets/images/products/${p.image}" alt=""><div><strong>${p.name}</strong><small>${p.unit} · ${peso(p.price)}</small></div></button>`).join('') }

function renderSale() { const lines = Object.entries(sale); let total = 0; const box = document.querySelector('#pos-lines'); if (!lines.length) box.innerHTML = '<p class="muted">No items added yet.</p>';
  else box.innerHTML = lines.map(([id, qty]) => { const p = getProducts().find(x => x.id === id),
      sum = p.price * qty;
    total += sum; return `<div class="receipt-line"><span>${p.name}<br><span class="muted">${qty} × ${peso(p.price)}</span></span><span>${peso(sum)} <button data-pos-remove="${id}" style="border:0;background:none;color:#f4b51b">×</button></span></div>` }).join('');
  document.querySelector('#pos-total').textContent = peso(total) }
document.addEventListener('DOMContentLoaded', () => { const c = document.querySelector('#pos-category');
  STORE_DATA.categories.forEach(x => c.insertAdjacentHTML('beforeend', `<option value="${x[0]}">${x[1]}</option>`));
  renderPosProducts();
  renderSale();
  document.querySelector('#pos-search').addEventListener('input', renderPosProducts);
  c.addEventListener('change', renderPosProducts);
  document.addEventListener('click', e => { const a = e.target.closest('[data-pos-add]'); if (a) { sale[a.dataset.posAdd] = (sale[a.dataset.posAdd] || 0) + 1;
      renderSale() } const r = e.target.closest('[data-pos-remove]'); if (r) { delete sale[r.dataset.posRemove];
      renderSale() } });
  document.querySelector('#pos-clear').onclick = () => { sale = {};
    renderSale() };
  document.querySelector('#pos-complete').onclick = () => { if (!Object.keys(sale).length) { alert('Add at least one product first.'); return } const ref = 'POS-' + Date.now().toString().slice(-7),
      total = Object.entries(sale).reduce((s, [id, q]) => s + getProducts().find(p => p.id === id).price * q, 0);
    alert(`DEMO RECEIPT\n${ref}\nTotal: ${peso(total)}\nPayment: ${document.querySelector('#pos-payment').value}\n\nNo real transaction was recorded.`);
    sale = {};
    renderSale() } });
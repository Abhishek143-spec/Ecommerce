/* Cart logic and cart page */
const Cart = {
  /* Drops deleted products and caps quantities to current stock. */
  items() {
    return DB.get('cart', []).map(i => {
      const p = Products.byId(i.id);
      const max = p ? (p.stock[i.size] || 0) : 0;
      return max ? { ...i, qty: Math.min(i.qty, max), max, name: p.name, image: p.image, price: p.discountPrice, mrp: p.price } : null;
    }).filter(Boolean);
  },
  save(items) {
    DB.set('cart', items.map(({ id, size, color, qty }) => ({ id, size, color, qty })));
    document.dispatchEvent(new Event('mb:change'));
  },
  add(id, size, color, qty = 1) {
    const p = Products.byId(id);
    const max = p?.stock[size] || 0;
    const items = Cart.items();
    const found = items.find(i => i.id === id && i.size === size && i.color === color);
    const sameSize = items.filter(i => i.id === id && i.size === size).reduce((a, i) => a + i.qty, 0);
    if (sameSize + qty > max) { toast(max ? `Only ${max} left in size ${size}.` : 'This size is sold out.'); return false; }
    if (found) found.qty += qty; else items.push({ id, size, color, qty });
    Cart.save(items);
    toast('Added to cart');
    return true;
  },
  count: () => Cart.items().reduce((a, i) => a + i.qty, 0),
  totals() {
    const items = Cart.items();
    const subtotal = items.reduce((a, i) => a + i.price * i.qty, 0);
    const code = DB.get('coupon', '');
    const res = code ? Coupons.check(code, subtotal) : {};
    const discount = res.amount || 0;
    const shipping = !subtotal || subtotal >= 999 ? 0 : 79;
    return { items, subtotal, discount, shipping, total: subtotal - discount + shipping, code: res.coupon?.code || '', couponError: res.error };
  }
};

function summaryHTML(t) {
  return `<dl class="summary">
    <div><dt>Subtotal</dt><dd>${money(t.subtotal)}</dd></div>
    <div><dt>Discount${t.code ? ' (' + esc(t.code) + ')' : ''}</dt><dd>− ${money(t.discount)}</dd></div>
    <div><dt>Delivery</dt><dd>${t.shipping ? money(t.shipping) : 'Free'}</dd></div>
    <div class="total"><dt>Total</dt><dd>${money(t.total)}</dd></div></dl>`;
}

Pages.cart = root => {
  const draw = () => {
    const t = Cart.totals();
    if (!t.items.length) {
      root.innerHTML = `<div class="empty"><h1>Your cart is empty</h1><p>Find something you love.</p><a class="btn" href="shop.html">Continue shopping</a></div>`;
      return;
    }
    root.innerHTML = `<h1>Shopping Cart</h1><div class="split"><div>${t.items.map((i, n) => `
      <article class="line" data-n="${n}">
        <img src="${src(i.image)}" alt="${esc(i.name)}">
        <div><h3><a href="product.html?id=${esc(i.id)}">${esc(i.name)}</a></h3>
          <p>Size ${esc(i.size)} · ${esc(i.color)}</p><p>${money(i.price)}</p>
          <div class="qty"><button data-q="-1" aria-label="Decrease">−</button><span>${i.qty}</span><button data-q="1" aria-label="Increase">+</button></div>
          <button class="link" data-remove>Remove</button></div>
        <strong>${money(i.price * i.qty)}</strong>
      </article>`).join('')}<a class="link" href="shop.html">← Continue shopping</a></div>
      <aside class="card"><h2>Summary</h2>
        <form class="inline" id="coupon"><input name="code" placeholder="Coupon code" aria-label="Coupon code" value="${esc(DB.get('coupon', ''))}"><button class="btn ghost">Apply</button></form>
        <p class="error">${esc(t.couponError || '')}</p>
        ${t.code ? '<button class="link" data-uncoupon>Remove coupon</button>' : '<p class="hint">Try WELCOME10</p>'}
        ${summaryHTML(t)}<a class="btn block" href="checkout.html">Proceed to checkout</a></aside></div>`;
  };
  root.addEventListener('click', e => {
    const items = Cart.items();
    const n = e.target.closest('[data-n]')?.dataset.n;
    if (e.target.dataset.q) {
      const it = items[n];
      const others = items.filter((x, k) => k !== Number(n) && x.id === it.id && x.size === it.size).reduce((a, x) => a + x.qty, 0);
      const q = it.qty + Number(e.target.dataset.q);
      if (q + others > it.max) return toast(`Only ${it.max} in stock.`);
      it.qty = Math.max(1, q);
    } else if ('remove' in e.target.dataset) {
      items.splice(n, 1);
      toast('Removed from cart');
    } else if ('uncoupon' in e.target.dataset) {
      DB.set('coupon', '');
    } else return;
    Cart.save(items);
    draw();
  });
  root.addEventListener('submit', e => {
    e.preventDefault();
    const code = e.target.code.value.trim().toUpperCase();
    const res = Coupons.check(code, Cart.totals().subtotal);
    if (res.error) { DB.set('coupon', ''); draw(); $('.card .error').textContent = res.error; return; }
    DB.set('coupon', code);
    toast('Coupon applied');
    draw();
  });
  draw();
};

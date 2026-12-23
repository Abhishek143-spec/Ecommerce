/* Wishlist logic and page */
const Wishlist = {
  ids: () => DB.get('wishlist', []).filter(id => Products.byId(id)),
  has: id => Wishlist.ids().includes(id),
  toggle(id) {
    const ids = Wishlist.ids();
    const on = !ids.includes(id);
    DB.set('wishlist', on ? [...ids, id] : ids.filter(x => x !== id));
    document.dispatchEvent(new Event('mb:change'));
    toast(on ? 'Saved to wishlist' : 'Removed from wishlist');
    return on;
  }
};

Pages.wishlist = root => {
  const draw = () => {
    const list = Wishlist.ids().map(Products.byId);
    root.innerHTML = list.length ? `<h1>Your Wishlist</h1><div class="grid">${list.map(p => `
      <article class="product" data-id="${esc(p.id)}">
        <a href="product.html?id=${esc(p.id)}"><img src="${src(p.image)}" alt="${esc(p.name)}"></a>
        <h3>${esc(p.name)}</h3><p>${money(p.discountPrice)}</p>
        <select aria-label="Size">${p.sizes.filter(s => p.stock[s] > 0).map(s => `<option>${esc(s)}</option>`).join('')}</select>
        <button class="btn block" data-move ${Products.totalStock(p) ? '' : 'disabled'}>${Products.totalStock(p) ? 'Move to cart' : 'Sold out'}</button>
        <button class="link" data-remove>Remove</button>
      </article>`).join('')}</div>`
      : `<div class="empty"><h1>Your wishlist is empty</h1><p>Tap the heart on any piece to save it here.</p><a class="btn" href="shop.html">Explore the shop</a></div>`;
  };
  root.addEventListener('click', e => {
    const card = e.target.closest('[data-id]');
    if (!card) return;
    const p = Products.byId(card.dataset.id);
    if ('move' in e.target.dataset) {
      if (Cart.add(p.id, $('select', card).value, p.colors[0])) Wishlist.toggle(p.id);
    } else if ('remove' in e.target.dataset) Wishlist.toggle(p.id);
    else return;
    draw();
  });
  draw();
};

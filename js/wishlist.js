/* Wishlist logic and page (MongoDB API for logged-in customers, localStorage fallback for guests). */
const isAuthedWishlist = () => typeof Auth !== 'undefined' && Boolean(Auth.current());

const WishlistAPI = {
  async get() {
    const data = await apiFetch('/wishlist');
    const raw = data.wishlist || { products: [], count: 0 };
    return {
      products: (raw.products || []).map(normalizeProduct).filter(Boolean),
      count: Number(raw.count) || 0,
    };
  },
  async add(productId) {
    const data = await apiFetch('/wishlist/items', {
      method: 'POST',
      body: JSON.stringify({ productId }),
    });
    const raw = data.wishlist || { products: [], count: 0 };
    return {
      alreadyInWishlist: Boolean(data.alreadyInWishlist),
      products: (raw.products || []).map(normalizeProduct).filter(Boolean),
      count: Number(raw.count) || 0,
    };
  },
  async remove(productId) {
    const data = await apiFetch(`/wishlist/items/${encodeURIComponent(productId)}`, {
      method: 'DELETE',
    });
    const raw = data.wishlist || { products: [], count: 0 };
    return {
      products: (raw.products || []).map(normalizeProduct).filter(Boolean),
      count: Number(raw.count) || 0,
    };
  },
};

const Wishlist = {
  _remote: null,

  _setRemote(wl) {
    Wishlist._remote = {
      products: wl?.products || [],
      count: Number(wl?.count) || 0,
    };
    document.dispatchEvent(new Event('mb:change'));
    return Wishlist._remote;
  },

  async sync() {
    if (!isAuthedWishlist()) {
      Wishlist._remote = null;
      document.dispatchEvent(new Event('mb:change'));
      return null;
    }
    try {
      const data = await WishlistAPI.get();
      return Wishlist._setRemote(data);
    } catch (err) {
      if (err.status === 401) Wishlist._remote = null;
      throw err;
    }
  },

  async syncGuestToServer() {
    if (!isAuthedWishlist()) return;
    const guestIds = DB.get('wishlist', []);
    if (!Array.isArray(guestIds) || guestIds.length === 0) return;
    for (const id of guestIds) {
      try {
        await WishlistAPI.add(id);
      } catch {
        /* Skip deleted/invalid guest product IDs */
      }
    }
    DB.set('wishlist', []);
    await Wishlist.sync().catch(() => {});
  },

  ids() {
    if (isAuthedWishlist() && Wishlist._remote) {
      return Wishlist._remote.products.map((p) => p.id);
    }
    return DB.get('wishlist', []).filter(id => Products.byId(id));
  },

  has: id => Wishlist.ids().includes(id),

  async toggle(id) {
    if (isAuthedWishlist()) {
      const already = Wishlist.has(id);
      try {
        const res = already ? await WishlistAPI.remove(id) : await WishlistAPI.add(id);
        Wishlist._setRemote(res);
        const nowOn = !already;
        toast(nowOn ? (res.alreadyInWishlist ? 'Already in wishlist' : 'Saved to wishlist') : 'Removed from wishlist');
        return nowOn;
      } catch (err) {
        toast(err.message);
        return already;
      }
    }

    const ids = Wishlist.ids();
    const on = !ids.includes(id);
    DB.set('wishlist', on ? [...ids, id] : ids.filter(x => x !== id));
    document.dispatchEvent(new Event('mb:change'));
    toast(on ? 'Saved to wishlist' : 'Removed from wishlist');
    return on;
  },
};

Pages.wishlist = async root => {
  const authed = isAuthedWishlist();
  let loading = authed;
  let loadError = '';

  const getList = () => {
    if (authed && Wishlist._remote) {
      return Wishlist._remote.products;
    }
    return Wishlist.ids().map(Products.byId).filter(Boolean);
  };

  const draw = () => {
    if (loading) {
      root.innerHTML = `<h1>Your Wishlist</h1><div class="empty"><p class="hint">Loading your wishlist…</p></div>`;
      return;
    }
    if (loadError) {
      root.innerHTML = `<h1>Your Wishlist</h1><div class="empty"><p class="error">${esc(loadError)}</p><button class="btn" id="retry-wish">Try again</button></div>`;
      $('#retry-wish', root).onclick = () => loadRemote();
      return;
    }

    const list = getList();
    root.innerHTML = list.length ? `<h1>Your Wishlist</h1>
      ${authed ? '' : '<p class="notice">Browsing as a guest. <a class="link" href="login.html">Log in</a> to save your wishlist to your account.</p>'}
      <div class="grid">${list.map(p => {
        const availableVariants = (p.stockMatrix || []).filter(v => v.quantity > 0);
        const optionsHTML = availableVariants.length
          ? availableVariants.map(v => `<option value="${esc(v.size)}|${esc(v.color)}">${esc(v.size)} · ${esc(v.color)} (${v.quantity} left)</option>`).join('')
          : (p.sizes || []).filter(s => (p.stock?.[s] || 0) > 0).map(s => `<option value="${esc(s)}|${esc(p.colors?.[0] || '')}">${esc(s)}</option>`).join('');
        const inStock = Products.totalStock(p) > 0 && Boolean(optionsHTML);
        return `
      <article class="product" data-id="${esc(p.id)}">
        <a href="product.html?id=${esc(p.id)}"><img src="${src(p.image)}" alt="${esc(p.name)}"></a>
        <h3>${esc(p.name)}</h3><p>${money(p.discountPrice)}</p>
        <select aria-label="Size and colour" ${inStock ? '' : 'disabled'}>${optionsHTML || '<option>Out of stock</option>'}</select>
        <button class="btn block" data-move ${inStock ? '' : 'disabled'}>${inStock ? 'Move to cart' : 'Sold out'}</button>
        <button class="link" data-remove>Remove</button>
      </article>`;
      }).join('')}</div>`
      : `<div class="empty"><h1>Your wishlist is empty</h1><p>Tap the heart on any piece to save it here.</p><a class="btn" href="shop.html">Explore the shop</a></div>`;
  };

  const loadRemote = async () => {
    loading = true;
    loadError = '';
    draw();
    try {
      await Wishlist.sync();
    } catch (err) {
      loadError = err.message;
    } finally {
      loading = false;
      draw();
    }
  };

  root.addEventListener('click', async e => {
    const card = e.target.closest('[data-id]');
    if (!card) return;
    const id = card.dataset.id;

    if ('move' in e.target.dataset) {
      const sel = $('select', card);
      if (!sel || !sel.value) return;
      const [size, color] = sel.value.split('|');
      e.target.disabled = true;
      const added = await Cart.add(id, size, color, 1);
      if (added) {
        await Wishlist.toggle(id);
        draw();
      } else {
        e.target.disabled = false;
      }
    } else if ('remove' in e.target.dataset) {
      e.target.disabled = true;
      await Wishlist.toggle(id);
      draw();
    }
  });

  if (authed) {
    await loadRemote();
  } else {
    draw();
  }
};

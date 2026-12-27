/* Cart logic and cart page (MongoDB API + server-side Coupon validation for logged-in customers). */
const isAuthedCart = () => typeof Auth !== 'undefined' && Boolean(Auth.current());

const CartAPI = {
  async get() {
    const data = await apiFetch('/cart');
    return data.cart || { items: [], itemCount: 0, subtotal: 0, shipping: 0, total: 0 };
  },
  async add({ productId, selectedSize, selectedColor, quantity = 1 }) {
    const data = await apiFetch('/cart/items', {
      method: 'POST',
      body: JSON.stringify({ productId, selectedSize, selectedColor, quantity }),
    });
    return data.cart;
  },
  async update(itemId, quantity) {
    const data = await apiFetch(`/cart/items/${encodeURIComponent(itemId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    });
    return data.cart;
  },
  async remove(itemId) {
    const data = await apiFetch(`/cart/items/${encodeURIComponent(itemId)}`, {
      method: 'DELETE',
    });
    return data.cart;
  },
  async clear() {
    const data = await apiFetch('/cart', { method: 'DELETE' });
    return data.cart;
  },
};

const normalizeRemoteCartItem = (item) => ({
  itemId: item.itemId,
  id: item.productId,
  productId: item.productId,
  name: item.name,
  image: item.image || 'images/products/p01-1.svg',
  size: item.selectedSize,
  color: item.selectedColor,
  qty: item.effectiveQuantity,
  requestedQty: item.quantity,
  max: item.availableStock,
  inStock: item.inStock,
  price: item.price,
  mrp: item.mrp,
  lineTotal: item.lineTotal,
  warning: item.warning,
});

const Cart = {
  _remote: null,
  _couponResult: null, // Always populated from POST /api/coupons/validate (never computed locally for authed users)

  _setRemote(cartData) {
    Cart._remote = {
      items: (cartData?.items || []).map(normalizeRemoteCartItem),
      itemCount: Number(cartData?.itemCount) || 0,
      subtotal: Number(cartData?.subtotal) || 0,
      shipping: Number(cartData?.shipping) || 0,
      total: Number(cartData?.total) || 0,
    };
    document.dispatchEvent(new Event('mb:change'));
    return Cart._remote;
  },

  clearCoupon() {
    Cart._couponResult = null;
    DB.set('coupon', '');
  },

  async applyCoupon(code) {
    const normalized = String(code || '').trim().toUpperCase();
    if (!normalized) {
      Cart.clearCoupon();
      return { error: 'Please enter a coupon code.' };
    }
    if (!isAuthedCart()) {
      return { error: 'Please log in to apply a coupon code.' };
    }
    try {
      const data = await CouponAPI.validate(normalized);
      Cart._couponResult = {
        code: data.coupon.code,
        discountAmount: Number(data.discountAmount) || 0,
        subtotal: Number(data.subtotal) || 0,
        shipping: Number(data.shipping) || 0,
        total: Number(data.total) || 0,
        message: data.message,
        error: '',
      };
      DB.set('coupon', data.coupon.code);
      return Cart._couponResult;
    } catch (err) {
      Cart._couponResult = null;
      DB.set('coupon', '');
      return { error: err.message };
    }
  },

  async revalidateCoupon() {
    const savedCode = DB.get('coupon', '');
    if (!savedCode || !isAuthedCart()) {
      Cart._couponResult = null;
      return null;
    }
    if (!Cart._remote || Cart._remote.subtotal <= 0) {
      Cart.clearCoupon();
      return null;
    }
    return Cart.applyCoupon(savedCode);
  },

  async sync() {
    if (!isAuthedCart()) {
      Cart._remote = null;
      Cart._couponResult = null;
      document.dispatchEvent(new Event('mb:change'));
      return null;
    }
    try {
      const cartData = await CartAPI.get();
      const result = Cart._setRemote(cartData);
      if (DB.get('coupon', '') && result.subtotal > 0) {
        await Cart.revalidateCoupon();
      } else if (result.subtotal <= 0) {
        Cart.clearCoupon();
      }
      return result;
    } catch (err) {
      if (err.status === 401) {
        Cart._remote = null;
        Cart._couponResult = null;
      }
      throw err;
    }
  },

  async syncGuestToServer() {
    if (!isAuthedCart()) return;
    const guestItems = DB.get('cart', []);
    if (!Array.isArray(guestItems) || guestItems.length === 0) return;
    for (const item of guestItems) {
      try {
        await CartAPI.add({
          productId: item.id,
          selectedSize: item.size,
          selectedColor: item.color,
          quantity: Number(item.qty) || 1,
        });
      } catch {
        /* Skip invalid or out-of-stock guest items */
      }
    }
    DB.set('cart', []);
    await Cart.sync().catch(() => {});
  },

  /* Synchronous read (uses remote cache when logged in, guest localStorage otherwise). */
  items() {
    if (isAuthedCart() && Cart._remote) {
      return Cart._remote.items.filter((i) => i.inStock && i.qty > 0);
    }
    return DB.get('cart', []).map(i => {
      const p = Products.byId(i.id);
      const max = p ? Products.variantStock(p, i.size, i.color) : 0;
      return max ? { ...i, qty: Math.min(i.qty, max), max, name: p.name, image: p.image, price: p.discountPrice, mrp: p.price } : null;
    }).filter(Boolean);
  },

  save(items) {
    if (isAuthedCart()) {
      if (!items || items.length === 0) {
        Cart.clearCoupon();
        CartAPI.clear().then((c) => Cart._setRemote(c)).catch(() => {});
      }
      return;
    }
    DB.set('cart', items.map(({ id, size, color, qty }) => ({ id, size, color, qty })));
    document.dispatchEvent(new Event('mb:change'));
  },

  async add(id, size, color, qty = 1) {
    if (isAuthedCart()) {
      try {
        const cartData = await CartAPI.add({
          productId: id,
          selectedSize: size,
          selectedColor: color,
          quantity: Number(qty) || 1,
        });
        Cart._setRemote(cartData);
        if (DB.get('coupon', '')) await Cart.revalidateCoupon();
        toast('Added to cart');
        return true;
      } catch (err) {
        toast(err.message);
        return false;
      }
    }

    const p = Products.byId(id);
    const max = p ? Products.variantStock(p, size, color) : 0;
    const items = Cart.items();
    const found = items.find(i => i.id === id && i.size === size && i.color === color);
    const currentQty = found ? found.qty : 0;
    if (currentQty + qty > max) { toast(max ? `Only ${max} left in ${size} / ${color}.` : 'This size and colour is sold out.'); return false; }
    if (found) found.qty += qty; else items.push({ id, size, color, qty });
    Cart.save(items);
    toast('Added to cart');
    return true;
  },

  count() {
    if (isAuthedCart() && Cart._remote) {
      return Cart._remote.itemCount;
    }
    return Cart.items().reduce((a, i) => a + i.qty, 0);
  },

  totals() {
    const items = isAuthedCart() && Cart._remote ? Cart._remote.items : Cart.items();
    const subtotal = isAuthedCart() && Cart._remote
      ? Cart._remote.subtotal
      : items.reduce((a, i) => a + i.price * i.qty, 0);

    if (isAuthedCart()) {
      const coupon = Cart._couponResult;
      const discount = coupon && !coupon.error ? coupon.discountAmount : 0;
      const shipping = coupon && !coupon.error
        ? coupon.shipping
        : (Cart._remote ? Cart._remote.shipping : (!subtotal || subtotal >= 999 ? 0 : 79));
      const total = coupon && !coupon.error
        ? coupon.total
        : (Cart._remote ? Cart._remote.total : subtotal + shipping);
      return {
        items,
        subtotal,
        discount,
        shipping,
        total,
        code: coupon && !coupon.error ? coupon.code : '',
        couponError: coupon?.error || '',
      };
    }

    // Guest mode preview (never authoritative; must log in at checkout to validate on backend)
    const shipping = !subtotal || subtotal >= 999 ? 0 : 79;
    return {
      items,
      subtotal,
      discount: 0,
      shipping,
      total: subtotal + shipping,
      code: '',
      couponError: '',
    };
  },
};

function summaryHTML(t) {
  return `<dl class="summary">
    <div><dt>Subtotal</dt><dd>${money(t.subtotal)}</dd></div>
    <div><dt>Discount${t.code ? ' (' + esc(t.code) + ')' : ''}</dt><dd>− ${money(t.discount)}</dd></div>
    <div><dt>Delivery</dt><dd>${t.shipping ? money(t.shipping) : 'Free'}</dd></div>
    <div class="total"><dt>Total</dt><dd>${money(t.total)}</dd></div></dl>`;
}

Pages.cart = async root => {
  const authed = isAuthedCart();
  let loading = authed;
  let loadError = '';
  let couponMsg = '';
  let couponSuccess = '';

  const draw = () => {
    if (loading) {
      root.innerHTML = `<h1>Shopping Cart</h1><div class="empty"><p class="hint">Loading your cart…</p></div>`;
      return;
    }
    if (loadError) {
      root.innerHTML = `<h1>Shopping Cart</h1><div class="empty"><p class="error">${esc(loadError)}</p><button class="btn" id="retry-cart">Try again</button></div>`;
      $('#retry-cart', root).onclick = () => loadRemote();
      return;
    }

    const t = Cart.totals();
    if (!t.items.length) {
      root.innerHTML = `<div class="empty"><h1>Your cart is empty</h1><p>Find something you love.</p><a class="btn" href="shop.html">Continue shopping</a></div>`;
      return;
    }

    root.innerHTML = `<h1>Shopping Cart</h1>
      ${authed ? '' : '<p class="notice">Shopping as a guest. <a class="link" href="login.html?next=checkout.html">Log in</a> to save your cart and apply coupons.</p>'}
      <div class="split"><div>${t.items.map((i, n) => `
      <article class="line" data-n="${n}" data-item-id="${esc(i.itemId || '')}">
        <img src="${src(i.image)}" alt="${esc(i.name)}">
        <div><h3><a href="product.html?id=${esc(i.id)}">${esc(i.name)}</a></h3>
          <p>Size ${esc(i.size)} · ${esc(i.color)}</p><p>${money(i.price)}${i.mrp > i.price ? ` <s>${money(i.mrp)}</s>` : ''}</p>
          ${i.warning ? `<p class="error">${esc(i.warning)}</p>` : ''}
          <div class="qty"><button data-q="-1" aria-label="Decrease" ${i.inStock === false ? 'disabled' : ''}>−</button><span>${i.requestedQty ?? i.qty}</span><button data-q="1" aria-label="Increase" ${i.inStock === false ? 'disabled' : ''}>+</button></div>
          <button class="link" data-remove>Remove</button></div>
        <strong>${money(i.lineTotal !== undefined ? i.lineTotal : i.price * i.qty)}</strong>
      </article>`).join('')}
      <div class="row"><a class="link" href="shop.html">← Continue shopping</a><button class="link danger" data-clear>Clear cart</button></div></div>
      <aside class="card"><h2>Summary</h2>
        <form class="inline" id="coupon"><input name="code" placeholder="Coupon code" aria-label="Coupon code" value="${esc(t.code || DB.get('coupon', ''))}"><button class="btn ghost">Apply</button></form>
        <p class="error">${esc(couponMsg || t.couponError || '')}</p>
        ${couponSuccess ? `<p class="hint">${esc(couponSuccess)}</p>` : ''}
        ${t.code ? '<button class="link" data-uncoupon>Remove coupon</button>' : '<p class="hint">Try WELCOME10 or BETI250</p>'}
        ${summaryHTML(t)}<a class="btn block" href="checkout.html">Proceed to checkout</a></aside></div>`;
  };

  const loadRemote = async () => {
    loading = true;
    loadError = '';
    draw();
    try {
      await Cart.sync();
      if (Cart._couponResult?.error) {
        couponMsg = Cart._couponResult.error;
        couponSuccess = '';
      } else if (Cart._couponResult?.code) {
        couponMsg = '';
        couponSuccess = Cart._couponResult.message || `Coupon ${Cart._couponResult.code} applied.`;
      }
    } catch (err) {
      loadError = err.message;
    } finally {
      loading = false;
      draw();
    }
  };

  root.addEventListener('click', async e => {
    if ('uncoupon' in e.target.dataset) {
      Cart.clearCoupon();
      couponMsg = '';
      couponSuccess = '';
      draw();
      return;
    }

    if ('clear' in e.target.dataset) {
      if (!confirm('Clear all items from your cart?')) return;
      if (isAuthedCart()) {
        try {
          Cart._setRemote(await CartAPI.clear());
          Cart.clearCoupon();
          couponMsg = '';
          couponSuccess = '';
          toast('Cart cleared');
        } catch (err) {
          toast(err.message);
        }
      } else {
        Cart.save([]);
        toast('Cart cleared');
      }
      draw();
      return;
    }

    const line = e.target.closest('[data-n]');
    if (!line) return;
    const n = Number(line.dataset.n);
    const items = isAuthedCart() && Cart._remote ? Cart._remote.items : Cart.items();
    const it = items[n];
    if (!it) return;

    if (isAuthedCart()) {
      try {
        if (e.target.dataset.q) {
          const current = it.requestedQty ?? it.qty;
          const next = current + Number(e.target.dataset.q);
          if (next < 1) return;
          if (next > it.max) {
            toast(`Only ${it.max} in stock for ${it.size} / ${it.color}.`);
            return;
          }
          e.target.disabled = true;
          Cart._setRemote(await CartAPI.update(it.itemId, next));
        } else if ('remove' in e.target.dataset) {
          e.target.disabled = true;
          Cart._setRemote(await CartAPI.remove(it.itemId));
          toast('Removed from cart');
        } else {
          return;
        }
        const reval = await Cart.revalidateCoupon();
        if (reval?.error) {
          couponMsg = reval.error;
          couponSuccess = '';
        } else if (reval?.code) {
          couponMsg = '';
          couponSuccess = reval.message;
        } else {
          couponMsg = '';
          couponSuccess = '';
        }
        draw();
      } catch (err) {
        e.target.disabled = false;
        toast(err.message);
      }
      return;
    }

    // Guest localStorage mode
    if (e.target.dataset.q) {
      const q = it.qty + Number(e.target.dataset.q);
      if (q > it.max) return toast(`Only ${it.max} in stock for ${it.size} / ${it.color}.`);
      it.qty = Math.max(1, q);
    } else if ('remove' in e.target.dataset) {
      items.splice(n, 1);
      toast('Removed from cart');
    } else {
      return;
    }
    Cart.save(items);
    draw();
  });

  root.addEventListener('submit', async e => {
    if (e.target.id !== 'coupon') return;
    e.preventDefault();
    const code = e.target.code.value.trim().toUpperCase();
    const btn = $('button', e.target);
    if (btn) btn.disabled = true;
    const res = await Cart.applyCoupon(code);
    if (btn) btn.disabled = false;
    if (res.error) {
      couponMsg = res.error;
      couponSuccess = '';
    } else {
      couponMsg = '';
      couponSuccess = res.message || `Coupon ${res.code} applied.`;
      toast('Coupon applied');
    }
    draw();
  });

  if (authed) {
    await loadRemote();
  } else {
    draw();
  }
};

/* Checkout, account and order history connected to Express + MongoDB Atlas APIs. */
const PAYMENTS = [
  ['COD', 'Cash on Delivery'],
  ['UPI', 'UPI (payment gateway coming next)'],
  ['Card', 'Card (payment gateway coming next)'],
];

const createIdempotencyKey = () => {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }
  return `mb-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

const formatOrderDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

const orderHTML = (o, { showCancel = false } = {}) => {
  const canCancel = showCancel && ['Placed', 'Processing'].includes(o.orderStatus);
  const addr = o.shippingAddress || {};
  return `<article class="card order" data-order-id="${esc(o._id)}">
    <header class="row"><h3>${esc(o.orderNumber)}</h3><span class="badge ${esc(o.orderStatus)}">${esc(o.orderStatus)}</span></header>
    <p>${esc(formatOrderDate(o.createdAt))} · ${esc(o.paymentMethod)} (${esc(o.paymentStatus)}) · <strong>${money(o.totalAmount)}</strong></p>
    ${o.couponCode ? `<p class="hint">Coupon ${esc(o.couponCode)} saved ${money(o.discountAmount)}</p>` : ''}
    ${(o.orderItems || []).map(i => `<div class="row mini"><img src="${src(i.image || 'images/products/p01-1.svg')}" alt="${esc(i.name)}"><span>${esc(i.name)} · ${esc(i.selectedSize)} · ${esc(i.selectedColor)} × ${i.quantity}</span><span>${money(i.price * i.quantity)}</span></div>`).join('')}
    ${addr.address ? `<p class="hint">Ship to: ${esc(addr.fullName)}, ${esc(addr.address)}, ${esc(addr.city)}, ${esc(addr.state)} ${esc(addr.pincode)} (${esc(addr.phone)})</p>` : ''}
    ${canCancel ? `<button type="button" class="link danger" data-cancel-order="${esc(o._id)}">Cancel order</button>` : ''}
  </article>`;
};

Pages.checkout = async root => {
  const authed = Boolean(Auth.current());
  if (!authed) {
    root.innerHTML = `<div class="empty"><h1>Log in to check out</h1>
      <p>Please log in or create an account to place your order securely.</p>
      <a class="btn" href="login.html?next=checkout.html">Log in</a> <a class="btn ghost" href="register.html">Register</a></div>`;
    return;
  }

  root.innerHTML = `<h1>Checkout</h1><div class="empty"><p class="hint">Loading order summary…</p></div>`;

  let u = Auth.current() || {};
  try {
    const [refreshedUser] = await Promise.all([
      Auth.refresh().catch(() => null),
      Cart.sync(),
    ]);
    if (refreshedUser) u = refreshedUser;
  } catch (err) {
    root.innerHTML = `<div class="empty"><h1>Unable to load checkout</h1><p class="error">${esc(err.message)}</p><a class="btn" href="cart.html">Back to cart</a></div>`;
    return;
  }

  let couponMsg = Cart._couponResult?.error || '';
  let couponSuccess = Cart._couponResult?.code
    ? (Cart._couponResult.message || `Coupon ${Cart._couponResult.code} applied.`)
    : '';
  const idempotencyKey = createIdempotencyKey();

  const t = Cart.totals();
  if (!t.items.length) {
    root.innerHTML = `<div class="empty"><h1>Nothing to check out</h1><a class="btn" href="shop.html">Go to shop</a></div>`;
    return;
  }

  const a = u.addresses?.[0] || {};
  const renderSummaryBlock = () => {
    const now = Cart.totals();
    return `<h2>Order summary</h2>
      ${now.items.map(i => `<p class="row"><span>${esc(i.name)} (${esc(i.size)}, ${esc(i.color)}) × ${i.qty}</span><span>${money(i.price * i.qty)}</span></p>`).join('')}
      <div class="inline" id="checkout-coupon-box">
        <input id="checkout-coupon-code" placeholder="Coupon code" aria-label="Coupon code" value="${esc(now.code || DB.get('coupon', ''))}">
        <button type="button" class="btn ghost" id="apply-checkout-coupon">Apply</button>
      </div>
      <p class="error" id="checkout-coupon-error">${esc(couponMsg)}</p>
      ${couponSuccess ? `<p class="hint" id="checkout-coupon-success">${esc(couponSuccess)}</p>` : ''}
      ${now.code ? '<button type="button" class="link" id="remove-checkout-coupon">Remove coupon</button>' : '<p class="hint">Try WELCOME10 or BETI250</p>'}
      ${summaryHTML(now)}
      <fieldset><legend>Payment method</legend>${PAYMENTS.map(([val, label], i) => `<label class="check"><input type="radio" name="payment" value="${val}" ${i ? '' : 'checked'}> ${label}</label>`).join('')}</fieldset>
      <p class="error" id="order-error"></p>
      <button class="btn block" id="place-order-btn">Place order</button>`;
  };

  root.innerHTML = `<h1>Checkout</h1><p class="notice">No online payment is charged yet. Orders are saved securely in MongoDB with payment status Pending.</p>
  <form class="split" id="checkout-form" novalidate>
    <div class="card"><h2>Delivery details</h2>
      ${field('name', 'Full name', 'text', 'required', u.name)}
      ${field('email', 'Email', 'email', 'required', u.email)}
      ${field('phone', 'Phone number', 'tel', 'required', u.phone)}
      <label>Address<textarea name="address" rows="3" required>${esc(a.address)}</textarea></label>
      ${field('city', 'City', 'text', 'required', a.city)}
      ${field('state', 'State', 'text', 'required', a.state)}
      ${field('pincode', 'Pincode', 'text', 'required inputmode="numeric"', a.pincode)}
    </div>
    <aside class="card" id="checkout-summary">${renderSummaryBlock()}</aside>
  </form>`;

  const bindCouponControls = () => {
    const applyBtn = $('#apply-checkout-coupon', root);
    const removeBtn = $('#remove-checkout-coupon', root);
    if (applyBtn) {
      applyBtn.onclick = async () => {
        const input = $('#checkout-coupon-code', root);
        const code = (input?.value || '').trim().toUpperCase();
        applyBtn.disabled = true;
        const res = await Cart.applyCoupon(code);
        if (res.error) {
          couponMsg = res.error;
          couponSuccess = '';
        } else {
          couponMsg = '';
          couponSuccess = res.message || `Coupon ${res.code} applied.`;
          toast('Coupon applied');
        }
        $('#checkout-summary', root).innerHTML = renderSummaryBlock();
        bindCouponControls();
      };
    }
    if (removeBtn) {
      removeBtn.onclick = () => {
        Cart.clearCoupon();
        couponMsg = '';
        couponSuccess = '';
        $('#checkout-summary', root).innerHTML = renderSummaryBlock();
        bindCouponControls();
      };
    }
  };
  bindCouponControls();

  $('#checkout-form', root).addEventListener('submit', async e => {
    e.preventDefault();
    const d = validate(e.target);
    if (!d) return;

    const btn = $('#place-order-btn', root);
    const errEl = $('#order-error', root);
    btn.disabled = true;
    errEl.textContent = '';

    const activeCoupon = Cart._couponResult?.code || DB.get('coupon', '');

    try {
      const res = await OrderAPI.create(
        {
          shippingAddress: {
            fullName: d.name,
            email: d.email,
            phone: d.phone,
            address: d.address,
            city: d.city,
            state: d.state,
            pincode: d.pincode,
          },
          paymentMethod: d.payment || 'COD',
          couponCode: activeCoupon || undefined,
        },
        idempotencyKey
      );

      const order = res.order;
      Cart.clearCoupon();
      await Cart.sync().catch(() => {});

      root.innerHTML = `<div class="empty"><h1>Thank you, ${esc(order.shippingAddress.fullName)}!</h1>
        <p>Your order <strong>${esc(order.orderNumber)}</strong> for <strong>${money(order.totalAmount)}</strong> has been placed.</p>
        <p class="hint">Status: ${esc(order.orderStatus)} · Payment: ${esc(order.paymentMethod)} (${esc(order.paymentStatus)})</p>
        ${order.couponCode ? `<p class="hint">Coupon ${esc(order.couponCode)} applied (− ${money(order.discountAmount)})</p>` : ''}
        <a class="btn" href="orders.html">View my orders</a> <a class="btn ghost" href="shop.html">Keep shopping</a></div>`;
      scrollTo(0, 0);
    } catch (err) {
      errEl.textContent = err.message;
      btn.disabled = false;
    }
  });
};

Pages.orders = async root => {
  if (!Auth.current()) {
    root.innerHTML = `<h1>My Orders</h1><div class="empty"><p>Please log in to view your order history.</p><a class="btn" href="login.html?next=orders.html">Log in</a></div>`;
    return;
  }

  const load = async () => {
    root.innerHTML = `<h1>My Orders</h1><div class="empty"><p class="hint">Loading your orders…</p></div>`;
    try {
      const data = await OrderAPI.myOrders({ limit: 50 });
      const list = data.orders || [];
      root.innerHTML = `<h1>My Orders</h1>${
        list.length
          ? list.map(o => orderHTML(o, { showCancel: true })).join('')
          : '<div class="empty"><p>No orders yet.</p><a class="btn" href="shop.html">Start shopping</a></div>'
      }`;
    } catch (err) {
      root.innerHTML = `<h1>My Orders</h1><div class="empty"><p class="error">${esc(err.message)}</p><button class="btn" id="retry-orders">Try again</button></div>`;
      $('#retry-orders', root).onclick = load;
    }
  };

  root.addEventListener('click', async e => {
    const id = e.target.dataset.cancelOrder;
    if (!id) return;
    if (!confirm('Cancel this order? Stock will be restored automatically.')) return;
    e.target.disabled = true;
    try {
      await OrderAPI.cancel(id, 'Cancelled by customer');
      toast('Order cancelled');
      await load();
    } catch (err) {
      e.target.disabled = false;
      toast(err.message);
    }
  });

  await load();
};

Pages.account = async root => {
  if (!Auth.current()) {
    root.innerHTML = `<div class="empty"><h1>Your account</h1><p>Log in to see your profile, orders and addresses.</p>
      <a class="btn" href="login.html">Log in</a> <a class="btn ghost" href="register.html">Register</a></div>`;
    return;
  }

  let u = Auth.current();
  let list = [];
  try {
    const [refreshed, orderRes] = await Promise.all([
      Auth.refresh(),
      OrderAPI.myOrders({ limit: 3 }).catch(() => ({ orders: [] })),
    ]);
    if (refreshed) u = refreshed;
    list = orderRes.orders || [];
  } catch {
    /* Keep cached profile */
  }

  if (!u) {
    root.innerHTML = `<div class="empty"><h1>Session expired</h1><a class="btn" href="login.html">Log in</a></div>`;
    return;
  }

  const addresses = Array.isArray(u.addresses) ? u.addresses : [];
  root.innerHTML = `<h1>Hello, ${esc(u.name)}</h1><div class="split">
    <div><h2>Order history</h2>${list.length ? list.map(o => orderHTML(o)).join('') : '<p>No orders yet.</p>'}<a class="link" href="orders.html">All orders →</a></div>
    <aside><div class="card"><h2>Profile</h2><p>${esc(u.name)}<br>${esc(u.email)}<br>${esc(u.phone || '')}</p><button class="btn ghost" id="logout">Log out</button></div>
      <div class="card"><h2>Saved addresses</h2>${addresses.map((a, i) => `<p>${esc(a.address)}, ${esc(a.city)}, ${esc(a.state)} ${esc(a.pincode)} <button class="link" data-del="${i}">Remove</button></p>`).join('') || '<p>None yet.</p>'}
        <form id="addr-form" novalidate>${field('address', 'Address')}${field('city', 'City')}${field('state', 'State')}${field('pincode', 'Pincode')}<p class="error" id="addr-err"></p><button class="btn">Save address</button></form></div></aside></div>`;

  $('#logout', root).onclick = async () => { await Auth.logout(); location.href = 'index.html'; };
  $('#addr-form', root).onsubmit = async e => {
    e.preventDefault();
    const d = validate(e.target);
    if (!d) return;
    try {
      await Auth.updateProfile({ addresses: [...addresses, d] });
      toast('Address saved');
      Pages.account(root);
    } catch (err) {
      $('#addr-err', root).textContent = err.message;
    }
  };
  $$('[data-del]', root).forEach(b => b.onclick = async () => {
    const next = addresses.filter((_, idx) => idx !== Number(b.dataset.del));
    try {
      await Auth.updateProfile({ addresses: next });
      toast('Address removed');
      Pages.account(root);
    } catch (err) {
      toast(err.message);
    }
  });
};

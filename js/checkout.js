/* Checkout, account and order history */
const PAYMENTS = ['Cash on Delivery', 'UPI (demo)', 'Card (demo)'];

Pages.checkout = root => {
  const t = Cart.totals();
  if (!t.items.length) {
    root.innerHTML = `<div class="empty"><h1>Nothing to check out</h1><a class="btn" href="shop.html">Go to shop</a></div>`;
    return;
  }
  const u = Auth.current() || {};
  const a = u.addresses?.[0] || {};
  root.innerHTML = `<h1>Checkout</h1><p class="notice">Demo store: no real payment is taken and nothing is shipped.</p>
  <form class="split" novalidate>
    <div class="card"><h2>Delivery details</h2>
      ${field('name', 'Full name', 'text', 'required', u.name)}
      ${field('email', 'Email', 'email', 'required', u.email)}
      ${field('phone', 'Phone number', 'tel', 'required', u.phone)}
      <label>Address<textarea name="address" rows="3" required>${esc(a.address)}</textarea></label>
      ${field('city', 'City', 'text', 'required', a.city)}
      ${field('state', 'State', 'text', 'required', a.state)}
      ${field('pincode', 'Pincode', 'text', 'required inputmode="numeric"', a.pincode)}
    </div>
    <aside class="card"><h2>Order summary</h2>
      ${t.items.map(i => `<p class="row"><span>${esc(i.name)} (${esc(i.size)}) × ${i.qty}</span><span>${money(i.price * i.qty)}</span></p>`).join('')}
      ${summaryHTML(t)}
      <fieldset><legend>Payment method</legend>${PAYMENTS.map((p, i) => `<label class="check"><input type="radio" name="payment" value="${p}" ${i ? '' : 'checked'}> ${p}</label>`).join('')}</fieldset>
      <button class="btn block">Place order</button></aside>
  </form>`;
  $('form', root).addEventListener('submit', e => {
    e.preventDefault();
    const d = validate(e.target);
    if (!d) return;
    const now = Cart.totals();
    if (!now.items.length) return location.reload();
    const { payment, ...customer } = d;
    customer.email = customer.email.toLowerCase();
    const order = {
      id: 'MB' + Date.now().toString().slice(-8), date: isoDate(0), status: 'Placed', customer, payment,
      userEmail: Auth.current()?.email || null,
      items: now.items.map(({ id, name, image, size, color, qty, price }) => ({ id, name, image, size, color, qty, price })),
      subtotal: now.subtotal, discount: now.discount, shipping: now.shipping, total: now.total
    };
    Orders.add(order);
    Products.adjustStock(order.items, -1);
    const user = Auth.current();
    if (user) {
      const { address, city, state, pincode } = customer;
      if (!user.addresses.some(x => x.address === address && x.pincode === pincode)) {
        user.addresses.unshift({ address, city, state, pincode });
        Auth.update(user);
      }
    }
    DB.set('coupon', '');
    Cart.save([]);
    DB.set('lastOrder', order.id);
    root.innerHTML = `<div class="empty"><h1>Thank you, ${esc(customer.name)}!</h1>
      <p>Your demo order <strong>${order.id}</strong> for ${money(order.total)} has been placed.</p>
      <a class="btn" href="orders.html">View my orders</a> <a class="btn ghost" href="shop.html">Keep shopping</a></div>`;
    scrollTo(0, 0);
  });
};

function myOrders() {
  const u = Auth.current();
  const last = DB.get('lastOrder', '');
  return Orders.all().filter(o => u ? o.userEmail === u.email : o.id === last);
}

const orderHTML = o => `<article class="card order">
  <header class="row"><h3>${esc(o.id)}</h3><span class="badge ${esc(o.status)}">${esc(o.status)}</span></header>
  <p>${esc(o.date)} · ${esc(o.payment)} · <strong>${money(o.total)}</strong></p>
  ${o.items.map(i => `<div class="row mini"><img src="${src(i.image)}" alt=""><span>${esc(i.name)} · ${esc(i.size)} · ${esc(i.color)} × ${i.qty}</span></div>`).join('')}
</article>`;

Pages.orders = root => {
  const list = myOrders();
  root.innerHTML = `<h1>My Orders</h1>${Auth.current() ? '' : '<p class="notice">Log in to see your order history. Guests see only their latest order on this device.</p>'}
    ${list.length ? list.map(orderHTML).join('') : '<div class="empty"><p>No orders yet.</p><a class="btn" href="shop.html">Start shopping</a></div>'}`;
};

Pages.account = root => {
  const u = Auth.current();
  if (!u) {
    root.innerHTML = `<div class="empty"><h1>Your account</h1><p>Log in to see your profile, orders and addresses.</p>
      <a class="btn" href="login.html">Log in</a> <a class="btn ghost" href="register.html">Register</a></div>`;
    return;
  }
  const list = myOrders();
  root.innerHTML = `<h1>Hello, ${esc(u.name)}</h1><div class="split">
    <div><h2>Order history</h2>${list.length ? list.slice(0, 3).map(orderHTML).join('') : '<p>No orders yet.</p>'}<a class="link" href="orders.html">All orders →</a></div>
    <aside><div class="card"><h2>Profile</h2><p>${esc(u.name)}<br>${esc(u.email)}<br>${esc(u.phone)}</p><button class="btn ghost" id="logout">Log out</button></div>
      <div class="card"><h2>Saved addresses</h2>${u.addresses.map((a, i) => `<p>${esc(a.address)}, ${esc(a.city)}, ${esc(a.state)} ${esc(a.pincode)} <button class="link" data-del="${i}">Remove</button></p>`).join('') || '<p>None yet.</p>'}
        <form novalidate>${field('address', 'Address')}${field('city', 'City')}${field('state', 'State')}${field('pincode', 'Pincode')}<button class="btn">Save address</button></form></div></aside></div>`;
  $('#logout', root).onclick = () => { Auth.logout(); location.href = 'index.html'; };
  $('form', root).onsubmit = e => {
    e.preventDefault();
    const d = validate(e.target);
    if (!d) return;
    u.addresses.push(d);
    Auth.update(u);
    Pages.account(root);
  };
  $$('[data-del]', root).forEach(b => b.onclick = () => {
    u.addresses.splice(b.dataset.del, 1);
    Auth.update(u);
    Pages.account(root);
  });
};

/* Shared header/footer, product cards and storefront pages */
const NAV = [
  ['Home', 'index.html'], ['Shop', 'shop.html'], ['New Arrivals', 'shop.html?sort=new'],
  ['Ethnic Wear', 'shop.html?category=Ethnic%20Wear'], ['Western Wear', 'shop.html?category=Western%20Wear'], ['Contact', 'contact.html']
];

function renderChrome() {
  $('#header').innerHTML = `
    <div class="announce">Free delivery above ₹999 · Use WELCOME10 for 10% off</div>
    <div class="nav wrap">
      <button class="icon menu-btn" aria-label="Menu" aria-expanded="false"><i class="fa-solid fa-bars"></i></button>
      <a class="logo" href="index.html"><img src="images/logo/logo.svg" alt="">MAA BETI</a>
      <nav aria-label="Main">${NAV.map(([t, h]) => `<a href="${h}">${t}</a>`).join('')}</nav>
      <div class="icons">
        <button class="icon search-btn" aria-label="Search"><i class="fa-solid fa-magnifying-glass"></i></button>
        <a class="icon" href="account.html" aria-label="Account"><i class="fa-regular fa-user"></i></a>
        <a class="icon" href="wishlist.html" aria-label="Wishlist"><i class="fa-regular fa-heart"></i><b id="wish-count"></b></a>
        <a class="icon" href="cart.html" aria-label="Cart"><i class="fa-solid fa-bag-shopping"></i><b id="cart-count"></b></a>
      </div>
    </div>
    <form class="search-bar wrap" action="shop.html" hidden><input name="q" type="search" placeholder="Search kurtis, dresses, lehengas…" aria-label="Search products" required><button class="btn">Search</button></form>`;
  $('#footer').innerHTML = `
    <div class="wrap footer-grid">
      <div><h3>MAA BETI</h3><p>Fashion Made With Love.</p></div>
      <div><h4>Shop</h4>${NAV.slice(1, 5).map(([t, h]) => `<a href="${h}">${t}</a>`).join('')}</div>
      <div><h4>Help</h4><a href="contact.html">Contact and FAQs</a><a href="orders.html">Track orders</a><a href="account.html">My account</a></div>
      <div><h4>Store</h4><a href="admin/dashboard.html">Admin demo</a></div>
    </div><p class="copy">© ${new Date().getFullYear()} MAA BETI. Demo store.</p>`;
  const menu = $('.menu-btn');
  menu.onclick = () => menu.setAttribute('aria-expanded', $('.nav nav').classList.toggle('open'));
  $('.search-btn').onclick = () => {
    const bar = $('.search-bar');
    bar.hidden = !bar.hidden;
    if (!bar.hidden) $('input', bar).focus();
  };
  updateCounts();
}

function updateCounts() {
  if (!$('#cart-count')) return;
  $('#cart-count').textContent = Cart.count() || '';
  $('#wish-count').textContent = Wishlist.ids().length || '';
}
document.addEventListener('mb:change', updateCounts);

const offPercent = p => Math.round((1 - p.discountPrice / p.price) * 100);
const priceHTML = p => `<p class="price"><strong>${money(p.discountPrice)}</strong>${offPercent(p) > 0 ? ` <s>${money(p.price)}</s> <em>${offPercent(p)}% off</em>` : ''}</p>`;

const card = p => `<article class="product">
  <a href="product.html?id=${esc(p.id)}"><img src="${src(p.image)}" alt="${esc(p.name)}" loading="lazy"></a>
  <button class="heart${Wishlist.has(p.id) ? ' on' : ''}" data-wish="${esc(p.id)}" aria-label="Toggle wishlist"><i class="fa-solid fa-heart"></i></button>
  <small>${esc(p.category)} · ★ ${p.rating}</small>
  <h3><a href="product.html?id=${esc(p.id)}">${esc(p.name)}</a></h3>${priceHTML(p)}
  ${Products.totalStock(p) ? '' : '<p class="error">Sold out</p>'}
</article>`;

document.addEventListener('click', e => {
  const b = e.target.closest('[data-wish]');
  if (b) b.classList.toggle('on', Wishlist.toggle(b.dataset.wish));
});

const section = (title, list, link) => `<section class="wrap"><h2 class="center">${title}</h2><div class="grid">${list.map(card).join('')}</div>${link ? `<p class="center"><a class="link" href="${link}">View all →</a></p>` : ''}</section>`;

Pages.home = root => {
  const all = Products.all();
  const cats = [['Ethnic Wear', 'ethnic'], ['Western Wear', 'western'], ['Kurtis', 'kurtis'], ['Dresses', 'dresses'], ['Co-ord Sets', 'coords'], ['Festive Wear', 'festive']];
  root.innerHTML = `
  <section class="hero"><div class="wrap hero-in">
    <div><p class="eyebrow">Fashion Made With Love.</p><h1>Elegance in Every Thread</h1><p>Discover fashion that celebrates you.</p><a class="btn" href="shop.html">Shop Now</a></div>
    <img src="images/banner/hero.svg" alt="Illustration of a kurti, an anarkali and a dress"></div></section>
  <section class="wrap"><h2 class="center">Shop by Category</h2><div class="cats">${cats.map(([n, f]) =>
    `<a href="shop.html?category=${encodeURIComponent(n)}"><img src="images/categories/${f}.svg" alt=""><span>${n}</span></a>`).join('')}</div></section>
  ${section('New Arrivals', [...all].sort((a, b) => b.createdAt - a.createdAt).slice(0, 4), 'shop.html?sort=new')}
  ${section('Best Sellers', [...all].sort((a, b) => b.popularity - a.popularity).slice(0, 4), 'shop.html?sort=popular')}
  <section class="wrap promo"><div><p class="eyebrow">The Festive Edit</p><h2>Celebrate in colour</h2><p>Lehengas and festive pieces for every occasion.</p><a class="btn" href="shop.html?category=Festive%20Wear">Shop festive</a></div><img src="images/banner/promo.svg" alt="Illustration of festive outfits"></section>
  <section class="wrap"><h2 class="center">Why Shop With Us</h2><div class="three">
    ${[['fa-truck', 'Free delivery', 'On orders above ₹999.'], ['fa-rotate-left', 'Easy exchange', '7-day size exchange.'], ['fa-tags', 'Fair prices', 'Style that fits your budget.']].map(([i, h, p]) => `<div class="card center"><i class="fa-solid ${i}"></i><h3>${h}</h3><p>${p}</p></div>`).join('')}</div></section>
  <section class="wrap"><h2 class="center">What Customers Say</h2><p class="center hint">Sample reviews for the demo</p><div class="three">
    ${[['Sneha', 'The kurti fabric is soft and the fit is spot on.'], ['Farah', 'Loved the anarkali. It looked lovely at my cousin’s function.'], ['Meera', 'Good value and the colour matched what I saw.']].map(([n, q]) => `<blockquote class="card">★★★★★<p>${q}</p><cite>${n}</cite></blockquote>`).join('')}</div></section>
  <section class="newsletter"><div class="wrap center"><h2>Join the MAA BETI circle</h2><p>New arrivals and offers in your inbox.</p>
    <form class="inline" novalidate><label><input name="email" type="email" required placeholder="Your email" aria-label="Your email"></label><button class="btn">Subscribe</button></form></div></section>`;
  $('.newsletter form', root).onsubmit = e => {
    e.preventDefault();
    const d = validate(e.target);
    if (!d) return;
    DB.set('subscribers', [...new Set([...DB.get('subscribers', []), d.email])]);
    e.target.reset();
    toast('Subscribed (demo)');
  };
};

Pages.shop = root => {
  const all = Products.all();
  const boxes = (name, values) => values.map(v => `<label class="check"><input type="checkbox" name="${name}" value="${esc(v)}"> ${esc(v)}</label>`).join('');
  root.innerHTML = `<h1>Shop</h1><div class="shop">
    <details class="filters card" open><summary>Filters</summary><form id="filters">
      <label>Search<input name="q" type="search" value="${esc(param('q') || '')}"></label>
      <fieldset><legend>Category</legend>${boxes('category', Products.categories())}</fieldset>
      <fieldset><legend>Price</legend>${[['', 'All'], ['0-999', 'Under ₹1,000'], ['1000-1999', '₹1,000 – ₹1,999'], ['2000-2999', '₹2,000 – ₹2,999'], ['3000-9999999', '₹3,000 and above']].map(([v, t], i) => `<label class="check"><input type="radio" name="price" value="${v}" ${i ? '' : 'checked'}> ${t}</label>`).join('')}</fieldset>
      <fieldset><legend>Size</legend>${boxes('size', SIZES)}</fieldset>
      <fieldset><legend>Colour</legend>${boxes('color', COLORS)}</fieldset>
      <button type="button" class="btn ghost block" id="clear">Clear filters</button></form></details>
    <div><div class="row toolbar"><span id="count" aria-live="polite"></span>
      <select id="sort" aria-label="Sort"><option value="popular">Most popular</option><option value="new">Newest</option><option value="low">Price: low to high</option><option value="high">Price: high to low</option></select></div>
      <div class="grid" id="grid"></div></div></div>`;
  if (matchMedia('(max-width: 800px)').matches) $('.filters').open = false;
  const form = $('#filters'), sort = $('#sort');
  const cat = param('category');
  $$('[name=category]', form).forEach(c => c.checked = c.value === cat);
  if (['popular', 'new', 'low', 'high'].includes(param('sort'))) sort.value = param('sort');
  const draw = () => {
    const f = new FormData(form);
    const q = f.get('q').trim().toLowerCase();
    const cats = f.getAll('category'), sizes = f.getAll('size'), colors = f.getAll('color');
    const [min, max] = (f.get('price') || '0-9999999').split('-').map(Number);
    const list = all.filter(p =>
      (!q || `${p.name} ${p.category} ${p.description} ${p.colors.join(' ')}`.toLowerCase().includes(q)) &&
      (!cats.length || cats.includes(p.category)) &&
      p.discountPrice >= min && p.discountPrice <= max &&
      (!sizes.length || sizes.some(s => p.stock[s] > 0)) &&
      (!colors.length || colors.some(c => p.colors.includes(c))));
    const by = { popular: (a, b) => b.popularity - a.popularity, new: (a, b) => b.createdAt - a.createdAt, low: (a, b) => a.discountPrice - b.discountPrice, high: (a, b) => b.discountPrice - a.discountPrice };
    list.sort(by[sort.value]);
    $('#count').textContent = `${list.length} product${list.length === 1 ? '' : 's'}`;
    $('#grid').innerHTML = list.map(card).join('') || '<p class="empty">No products match these filters.</p>';
  };
  form.addEventListener('input', draw);
  form.addEventListener('submit', e => e.preventDefault());
  sort.onchange = draw;
  $('#clear').onclick = () => {
    form.reset();
    form.q.value = '';
    $$('[name=category]', form).forEach(c => c.checked = false);
    history.replaceState(null, '', 'shop.html');
    draw();
  };
  draw();
};

Pages.product = root => {
  const p = Products.byId(param('id') || 'P01');
  if (!p) {
    root.innerHTML = '<div class="empty"><h1>Product not found</h1><a class="btn" href="shop.html">Back to shop</a></div>';
    return;
  }
  document.title = `${p.name} | MAA BETI`;
  const soldOut = !Products.totalStock(p);
  const chips = (name, values, disabled = () => false) => values.map(v => `<label class="chip"><input type="radio" name="${name}" value="${esc(v)}" ${disabled(v) ? 'disabled' : ''}><span>${esc(v)}</span></label>`).join('');
  root.innerHTML = `<div class="detail">
    <div><img id="main-img" src="${src(p.images[0])}" alt="${esc(p.name)}"><div class="thumbs">${p.images.map((im, i) => `<button data-img="${src(im)}" aria-label="Image ${i + 1}"><img src="${src(im)}" alt=""></button>`).join('')}</div></div>
    <div><small>${esc(p.category)} · ★ ${p.rating}</small><h1>${esc(p.name)}</h1>${priceHTML(p)}<p>${esc(p.description)}</p>
      <form id="buy"><fieldset><legend>Size</legend>${chips('size', p.sizes, s => !p.stock[s])}</fieldset>
        <fieldset><legend>Colour</legend>${chips('color', p.colors)}</fieldset>
        <label>Quantity<span class="qty"><button type="button" data-step="-1" aria-label="Decrease">−</button><input name="qty" value="1" readonly><button type="button" data-step="1" aria-label="Increase">+</button></span></label>
        <p class="error" id="msg">${soldOut ? 'Sold out' : ''}</p>
        <div class="actions"><button class="btn" ${soldOut ? 'disabled' : ''}>Add to Cart</button><button type="button" class="btn dark" id="now" ${soldOut ? 'disabled' : ''}>Buy Now</button>
        <button type="button" class="btn ghost" data-wish="${esc(p.id)}">♡ Wishlist</button></div></form></div></div>
    ${section('You may also like', Products.all().filter(x => x.id !== p.id).sort((a, b) => (b.category === p.category) - (a.category === p.category)).slice(0, 4))}`;
  const form = $('#buy');
  const add = () => {
    const size = form.elements.size.value, color = form.elements.color.value;
    if (!size || !color) { $('#msg').textContent = 'Please choose a size and colour.'; return false; }
    $('#msg').textContent = '';
    return Cart.add(p.id, size, color, Number(form.elements.qty.value));
  };
  form.onsubmit = e => { e.preventDefault(); add(); };
  $('#now').onclick = () => { if (add()) location.href = 'checkout.html'; };
  $$('[data-step]', form).forEach(b => b.onclick = () => {
    const max = p.stock[form.elements.size.value] || 10;
    form.elements.qty.value = Math.min(max, Math.max(1, Number(form.elements.qty.value) + Number(b.dataset.step)));
  });
  form.addEventListener('change', e => { if (e.target.name === 'size') form.elements.qty.value = 1; });
  $$('[data-img]').forEach(b => b.onclick = () => $('#main-img').src = b.dataset.img);
};

Pages.contact = root => {
  root.innerHTML = `<h1>Contact Us</h1><div class="split">
    <form class="card" novalidate><h2>Send a message</h2>${field('name', 'Name')}${field('email', 'Email', 'email')}
      <label>Message<textarea name="message" rows="5" required minlength="10"></textarea></label><button class="btn">Send message</button></form>
    <aside class="card"><h2>Visit or write</h2><p class="hint">Placeholder details: replace before launch.</p>
      <p>Email: hello@maabeti.example<br>Phone: +91 90000 00000<br>Hours: Mon–Sat, 10am–7pm<br>Maharashtra, India</p>
      <p class="social"><a href="https://www.instagram.com/" target="_blank" rel="noopener" aria-label="Instagram"><i class="fa-brands fa-instagram"></i></a>
      <a href="https://www.facebook.com/" target="_blank" rel="noopener" aria-label="Facebook"><i class="fa-brands fa-facebook"></i></a>
      <a href="https://www.pinterest.com/" target="_blank" rel="noopener" aria-label="Pinterest"><i class="fa-brands fa-pinterest"></i></a></p></aside></div>
    <section><h2>FAQs</h2>${[['How long does delivery take?', 'Typically 4 to 7 working days within India (demo policy).'], ['Can I exchange a size?', 'Yes, within 7 days of delivery for unworn items.'], ['Is online payment real?', 'No. This demo does not process any payment.'], ['How do I track an order?', 'Open My Orders to see its current status.']].map(([q, a]) => `<details class="card"><summary>${q}</summary><p>${a}</p></details>`).join('')}</section>`;
  $('form', root).onsubmit = e => {
    e.preventDefault();
    const d = validate(e.target);
    if (!d) return;
    DB.set('messages', [...DB.get('messages', []), d]);
    e.target.reset();
    toast('Message saved (demo: not actually sent)');
  };
};

/* Boot (admin pages use admin.js instead) */
if ($('#header')) {
  renderChrome();
  Pages[document.body.dataset.page]?.($('#app'));
}

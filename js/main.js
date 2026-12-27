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
      <div><h4>Store</h4><a href="admin/dashboard.html">Admin dashboard</a></div>
    </div><p class="copy">© ${new Date().getFullYear()} MAA BETI.</p>`;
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
  $$('[data-wish]').forEach(btn => {
    btn.classList.toggle('on', Wishlist.has(btn.dataset.wish));
  });
}
document.addEventListener('mb:change', updateCounts);

const effectivePrice = p => (p.discountPrice !== null && p.discountPrice !== undefined ? p.discountPrice : p.price);
const offPercent = p => {
  const eff = effectivePrice(p);
  if (!p.price || eff >= p.price) return 0;
  return Math.round((1 - eff / p.price) * 100);
};
const priceHTML = p => `<p class="price"><strong>${money(effectivePrice(p))}</strong>${offPercent(p) > 0 ? ` <s>${money(p.price)}</s> <em>${offPercent(p)}% off</em>` : ''}</p>`;

const card = p => `<article class="product">
  <a href="product.html?id=${esc(p.id)}"><img src="${src(p.image)}" alt="${esc(p.name)}" loading="lazy"></a>
  <button class="heart${Wishlist.has(p.id) ? ' on' : ''}" data-wish="${esc(p.id)}" aria-label="Toggle wishlist"><i class="fa-solid fa-heart"></i></button>
  <small>${esc(p.category)} · ★ ${p.rating || 0}${p.featured ? ' · Featured' : ''}</small>
  <h3><a href="product.html?id=${esc(p.id)}">${esc(p.name)}</a></h3>${priceHTML(p)}
  ${Products.totalStock(p) ? '' : '<p class="error">Sold out</p>'}
</article>`;

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-wish]');
  if (!b) return;
  b.disabled = true;
  const on = await Wishlist.toggle(b.dataset.wish);
  b.classList.toggle('on', on);
  b.disabled = false;
});

const section = (title, list, link) => list.length
  ? `<section class="wrap"><h2 class="center">${title}</h2><div class="grid">${list.map(card).join('')}</div>${link ? `<p class="center"><a class="link" href="${link}">View all →</a></p>` : ''}</section>`
  : '';

Pages.home = async root => {
  root.innerHTML = `<section class="wrap center"><p class="hint">Loading collection…</p></section>`;
  let categories = [];
  let newArrivals = [];
  let featured = [];
  let popular = [];

  try {
    const [cats, newList, featList, popRes] = await Promise.all([
      CategoryAPI.list(),
      ProductAPI.newArrivals(4),
      ProductAPI.featured(4),
      ProductAPI.list({ sort: 'popular', limit: 4 }),
    ]);
    categories = cats;
    newArrivals = newList;
    featured = featList;
    popular = popRes.products;
    // Merge fetched products into local cache without firing redundant full-catalog API calls
    [...newArrivals, ...featured, ...popular].forEach((item) => Products.upsert(item));
    if (categories.length) Products.saveCategories(categories.map((c) => c.name));
  } catch (err) {
    const all = Products.all();
    categories = [['Ethnic Wear', 'ethnic'], ['Western Wear', 'western'], ['Kurtis', 'kurtis'], ['Dresses', 'dresses'], ['Co-ord Sets', 'coords'], ['Festive Wear', 'festive']]
      .map(([name, file]) => ({ name, image: `images/categories/${file}.svg` }));
    newArrivals = [...all].sort((a, b) => b.createdAt - a.createdAt).slice(0, 4);
    popular = [...all].sort((a, b) => b.popularity - a.popularity).slice(0, 4);
    toast(err.message);
  }

  const fallbackCatImg = {
    'Ethnic Wear': 'images/categories/ethnic.svg',
    'Western Wear': 'images/categories/western.svg',
    'Kurtis': 'images/categories/kurtis.svg',
    'Dresses': 'images/categories/dresses.svg',
    'Co-ord Sets': 'images/categories/coords.svg',
    'Festive Wear': 'images/categories/festive.svg',
  };

  root.innerHTML = `
  <section class="hero"><div class="wrap hero-in">
    <div><p class="eyebrow">Fashion Made With Love.</p><h1>Elegance in Every Thread</h1><p>Discover fashion that celebrates you.</p><a class="btn" href="shop.html">Shop Now</a></div>
    <img src="images/banner/hero.svg" alt="Illustration of a kurti, an anarkali and a dress"></div></section>
  <section class="wrap"><h2 class="center">Shop by Category</h2><div class="cats">${categories.map(c =>
    `<a href="shop.html?category=${encodeURIComponent(c.name)}"><img src="${src(c.image || fallbackCatImg[c.name] || 'images/categories/ethnic.svg')}" alt=""><span>${esc(c.name)}</span></a>`).join('')}</div></section>
  ${section('Featured Collection', featured, 'shop.html?featured=true')}
  ${section('New Arrivals', newArrivals, 'shop.html?sort=new')}
  ${section('Best Sellers', popular, 'shop.html?sort=popular')}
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

Pages.shop = async root => {
  let categoryNames = Products.categories();
  try {
    const cats = await CategoryAPI.list();
    if (cats.length) {
      categoryNames = cats.map(c => c.name);
      Products.saveCategories(categoryNames);
    }
  } catch {
    /* keep cached categories if offline */
  }

  const boxes = (name, values) => values.map(v => `<label class="check"><input type="checkbox" name="${name}" value="${esc(v)}"> ${esc(v)}</label>`).join('');
  root.innerHTML = `<h1>Shop</h1><div class="shop">
    <details class="filters card" open><summary>Filters</summary><form id="filters">
      <label>Search<input name="q" type="search" value="${esc(param('q') || '')}"></label>
      <fieldset><legend>Category</legend>${boxes('category', categoryNames)}</fieldset>
      <fieldset><legend>Price</legend>${[['', 'All'], ['0-999', 'Under ₹1,000'], ['1000-1999', '₹1,000 – ₹1,999'], ['2000-2999', '₹2,000 – ₹2,999'], ['3000-9999999', '₹3,000 and above']].map(([v, t], i) => `<label class="check"><input type="radio" name="price" value="${v}" ${i ? '' : 'checked'}> ${t}</label>`).join('')}</fieldset>
      <fieldset><legend>Size</legend>${boxes('size', SIZES)}</fieldset>
      <fieldset><legend>Colour</legend>${boxes('color', COLORS)}</fieldset>
      <label class="check"><input type="checkbox" name="featured" value="true" ${param('featured') === 'true' ? 'checked' : ''}> Featured only</label>
      <button type="button" class="btn ghost block" id="clear">Clear filters</button></form></details>
    <div><div class="row toolbar"><span id="count" aria-live="polite">Loading…</span>
      <select id="sort" aria-label="Sort"><option value="popular">Most popular</option><option value="new">Newest</option><option value="low">Price: low to high</option><option value="high">Price: high to low</option><option value="rating">Top rated</option></select></div>
      <div class="grid" id="grid"></div></div></div>`;
  if (matchMedia('(max-width: 800px)').matches) $('.filters').open = false;

  const form = $('#filters'), sort = $('#sort');
  const cat = param('category');
  $$('[name=category]', form).forEach(c => c.checked = c.value === cat);
  if (['popular', 'new', 'low', 'high', 'rating'].includes(param('sort'))) sort.value = param('sort');

  let requestSeq = 0;
  const draw = async () => {
    const seq = ++requestSeq;
    const f = new FormData(form);
    const q = (f.get('q') || '').trim();
    const cats = f.getAll('category');
    const sizes = f.getAll('size');
    const colors = f.getAll('color');
    const priceRange = f.get('price') || '';
    const [minPrice, maxPrice] = priceRange ? priceRange.split('-') : ['', ''];
    const featured = f.get('featured') === 'true' ? 'true' : '';

    $('#count').textContent = 'Loading…';

    try {
      const res = await ProductAPI.list({
        q,
        category: cats.join(','),
        minPrice,
        maxPrice,
        size: sizes.join(','),
        color: colors.join(','),
        featured,
        sort: sort.value,
        limit: 100,
      });
      if (seq !== requestSeq) return;
      const list = res.products || [];
      if (!q && !cats.length && !sizes.length && !colors.length && !priceRange && !featured) {
        Products.save(list);
      }
      $('#count').textContent = `${list.length} product${list.length === 1 ? '' : 's'}`;
      $('#grid').innerHTML = list.map(card).join('') || '<p class="empty">No products match these filters.</p>';
    } catch (err) {
      if (seq !== requestSeq) return;
      $('#count').textContent = 'Could not load products';
      $('#grid').innerHTML = `<p class="empty error">${esc(err.message)}</p>`;
    }
  };

  let debounceTimer;
  form.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(draw, 180);
  });
  form.addEventListener('submit', e => { e.preventDefault(); draw(); });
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

Pages.product = async root => {
  const id = param('id');
  root.innerHTML = `<div class="empty"><p class="hint">Loading product…</p></div>`;

  let p = null;
  let related = [];

  try {
    if (!id) {
      const first = await ProductAPI.list({ limit: 1 });
      p = first.products[0] || null;
    } else {
      p = await ProductAPI.byId(id);
    }
    if (p) {
      Products.upsert(p);
      const rel = await ProductAPI.list({ category: p.category, limit: 5 });
      related = (rel.products || []).filter(x => x.id !== p.id).slice(0, 4);
    }
  } catch (err) {
    if (err.status === 404 || err.status === 400) {
      p = null;
    } else {
      p = Products.byId(id) || null;
      if (!p) {
        root.innerHTML = `<div class="empty"><h1>Unable to load product</h1><p class="error">${esc(err.message)}</p><a class="btn" href="shop.html">Back to shop</a></div>`;
        return;
      }
      toast(err.message);
    }
  }

  if (!p) {
    root.innerHTML = '<div class="empty"><h1>Product not found</h1><a class="btn" href="shop.html">Back to shop</a></div>';
    return;
  }

  document.title = `${p.name} | MAA BETI`;
  const soldOut = !Products.totalStock(p);
  const chips = (name, values, disabled = () => false) => values.map(v => `<label class="chip"><input type="radio" name="${name}" value="${esc(v)}" ${disabled(v) ? 'disabled' : ''}><span>${esc(v)}</span></label>`).join('');

  root.innerHTML = `<div class="detail">
    <div><img id="main-img" src="${src(p.images[0])}" alt="${esc(p.name)}"><div class="thumbs">${p.images.map((im, i) => `<button data-img="${src(im)}" aria-label="Image ${i + 1}"><img src="${src(im)}" alt=""></button>`).join('')}</div></div>
    <div><small id="product-meta">${esc(p.category)} · ★ ${p.rating || 0}${p.numReviews ? ` (${p.numReviews} review${p.numReviews === 1 ? '' : 's'})` : ''}${p.featured ? ' · Featured' : ''}</small><h1>${esc(p.name)}</h1>${priceHTML(p)}<p>${esc(p.description)}</p>
      <form id="buy"><fieldset><legend>Size</legend>${chips('size', p.sizes, s => !p.stock[s])}</fieldset>
        <fieldset><legend>Colour</legend>${chips('color', p.colors)}</fieldset>
        <p class="hint" id="stock-info"></p>
        <label>Quantity<span class="qty"><button type="button" data-step="-1" aria-label="Decrease">−</button><input name="qty" value="1" readonly><button type="button" data-step="1" aria-label="Increase">+</button></span></label>
        <p class="error" id="msg">${soldOut ? 'Sold out' : ''}</p>
        <div class="actions"><button class="btn" ${soldOut ? 'disabled' : ''}>Add to Cart</button><button type="button" class="btn dark" id="now" ${soldOut ? 'disabled' : ''}>Buy Now</button>
        <button type="button" class="btn ghost" data-wish="${esc(p.id)}">♡ Wishlist</button></div></form></div></div>
    <section id="reviews-section"><p class="hint">Loading reviews…</p></section>
    ${section('You may also like', related)}`;

  const form = $('#buy');
  const getVariantMax = () => {
    const size = form.elements.size.value;
    const color = form.elements.color.value;
    if (!size) return 0;
    if (color) return Products.variantStock(p, size, color);
    return p.stock[size] || 0;
  };
  const updateStockInfo = () => {
    const size = form.elements.size.value;
    const color = form.elements.color.value;
    const info = $('#stock-info');
    if (size && color) {
      const avail = Products.variantStock(p, size, color);
      info.textContent = avail > 0 ? `${avail} in stock for ${size} / ${color}` : `Out of stock for ${size} / ${color}`;
    } else if (size) {
      info.textContent = `${p.stock[size] || 0} in stock for size ${size}`;
    } else {
      info.textContent = '';
    }
  };

  const add = async () => {
    const size = form.elements.size.value, color = form.elements.color.value;
    if (!size || !color) { $('#msg').textContent = 'Please choose a size and colour.'; return false; }
    const avail = Products.variantStock(p, size, color);
    if (avail <= 0) { $('#msg').textContent = `Out of stock in ${size} / ${color}.`; return false; }
    $('#msg').textContent = '';
    return Cart.add(p.id, size, color, Number(form.elements.qty.value));
  };
  form.onsubmit = async e => { e.preventDefault(); await add(); };
  $('#now').onclick = async () => { if (await add()) location.href = 'checkout.html'; };
  $$('[data-step]', form).forEach(b => b.onclick = () => {
    const max = getVariantMax() || 10;
    form.elements.qty.value = Math.min(max, Math.max(1, Number(form.elements.qty.value) + Number(b.dataset.step)));
  });
  form.addEventListener('change', e => {
    if (e.target.name === 'size' || e.target.name === 'color') {
      form.elements.qty.value = 1;
      updateStockInfo();
    }
  });
  $$('[data-img]').forEach(b => b.onclick = () => $('#main-img').src = b.dataset.img);

  // Customer Reviews & Ratings (existing MAA BETI typography & palette)
  const starsText = (n) => '★'.repeat(Math.round(n)) + '☆'.repeat(Math.max(0, 5 - Math.round(n)));
  const formatReviewDate = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  let editingReview = null;

  const loadReviews = async () => {
    const box = $('#reviews-section', root);
    if (!box) return;
    try {
      const data = await ReviewAPI.forProduct(p.id, { limit: 20 });
      const { averageRating, totalReviews, distribution } = data.summary;
      const metaEl = $('#product-meta', root);
      if (metaEl) {
        metaEl.textContent = `${p.category} · ★ ${averageRating}${totalReviews ? ` (${totalReviews} review${totalReviews === 1 ? '' : 's'})` : ''}${p.featured ? ' · Featured' : ''}`;
      }

      const distLine = [5, 4, 3, 2, 1].map(s => `${s}★ (${distribution[s] || 0})`).join(' · ');
      const isLoggedIn = typeof Auth !== 'undefined' && Boolean(Auth.current());

      const formHTML = editingReview
        ? `<form class="card" id="review-form" novalidate>
            <h3>Edit your review</h3>
            <fieldset><legend>Rating</legend>
              <div class="checks">${[5, 4, 3, 2, 1].map(s => `<label class="chip"><input type="radio" name="rating" value="${s}" ${Number(editingReview.rating) === s ? 'checked' : ''}><span>${s} ★</span></label>`).join('')}</div>
            </fieldset>
            <label>Comment<textarea name="comment" rows="3" maxlength="1000" placeholder="Share your experience with the fit, fabric and colour…">${esc(editingReview.comment)}</textarea></label>
            <p class="error" id="review-msg"></p>
            <button class="btn">Update review</button>
            <button type="button" class="btn ghost" id="cancel-edit-review">Cancel</button>
          </form>`
        : data.canReview
          ? `<form class="card" id="review-form" novalidate>
              <h3>Write a review</h3>
              ${data.eligibleOrders.length > 1
                ? `<label>Order<select name="orderId">${data.eligibleOrders.map(o => `<option value="${esc(o._id)}">${esc(o.orderNumber)} (${esc(formatReviewDate(o.createdAt))})</option>`).join('')}</select></label>`
                : `<input type="hidden" name="orderId" value="${esc(data.eligibleOrders[0]?._id || '')}">`}
              <fieldset><legend>Rating</legend>
                <div class="checks">${[5, 4, 3, 2, 1].map(s => `<label class="chip"><input type="radio" name="rating" value="${s}" ${s === 5 ? 'checked' : ''}><span>${s} ★</span></label>`).join('')}</div>
              </fieldset>
              <label>Comment<textarea name="comment" rows="3" maxlength="1000" placeholder="Share your experience with the fit, fabric and colour…"></textarea></label>
              <p class="error" id="review-msg"></p>
              <button class="btn">Submit review</button>
            </form>`
          : !isLoggedIn
            ? `<p class="hint"><a class="link" href="login.html?next=${encodeURIComponent(`product.html?id=${p.id}`)}">Log in</a> to write a verified-purchase review.</p>`
            : `<p class="hint">${data.myReviews?.length ? 'Thank you for reviewing your purchase!' : 'Only customers who have purchased this product can write a review.'}</p>`;

      const listHTML = data.reviews.length
        ? data.reviews.map(r => `
            <article class="card">
              <div class="row">
                <strong>${esc(r.reviewerName)}</strong>
                <span class="hint">${esc(formatReviewDate(r.createdAt))}</span>
              </div>
              <p><strong>${starsText(r.rating)}</strong> <small class="hint">Verified purchase</small></p>
              ${r.comment ? `<p>${esc(r.comment)}</p>` : ''}
              ${r.isOwner ? `<div>
                <button type="button" class="link" data-edit-review="${esc(r._id)}" data-rating="${r.rating}" data-comment="${esc(r.comment)}">Edit</button>
                <button type="button" class="link danger" data-del-review="${esc(r._id)}">Delete</button>
              </div>` : ''}
            </article>`).join('')
        : '<p class="hint">No reviews yet. Be the first verified buyer to share your thoughts!</p>';

      box.innerHTML = `<h2>Customer Reviews</h2>
        <div class="card">
          <p><strong>★ ${averageRating}</strong> out of 5 · ${totalReviews} verified review${totalReviews === 1 ? '' : 's'}</p>
          <p class="hint">${distLine}</p>
        </div>
        ${formHTML}
        ${listHTML}`;

      const revForm = $('#review-form', box);
      if (revForm) {
        revForm.onsubmit = async (e) => {
          e.preventDefault();
          const rating = Number(revForm.elements.rating?.value || 0);
          const comment = revForm.elements.comment.value.trim();
          const msgEl = $('#review-msg', box);
          if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
            msgEl.textContent = 'Please select a star rating from 1 to 5.';
            return;
          }
          const submitBtn = $('button.btn', revForm);
          submitBtn.disabled = true;
          msgEl.textContent = '';
          try {
            if (editingReview) {
              await ReviewAPI.update(editingReview.id, { rating, comment });
              toast('Review updated');
              editingReview = null;
            } else {
              const orderId = revForm.elements.orderId?.value || undefined;
              await ReviewAPI.create({ productId: p.id, orderId, rating, comment });
              toast('Review submitted');
            }
            await loadReviews();
          } catch (err) {
            msgEl.textContent = err.message;
            submitBtn.disabled = false;
          }
        };
      }

      const cancelBtn = $('#cancel-edit-review', box);
      if (cancelBtn) {
        cancelBtn.onclick = () => { editingReview = null; loadReviews(); };
      }

      $$('[data-edit-review]', box).forEach(btn => {
        btn.onclick = () => {
          editingReview = {
            id: btn.dataset.editReview,
            rating: Number(btn.dataset.rating),
            comment: btn.dataset.comment || '',
          };
          loadReviews();
        };
      });

      $$('[data-del-review]', box).forEach(btn => {
        btn.onclick = async () => {
          if (!confirm('Delete your review?')) return;
          btn.disabled = true;
          try {
            await ReviewAPI.remove(btn.dataset.delReview);
            toast('Review deleted');
            editingReview = null;
            await loadReviews();
          } catch (err) {
            btn.disabled = false;
            toast(err.message);
          }
        };
      });
    } catch (err) {
      box.innerHTML = `<h2>Customer Reviews</h2><p class="error">${esc(err.message)}</p>`;
    }
  };

  loadReviews();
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
  if (typeof Auth !== 'undefined' && Auth.current()) {
    Promise.all([
      typeof Cart !== 'undefined' && Cart.sync ? Cart.sync().catch(() => {}) : null,
      typeof Wishlist !== 'undefined' && Wishlist.sync ? Wishlist.sync().catch(() => {}) : null,
    ]);
  }
  Pages[document.body.dataset.page]?.($('#app'));
}

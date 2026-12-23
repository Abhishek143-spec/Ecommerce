/* Admin dashboard. Demo only: there is no real access control without a backend. */
const ADMIN_NAV = [['dashboard', 'Dashboard'], ['products', 'Products'], ['add-product', 'Add Product'], ['orders', 'Orders'], ['customers', 'Customers'], ['inventory', 'Inventory'], ['coupons', 'Coupons']];
const LOW = 5;

const table = (head, rows) => `<div class="table-wrap"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${head.length}">Nothing to show.</td></tr>`}</tbody></table></div>`;

function customers() {
  const map = new Map();
  Auth.users().forEach(u => map.set(u.email, { name: u.name, email: u.email, phone: u.phone, city: u.addresses[0]?.city || '', orders: 0, spent: 0 }));
  Orders.all().forEach(o => {
    const email = o.userEmail || o.customer.email;
    const c = map.get(email) || { name: o.customer.name, email, phone: o.customer.phone, city: o.customer.city, orders: 0, spent: 0 };
    c.city ||= o.customer.city;
    c.orders++;
    if (o.status !== 'Cancelled') c.spent += o.total;
    map.set(email, c);
  });
  return [...map.values()];
}

/* SVG bar chart of the last six months (attributes only, no inline styles). */
function revenueChart(orders) {
  const now = new Date();
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1);
    return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: d.toLocaleString('en-IN', { month: 'short' }), total: 0 };
  });
  orders.filter(o => o.status !== 'Cancelled').forEach(o => {
    const m = months.find(x => o.date.startsWith(x.key));
    if (m) m.total += o.total;
  });
  const max = Math.max(1, ...months.map(m => m.total));
  return `<svg class="chart" viewBox="0 0 600 240" role="img" aria-label="Revenue for the last six months">${months.map((m, i) => {
    const h = m.total / max * 170, x = 30 + i * 95;
    return `<rect x="${x}" y="${200 - h}" width="55" height="${h}" rx="4"/><text x="${x + 27}" y="${190 - h}">${m.total ? money(m.total) : ''}</text><text x="${x + 27}" y="225">${m.label}</text>`;
  }).join('')}</svg>`;
}

Pages.dashboard = root => {
  const orders = Orders.all();
  const sales = orders.filter(o => o.status !== 'Cancelled').reduce((a, o) => a + o.total, 0);
  const stats = [['Total sales', money(sales)], ['Total orders', orders.length], ['Total customers', customers().length], ['Total products', Products.all().length]];
  root.innerHTML = `<p class="hint">Includes three seeded sample orders.</p>
    <div class="stats">${stats.map(([k, v]) => `<div class="card"><small>${k}</small><strong>${v}</strong></div>`).join('')}</div>
    <div class="card"><h2>Revenue</h2>${revenueChart(orders)}</div>
    <div class="card"><h2>Recent orders</h2>${table(['Order', 'Date', 'Customer', 'Total', 'Status'], orders.slice(0, 6).map(o => `<tr><td>${esc(o.id)}</td><td>${esc(o.date)}</td><td>${esc(o.customer.name)}</td><td>${money(o.total)}</td><td><span class="badge ${esc(o.status)}">${esc(o.status)}</span></td></tr>`))}</div>`;
};

Pages.products = root => {
  root.innerHTML = `<div class="row toolbar"><input type="search" id="q" placeholder="Search products" aria-label="Search products"><a class="btn" href="add-product.html">Add product</a></div>
    <div id="list"></div>
    <div class="card"><h2>Categories</h2><ul id="cats"></ul><form class="inline" id="new-cat"><input name="cat" placeholder="New category" aria-label="New category" required><button class="btn">Add</button></form></div>`;
  const draw = () => {
    const q = $('#q').value.toLowerCase();
    $('#list').innerHTML = table(['', 'Name', 'Category', 'Price', 'Stock', 'Actions'], Products.all()
      .filter(p => `${p.name} ${p.category} ${p.id}`.toLowerCase().includes(q))
      .map(p => `<tr><td><img class="thumb" src="${src(p.image)}" alt=""></td><td>${esc(p.name)}<br><small>${esc(p.id)}</small></td><td>${esc(p.category)}</td><td>${money(p.discountPrice)}</td><td>${Products.totalStock(p)}</td><td><a class="link" href="add-product.html?id=${esc(p.id)}">Edit</a> <button class="link danger" data-del="${esc(p.id)}">Delete</button></td></tr>`));
    $('#cats').innerHTML = Products.categories().map((c, i) => `<li>${esc(c)} <button class="link" data-rename="${i}">Rename</button> <button class="link danger" data-delcat="${i}">Delete</button></li>`).join('');
  };
  $('#q').oninput = draw;
  root.addEventListener('click', e => {
    const { del, rename, delcat } = e.target.dataset;
    const cats = Products.categories();
    if (del && confirm('Delete this product?')) { Products.remove(del); toast('Product deleted'); }
    if (rename !== undefined) {
      const old = cats[rename], name = prompt('New category name', old)?.trim();
      if (!name || name === old) return;
      if (cats.includes(name)) return toast('That category already exists.');
      cats[rename] = name;
      Products.saveCategories(cats);
      Products.save(Products.all().map(p => p.category === old ? { ...p, category: name } : p));
    }
    if (delcat !== undefined) {
      if (Products.all().some(p => p.category === cats[delcat])) return toast('Move or delete its products first.');
      cats.splice(delcat, 1);
      Products.saveCategories(cats);
    }
    draw();
  });
  $('#new-cat').onsubmit = e => {
    e.preventDefault();
    const name = e.target.cat.value.trim();
    if (!name || Products.categories().includes(name)) return toast('Enter a new, unique name.');
    Products.saveCategories([...Products.categories(), name]);
    e.target.reset();
    draw();
  };
  draw();
};

/* Downscale uploads so they fit in localStorage. */
function readImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = img.width * k;
      c.height = img.height * k;
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = reject;
    img.src = url;
  });
}

Pages['add-product'] = root => {
  const old = Products.byId(param('id'));
  const p = old || { name: '', description: '', category: '', price: '', discountPrice: '', colors: [], stock: {}, image: '' };
  let upload = '';
  root.innerHTML = `<form class="card" novalidate>
    <h2>${old ? 'Edit ' + esc(old.name) : 'New product'}</h2>
    ${field('name', 'Product name', 'text', 'required', p.name)}
    <label>Description<textarea name="description" rows="3" required>${esc(p.description)}</textarea></label>
    <label>Category<select name="category" required><option value="">Choose…</option>${Products.categories().map(c => `<option ${c === p.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
    ${field('price', 'Price (₹)', 'number', 'required min="1"', p.price)}
    ${field('discountPrice', 'Discount price (₹)', 'number', 'required min="1"', p.discountPrice)}
    <label>Image ${old ? '(leave empty to keep current)' : ''}<input type="file" accept="image/*" id="file"></label>
    <img id="preview" class="preview" alt="Image preview" ${p.image ? `src="${src(p.image)}"` : 'hidden'}>
    <fieldset><legend>Sizes and stock (tick the sizes you sell)</legend><div class="sizes">${SIZES.map(s => `<div><label class="check"><input type="checkbox" data-size="${s}" ${s in p.stock ? 'checked' : ''}> ${s}</label><input type="number" min="0" value="${p.stock[s] ?? 0}" data-qty="${s}" aria-label="Stock for ${s}"></div>`).join('')}</div></fieldset>
    <fieldset><legend>Colours</legend><div class="checks">${COLORS.map(c => `<label class="check"><input type="checkbox" data-color="${c}" ${p.colors.includes(c) ? 'checked' : ''}> ${c}</label>`).join('')}</div></fieldset>
    <p class="error" id="msg"></p><button class="btn">Save product</button></form>`;
  $('#file').onchange = async e => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      upload = await readImage(f);
      $('#preview').src = upload;
      $('#preview').hidden = false;
    } catch { toast('That file is not a readable image.'); }
  };
  $('form', root).onsubmit = e => {
    e.preventDefault();
    const d = validate(e.target);
    if (!d) return;
    const stock = {};
    $$('[data-size]:checked').forEach(c => stock[c.dataset.size] = Math.max(0, parseInt($(`[data-qty="${c.dataset.size}"]`).value, 10) || 0));
    const colors = $$('[data-color]:checked').map(c => c.dataset.color);
    const msg = !Object.keys(stock).length ? 'Choose at least one size.' : !colors.length ? 'Choose at least one colour.'
      : Number(d.discountPrice) > Number(d.price) ? 'Discount price cannot exceed the price.' : !(upload || p.image) ? 'Upload an image.' : '';
    $('#msg').textContent = msg;
    if (msg) return;
    const ok = Products.upsert({
      rating: 4.5, popularity: 0, createdAt: Date.now(), ...old, ...d,
      id: old?.id || 'P' + Date.now(), price: Number(d.price), discountPrice: Number(d.discountPrice),
      stock, sizes: Object.keys(stock), colors,
      image: upload || p.image, images: upload ? [upload] : p.images
    });
    if (ok) location.href = 'products.html';
  };
};

Pages.orders = root => {
  const draw = () => {
    root.innerHTML = table(['Order', 'Customer details', 'Items', 'Total', 'Status'], Orders.all().map(o => {
      const c = o.customer;
      return `<tr><td>${esc(o.id)}<br><small>${esc(o.date)}<br>${esc(o.payment)}</small></td>
        <td>${esc(c.name)}<br><small>${esc(c.email)} · ${esc(c.phone)}<br>${esc(c.address)}, ${esc(c.city)}, ${esc(c.state)} ${esc(c.pincode)}</small></td>
        <td>${o.items.map(i => `${esc(i.name)} (${esc(i.size)}, ${esc(i.color)}) × ${i.qty}`).join('<br>')}</td><td>${money(o.total)}</td>
        <td><select data-id="${esc(o.id)}" aria-label="Status" ${o.status === 'Cancelled' ? 'disabled' : ''}>${STATUSES.map(s => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select></td></tr>`;
    }));
  };
  root.addEventListener('change', e => {
    if (!e.target.dataset.id) return;
    Orders.setStatus(e.target.dataset.id, e.target.value);
    toast('Status updated');
    draw();
  });
  draw();
};

Pages.customers = root => {
  root.innerHTML = table(['Name', 'Email', 'Phone', 'City', 'Orders', 'Total spent'], customers().map(c => `<tr><td>${esc(c.name)}</td><td>${esc(c.email)}</td><td>${esc(c.phone)}</td><td>${esc(c.city)}</td><td>${c.orders}</td><td>${money(c.spent)}</td></tr>`));
};

Pages.inventory = root => {
  const draw = () => {
    const list = Products.all();
    const low = list.flatMap(p => Object.entries(p.stock).filter(([, n]) => n <= LOW).map(([s, n]) => `${p.name} (${s}: ${n})`));
    root.innerHTML = `<div class="notice">${low.length ? `<strong>${low.length} low-stock sizes (${LOW} or fewer):</strong> ${esc(low.slice(0, 8).join(', '))}${low.length > 8 ? '…' : ''}` : 'All sizes are well stocked.'}</div>
      ${table(['Product', ...SIZES, 'Total'], list.map(p => `<tr><td>${esc(p.name)}</td>${SIZES.map(s => s in p.stock ? `<td><input type="number" min="0" class="stock ${p.stock[s] <= LOW ? 'low' : ''}" value="${p.stock[s]}" data-id="${esc(p.id)}" data-size="${s}" aria-label="${esc(p.name)} ${s}"></td>` : '<td>–</td>').join('')}<td>${Products.totalStock(p)}</td></tr>`))}`;
  };
  root.addEventListener('change', e => {
    const { id, size } = e.target.dataset;
    if (!id) return;
    const p = Products.byId(id);
    p.stock[size] = Math.max(0, parseInt(e.target.value, 10) || 0);
    Products.upsert(p);
    toast('Stock saved');
    draw();
  });
  draw();
};

Pages.coupons = root => {
  let editing = '';
  const draw = () => {
    const c = Coupons.all().find(x => x.code === editing) || { code: '', type: 'percent', value: '', min: 0, expiry: isoDate(30) };
    root.innerHTML = `<form class="card" novalidate><h2>${editing ? 'Edit coupon' : 'Create coupon'}</h2>
      ${field('code', 'Code', 'text', 'required', c.code)}
      <label>Type<select name="type"><option value="percent" ${c.type === 'percent' ? 'selected' : ''}>Percent off</option><option value="flat" ${c.type === 'flat' ? 'selected' : ''}>Flat ₹ off</option></select></label>
      ${field('value', 'Value', 'number', 'required min="1"', c.value)}
      ${field('min', 'Minimum order (₹)', 'number', 'required min="0"', c.min)}
      ${field('expiry', 'Expiry date', 'date', 'required', c.expiry)}
      <p class="error" id="msg"></p><button class="btn">Save coupon</button> ${editing ? '<button type="button" class="btn ghost" id="cancel">Cancel</button>' : ''}</form>
      ${table(['Code', 'Discount', 'Minimum', 'Expiry', 'Actions'], Coupons.all().map(x => `<tr><td>${esc(x.code)}</td><td>${x.type === 'percent' ? x.value + '%' : money(x.value)}</td><td>${money(x.min)}</td><td>${esc(x.expiry)}${x.expiry < isoDate(0) ? ' <span class="badge Cancelled">Expired</span>' : ''}</td><td><button class="link" data-edit="${esc(x.code)}">Edit</button> <button class="link danger" data-del="${esc(x.code)}">Delete</button></td></tr>`))}`;
    $('form', root).onsubmit = e => {
      e.preventDefault();
      const d = validate(e.target);
      if (!d) return;
      const item = { ...d, code: d.code.toUpperCase(), value: Number(d.value), min: Number(d.min) };
      const others = Coupons.all().filter(x => x.code !== editing);
      const msg = others.some(x => x.code === item.code) ? 'That code already exists.' : item.type === 'percent' && item.value > 90 ? 'Percent discount cannot exceed 90.' : '';
      if (msg) { $('#msg').textContent = msg; return; }
      Coupons.save([...others, item]);
      editing = '';
      toast('Coupon saved');
      draw();
    };
    if ($('#cancel')) $('#cancel').onclick = () => { editing = ''; draw(); };
    $$('[data-edit]', root).forEach(b => b.onclick = () => { editing = b.dataset.edit; draw(); });
    $$('[data-del]', root).forEach(b => b.onclick = () => {
      if (!confirm('Delete this coupon?')) return;
      Coupons.save(Coupons.all().filter(x => x.code !== b.dataset.del));
      editing = '';
      draw();
    });
  };
  draw();
};

(() => {
  const page = document.body.dataset.page;
  const title = ADMIN_NAV.find(n => n[0] === page)[1];
  $('#sidebar').innerHTML = `<a class="brand" href="dashboard.html">MAA BETI <small>Admin</small></a>
    <nav>${ADMIN_NAV.map(([f, t]) => `<a href="${f}.html" class="${f === page ? 'active' : ''}">${t}</a>`).join('')}<a href="../index.html">← View store</a></nav>`;
  $('#top').innerHTML = `<button class="icon" id="toggle" aria-label="Toggle menu">☰</button><h1>${title}</h1>`;
  $('#toggle').onclick = () => document.body.classList.toggle('nav-toggled');
  Pages[page]($('#app'));
})();

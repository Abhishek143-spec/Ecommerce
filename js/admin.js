/* Admin dashboard connected to Express + MongoDB Atlas + Cloudinary APIs. */
const ADMIN_NAV = [
  ['dashboard', 'Dashboard'],
  ['products', 'Products'],
  ['add-product', 'Add Product'],
  ['orders', 'Orders'],
  ['customers', 'Customers'],
  ['inventory', 'Inventory'],
  ['coupons', 'Coupons'],
];
const LOW = 5;

const table = (head, rows) =>
  `<div class="table-wrap"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${head.length}">Nothing to show.</td></tr>`}</tbody></table></div>`;

/* SVG bar chart of the last six months (attributes only, no inline styles). */
function revenueChart(monthlyRevenue) {
  const months = Array.isArray(monthlyRevenue) ? monthlyRevenue : [];
  const max = Math.max(1, ...months.map(m => m.total));
  return `<svg class="chart" viewBox="0 0 600 240" role="img" aria-label="Revenue for the last six months">${months.map((m, i) => {
    const h = m.total / max * 170, x = 30 + i * 95;
    return `<rect x="${x}" y="${200 - h}" width="55" height="${h}" rx="4"/><text x="${x + 27}" y="${190 - h}">${m.total ? money(m.total) : ''}</text><text x="${x + 27}" y="225">${esc(m.label)}</text>`;
  }).join('')}</svg>`;
}

Pages.dashboard = async root => {
  root.innerHTML = `<p class="hint">Loading dashboard…</p>`;
  let statsData = { totalOrders: 0, totalSales: 0, monthlyRevenue: [], recentOrders: [] };
  let productCount = Products.all().length;
  let customerCount = 0;
  try {
    const [prodRes, ordStatsRes, custRes] = await Promise.all([
      ProductAPI.list({ includeInactive: 'true', limit: 1 }),
      OrderAPI.stats(),
      AdminCustomerAPI.list({ limit: 1 }),
    ]);
    productCount = prodRes.total;
    statsData = ordStatsRes.stats || statsData;
    customerCount = custRes.total;
  } catch (err) {
    toast(err.message);
  }
  const stats = [['Total sales', money(statsData.totalSales)], ['Total orders', statsData.totalOrders], ['Registered customers', customerCount], ['Total products', productCount]];
  root.innerHTML = `<p class="hint">Live aggregated metrics from MongoDB Atlas.</p>
    <div class="stats">${stats.map(([k, v]) => `<div class="card"><small>${k}</small><strong>${v}</strong></div>`).join('')}</div>
    <div class="card"><h2>Revenue</h2>${revenueChart(statsData.monthlyRevenue)}</div>
    <div class="card"><h2>Recent orders</h2>${table(['Order', 'Date', 'Customer', 'Total', 'Status'], (statsData.recentOrders || []).map(o => {
      const dt = o.createdAt ? new Date(o.createdAt).toLocaleDateString('en-IN') : '';
      return `<tr><td>${esc(o.orderNumber)}</td><td>${esc(dt)}</td><td>${esc(o.shippingAddress?.fullName || o.userId?.name || '')}</td><td>${money(o.totalAmount)}</td><td><span class="badge ${esc(o.orderStatus)}">${esc(o.orderStatus)}</span></td></tr>`;
    }))}</div>`;
};

Pages.products = async root => {
  root.innerHTML = `<div class="row toolbar"><input type="search" id="q" placeholder="Search products" aria-label="Search products"><a class="btn" href="add-product.html">Add product</a></div>
    <div id="list"><p class="hint">Loading products…</p></div>
    <div class="card"><h2>Categories</h2><ul id="cats"></ul><form class="inline" id="new-cat"><input name="cat" placeholder="New category" aria-label="New category" required><button class="btn">Add</button></form></div>
    <div class="card">
      <div class="row toolbar"><h2>Customer Reviews Moderation</h2>
        <select id="review-filter" aria-label="Filter reviews">
          <option value="">All reviews</option>
          <option value="true">Approved only</option>
          <option value="false">Hidden only</option>
        </select>
      </div>
      <div id="reviews-admin"><p class="hint">Loading reviews…</p></div>
    </div>`;

  let products = [];
  let categories = [];
  let adminReviews = [];

  const loadReviewsAdmin = async () => {
    const statusFilter = $('#review-filter', root)?.value || '';
    try {
      const res = await ReviewAPI.adminList({ isApproved: statusFilter, limit: 50 });
      adminReviews = res.reviews || [];
      const box = $('#reviews-admin', root);
      if (box) {
        box.innerHTML = table(
          ['Product', 'Customer', 'Rating', 'Comment', 'Status', 'Actions'],
          adminReviews.map(r => `<tr>
            <td>${esc(r.productId?.name || 'Deleted product')}<br><small>${esc(r.orderId?.orderNumber || '')}</small></td>
            <td>${esc(r.userId?.name || 'Customer')}<br><small>${esc(r.userId?.email || '')}</small></td>
            <td>${'★'.repeat(r.rating)} (${r.rating})</td>
            <td>${esc(r.comment || '—')}</td>
            <td><span class="badge ${r.isApproved ? 'Delivered' : 'Cancelled'}">${r.isApproved ? 'Approved' : 'Hidden'}</span></td>
            <td>
              <button class="link" data-mod-review="${esc(r._id)}" data-approve="${!r.isApproved}">${r.isApproved ? 'Hide' : 'Approve'}</button>
              <button class="link danger" data-del-review-admin="${esc(r._id)}">Delete</button>
            </td>
          </tr>`)
        );
      }
    } catch (err) {
      const box = $('#reviews-admin', root);
      if (box) box.innerHTML = `<p class="error">${esc(err.message)}</p>`;
    }
  };

  const load = async () => {
    try {
      const [prodRes, catList] = await Promise.all([
        ProductAPI.list({ includeInactive: 'true', limit: 100 }),
        CategoryAPI.list({ includeInactive: true }),
      ]);
      products = prodRes.products || [];
      categories = catList || [];
      draw();
    } catch (err) {
      $('#list').innerHTML = `<p class="error">${esc(err.message)}</p>`;
    }
    await loadReviewsAdmin();
  };

  const draw = () => {
    const q = ($('#q')?.value || '').toLowerCase();
    const filtered = products.filter(p => `${p.name} ${p.category} ${p.id}`.toLowerCase().includes(q));
    $('#list').innerHTML = table(
      ['', 'Name', 'Category', 'Price', 'Stock', 'Status', 'Actions'],
      filtered.map(p => `<tr>
        <td><img class="thumb" src="${src(p.image)}" alt=""></td>
        <td>${esc(p.name)}<br><small>${esc(p.id)}</small></td>
        <td>${esc(p.category)}</td>
        <td>${money(p.discountPrice)}${p.discountPrice < p.price ? `<br><small><s>${money(p.price)}</s></small>` : ''}</td>
        <td>${Products.totalStock(p)}</td>
        <td>
          <span class="badge ${p.isActive ? 'Delivered' : 'Cancelled'}">${p.isActive ? 'Active' : 'Inactive'}</span>
          ${p.featured ? ' <span class="badge Placed">Featured</span>' : ''}
        </td>
        <td>
          <a class="link" href="add-product.html?id=${esc(p.id)}">Edit</a>
          <button class="link" data-featured="${esc(p.id)}" data-val="${!p.featured}">${p.featured ? 'Unfeature' : 'Feature'}</button>
          <button class="link" data-active="${esc(p.id)}" data-val="${!p.isActive}">${p.isActive ? 'Deactivate' : 'Activate'}</button>
          <button class="link danger" data-del="${esc(p.id)}">Delete</button>
        </td>
      </tr>`)
    );
    $('#cats').innerHTML = categories.map(c =>
      `<li>${esc(c.name)} <button class="link" data-rename="${esc(c._id)}" data-name="${esc(c.name)}">Rename</button> <button class="link danger" data-delcat="${esc(c._id)}">Delete</button></li>`
    ).join('') || '<li class="hint">No categories yet.</li>';
  };

  $('#q').oninput = draw;
  $('#review-filter', root).onchange = loadReviewsAdmin;

  root.addEventListener('click', async e => {
    const { del, featured, active, rename, delcat, val, name: oldName, modReview, approve, delReviewAdmin } = e.target.dataset;
    try {
      if (modReview) {
        await ReviewAPI.moderate(modReview, { isApproved: approve === 'true' });
        toast(approve === 'true' ? 'Review approved' : 'Review hidden');
        await loadReviewsAdmin();
      } else if (delReviewAdmin && confirm('Permanently delete this review?')) {
        await ReviewAPI.remove(delReviewAdmin);
        toast('Review deleted');
        await loadReviewsAdmin();
      } else if (del && confirm('Delete this product and its Cloudinary images?')) {
        await ProductAPI.remove(del);
        toast('Product deleted');
        await load();
      } else if (featured) {
        await ProductAPI.updateStatus(featured, { featured: val === 'true' });
        toast('Featured status updated');
        await load();
      } else if (active) {
        await ProductAPI.updateStatus(active, { isActive: val === 'true' });
        toast('Product visibility updated');
        await load();
      } else if (rename) {
        const nextName = prompt('New category name', oldName)?.trim();
        if (!nextName || nextName === oldName) return;
        await CategoryAPI.update(rename, { name: nextName });
        toast('Category renamed');
        await load();
      } else if (delcat && confirm('Delete this category?')) {
        await CategoryAPI.remove(delcat);
        toast('Category deleted');
        await load();
      }
    } catch (err) {
      toast(err.message);
    }
  });

  $('#new-cat').onsubmit = async e => {
    e.preventDefault();
    const name = e.target.cat.value.trim();
    if (!name) return;
    try {
      await CategoryAPI.create({ name });
      e.target.reset();
      toast('Category created');
      await load();
    } catch (err) {
      toast(err.message);
    }
  };

  await load();
};

Pages['add-product'] = async root => {
  const editId = param('id');
  let old = null;
  let categories = [];

  root.innerHTML = `<p class="hint">Loading form…</p>`;

  try {
    categories = await CategoryAPI.list({ includeInactive: true });
    if (editId) {
      old = await ProductAPI.byId(editId);
    }
  } catch (err) {
    root.innerHTML = `<div class="card"><p class="error">${esc(err.message)}</p><a class="btn" href="products.html">Back to products</a></div>`;
    return;
  }

  const p = old || {
    name: '',
    description: '',
    categoryId: '',
    price: '',
    rawDiscountPrice: '',
    sizes: ['S', 'M', 'L', 'XL'],
    colors: [],
    stockMatrix: [],
    rawImages: [],
    featured: false,
    isActive: true,
  };

  const keptImages = [...(p.rawImages || [])];
  const removedPublicIds = new Set();
  const removedUrls = new Set();

  // Map "SIZE|COLOR" -> qty so toggling sizes/colors preserves entered stock numbers
  const stockMap = new Map();
  (p.stockMatrix || []).forEach(entry => {
    stockMap.set(`${entry.size}|${entry.color}`, entry.quantity);
  });

  root.innerHTML = `<form class="card" id="product-form" novalidate>
    <h2>${old ? 'Edit ' + esc(old.name) : 'New product'}</h2>
    ${field('name', 'Product name', 'text', 'required', p.name)}
    <label>Description<textarea name="description" rows="3" required>${esc(p.description)}</textarea></label>
    <label>Category<select name="category" required><option value="">Choose…</option>${categories.map(c => `<option value="${esc(c._id)}" ${c._id === p.categoryId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
    ${field('price', 'Price (₹)', 'number', 'required min="0"', p.price)}
    ${field('discountPrice', 'Discount price (₹, optional)', 'number', 'min="0"', p.rawDiscountPrice ?? '')}
    <div class="checks">
      <label class="check"><input type="checkbox" name="featured" ${p.featured ? 'checked' : ''}> Featured product</label>
      <label class="check"><input type="checkbox" name="isActive" ${p.isActive ? 'checked' : ''}> Active (visible in store)</label>
    </div>
    <fieldset><legend>Existing images</legend><div id="existing-images" class="thumbs"></div></fieldset>
    <label>Upload new images (Cloudinary, multiple allowed, max 10 × 5 MB)<input type="file" accept="image/*" id="files" multiple></label>
    <div id="new-previews" class="thumbs"></div>
    <fieldset><legend>Sizes</legend><div class="checks">${SIZES.map(s => `<label class="check"><input type="checkbox" data-size="${s}" ${p.sizes.includes(s) ? 'checked' : ''}> ${s}</label>`).join('')}</div></fieldset>
    <fieldset><legend>Colours</legend><div class="checks">${COLORS.map(c => `<label class="check"><input type="checkbox" data-color="${c}" ${p.colors.includes(c) ? 'checked' : ''}> ${c}</label>`).join('')}</div></fieldset>
    <fieldset><legend>Size-wise &amp; colour-wise stock</legend><div id="stock-matrix"></div></fieldset>
    <p class="error" id="msg"></p>
    <button class="btn" id="save-btn">${old ? 'Update product' : 'Create product'}</button>
    <a class="btn ghost" href="products.html">Cancel</a>
  </form>`;

  const renderExistingImages = () => {
    const box = $('#existing-images', root);
    if (!keptImages.length) {
      box.innerHTML = '<p class="hint">No existing images.</p>';
      return;
    }
    box.innerHTML = keptImages.map((im, idx) => `
      <div>
        <img class="thumb" src="${src(im.url)}" alt="Product image ${idx + 1}">
        <button type="button" class="link danger" data-remove-img="${idx}">Remove</button>
      </div>`).join('');
  };

  const renderStockMatrix = () => {
    const sizes = $$('[data-size]:checked', root).map(el => el.dataset.size);
    const colors = $$('[data-color]:checked', root).map(el => el.dataset.color);
    const box = $('#stock-matrix', root);

    if (!sizes.length || !colors.length) {
      box.innerHTML = '<p class="hint">Select at least one size and one colour to configure stock.</p>';
      return;
    }

    box.innerHTML = table(
      ['Colour', ...sizes],
      colors.map(color => `<tr><td><strong>${esc(color)}</strong></td>${sizes.map(size => {
        const key = `${size}|${color}`;
        const qty = stockMap.get(key) ?? 0;
        return `<td><input type="number" min="0" class="stock" value="${qty}" data-mat-size="${esc(size)}" data-mat-color="${esc(color)}" aria-label="${esc(color)} ${esc(size)}"></td>`;
      }).join('')}</tr>`)
    );
  };

  renderExistingImages();
  renderStockMatrix();

  root.addEventListener('click', e => {
    if (e.target.dataset.removeImg !== undefined) {
      const idx = Number(e.target.dataset.removeImg);
      const [removed] = keptImages.splice(idx, 1);
      if (removed) {
        if (removed.publicId) removedPublicIds.add(removed.publicId);
        removedUrls.add(removed.url);
      }
      renderExistingImages();
    }
  });

  root.addEventListener('change', e => {
    if (e.target.dataset.size || e.target.dataset.color) {
      renderStockMatrix();
    }
    if (e.target.dataset.matSize) {
      const key = `${e.target.dataset.matSize}|${e.target.dataset.matColor}`;
      stockMap.set(key, Math.max(0, parseInt(e.target.value, 10) || 0));
    }
  });

  $('#files', root).onchange = e => {
    const box = $('#new-previews', root);
    const files = [...e.target.files];
    box.innerHTML = '';
    files.forEach(file => {
      const url = URL.createObjectURL(file);
      const img = document.createElement('img');
      img.className = 'thumb';
      img.src = url;
      img.alt = file.name;
      img.onload = () => URL.revokeObjectURL(url);
      box.append(img);
    });
  };

  $('#product-form', root).onsubmit = async e => {
    e.preventDefault();
    const d = validate(e.target);
    if (!d) return;

    const sizes = $$('[data-size]:checked', root).map(c => c.dataset.size);
    const colors = $$('[data-color]:checked', root).map(c => c.dataset.color);
    const stock = [];
    sizes.forEach(size => {
      colors.forEach(color => {
        const key = `${size}|${color}`;
        stock.push({ size, color, quantity: stockMap.get(key) ?? 0 });
      });
    });

    const discountPriceVal = d.discountPrice === '' ? '' : Number(d.discountPrice);
    const msg = !sizes.length
      ? 'Choose at least one size.'
      : !colors.length
        ? 'Choose at least one colour.'
        : discountPriceVal !== '' && discountPriceVal > Number(d.price)
          ? 'Discount price cannot exceed the regular price.'
          : '';

    $('#msg', root).textContent = msg;
    if (msg) return;

    const fd = new FormData();
    fd.append('name', d.name);
    fd.append('description', d.description);
    fd.append('category', d.category);
    fd.append('price', d.price);
    fd.append('discountPrice', d.discountPrice === '' ? '' : String(discountPriceVal));
    fd.append('sizes', JSON.stringify(sizes));
    fd.append('colors', JSON.stringify(colors));
    fd.append('stock', JSON.stringify(stock));
    fd.append('featured', String($('[name=featured]', root).checked));
    fd.append('isActive', String($('[name=isActive]', root).checked));
    fd.append('images', JSON.stringify(keptImages));
    if (removedPublicIds.size) fd.append('removePublicIds', JSON.stringify([...removedPublicIds]));
    if (removedUrls.size) fd.append('removeImageUrls', JSON.stringify([...removedUrls]));

    const files = [...$('#files', root).files];
    files.forEach(file => fd.append('images', file));

    const btn = $('#save-btn', root);
    btn.disabled = true;
    $('#msg', root).textContent = '';

    try {
      if (old) {
        await ProductAPI.update(old.id, fd);
        toast('Product updated');
      } else {
        await ProductAPI.create(fd);
        toast('Product created');
      }
      location.href = 'products.html';
    } catch (err) {
      $('#msg', root).textContent = err.message;
      btn.disabled = false;
    }
  };
};

Pages.orders = async root => {
  root.innerHTML = `<div class="row toolbar">
      <input type="search" id="order-q" placeholder="Search order #, name, email or phone" aria-label="Search orders">
      <select id="status-filter" aria-label="Filter by status">
        <option value="">All statuses</option>
        ${STATUSES.map(s => `<option value="${s}">${s}</option>`).join('')}
      </select>
    </div>
    <div id="orders-table"><p class="hint">Loading orders…</p></div>`;

  let orders = [];

  const load = async () => {
    const status = $('#status-filter', root)?.value || '';
    const q = ($('#order-q', root)?.value || '').trim();
    try {
      const data = await OrderAPI.adminList({ status, q, limit: 100 });
      orders = data.orders || [];
      draw();
    } catch (err) {
      $('#orders-table', root).innerHTML = `<p class="error">${esc(err.message)}</p>`;
    }
  };

  const draw = () => {
    $('#orders-table', root).innerHTML = table(
      ['Order', 'Customer & Shipping', 'Items', 'Totals', 'Status'],
      orders.map(o => {
        const c = o.shippingAddress || {};
        const dt = o.createdAt ? new Date(o.createdAt).toLocaleDateString('en-IN') : '';
        const locked = o.orderStatus === 'Cancelled' || o.orderStatus === 'Delivered';
        return `<tr>
          <td><strong>${esc(o.orderNumber)}</strong><br><small>${esc(dt)}<br>${esc(o.paymentMethod)} (${esc(o.paymentStatus)})</small></td>
          <td>${esc(c.fullName)}<br><small>${esc(c.email || o.userId?.email || '')} · ${esc(c.phone)}<br>${esc(c.address)}, ${esc(c.city)}, ${esc(c.state)} ${esc(c.pincode)}</small></td>
          <td>${(o.orderItems || []).map(i => `${esc(i.name)} (${esc(i.selectedSize)}, ${esc(i.selectedColor)}) × ${i.quantity}`).join('<br>')}</td>
          <td>${money(o.totalAmount)}${o.couponCode ? `<br><small>${esc(o.couponCode)}: −${money(o.discountAmount)}</small>` : ''}</td>
          <td><select data-order-id="${esc(o._id)}" aria-label="Order status" ${locked ? 'disabled' : ''}>${STATUSES.map(s => `<option value="${s}" ${s === o.orderStatus ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
        </tr>`;
      })
    );
  };

  let debounce;
  $('#order-q', root).oninput = () => {
    clearTimeout(debounce);
    debounce = setTimeout(load, 220);
  };
  $('#status-filter', root).onchange = load;

  root.addEventListener('change', async e => {
    const id = e.target.dataset.orderId;
    if (!id) return;
    const nextStatus = e.target.value;
    if (nextStatus === 'Cancelled' && !confirm('Cancel this order and restore stock?')) {
      await load();
      return;
    }
    e.target.disabled = true;
    try {
      await OrderAPI.updateStatus(id, { orderStatus: nextStatus });
      toast('Order status updated');
      await load();
    } catch (err) {
      toast(err.message);
      await load();
    }
  });

  await load();
};

Pages.customers = async root => {
  root.innerHTML = `<div class="row toolbar">
      <input type="search" id="cust-q" placeholder="Search name, email or phone" aria-label="Search customers">
      <select id="cust-status" aria-label="Filter by status">
        <option value="">All statuses</option>
        <option value="true">Active only</option>
        <option value="false">Inactive only</option>
      </select>
    </div>
    <div id="cust-detail"></div>
    <div id="cust-list"><p class="hint">Loading customers…</p></div>
    <div class="row toolbar" id="cust-pager"></div>`;

  let page = 1;
  const limit = 20;
  let totalPages = 1;
  let customerRows = [];

  const formatDate = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  const load = async () => {
    const q = ($('#cust-q', root)?.value || '').trim();
    const isActive = $('#cust-status', root)?.value || '';
    try {
      const data = await AdminCustomerAPI.list({ q, isActive, page, limit });
      customerRows = data.customers || [];
      totalPages = data.totalPages || 0;
      draw(data.total || 0);
    } catch (err) {
      $('#cust-list', root).innerHTML = `<p class="error">${esc(err.message)}</p>`;
    }
  };

  const draw = (total) => {
    $('#cust-list', root).innerHTML = table(
      ['Name', 'Email', 'Phone', 'Joined', 'Orders', 'Total spent', 'Status', 'Actions'],
      customerRows.map(c => `<tr>
        <td><strong>${esc(c.name)}</strong></td>
        <td>${esc(c.email)}</td>
        <td>${esc(c.phone || '—')}</td>
        <td>${esc(formatDate(c.createdAt))}</td>
        <td>${c.orderCount}${c.cancelledOrderCount ? ` <small>(${c.cancelledOrderCount} cancelled)</small>` : ''}</td>
        <td>${money(c.totalSpent)}</td>
        <td><span class="badge ${c.isActive ? 'Delivered' : 'Cancelled'}">${c.isActive ? 'Active' : 'Inactive'}</span></td>
        <td>
          <button type="button" class="link" data-view-cust="${esc(c._id)}">View details</button>
          <button type="button" class="link ${c.isActive ? 'danger' : ''}" data-toggle-cust="${esc(c._id)}" data-active="${!c.isActive}">${c.isActive ? 'Deactivate' : 'Activate'}</button>
        </td>
      </tr>`)
    );

    const pager = $('#cust-pager', root);
    if (pager) {
      pager.innerHTML = `<span class="hint">${total} customer${total === 1 ? '' : 's'}${totalPages > 1 ? ` · Page ${page} of ${totalPages}` : ''}</span>
        <div>
          ${page > 1 ? '<button type="button" class="btn ghost" id="cust-prev">← Previous</button>' : ''}
          ${page < totalPages ? '<button type="button" class="btn ghost" id="cust-next">Next →</button>' : ''}
        </div>`;
      if ($('#cust-prev', pager)) $('#cust-prev', pager).onclick = () => { page -= 1; load(); };
      if ($('#cust-next', pager)) $('#cust-next', pager).onclick = () => { page += 1; load(); };
    }
  };

  const showDetails = async (id) => {
    const box = $('#cust-detail', root);
    box.innerHTML = `<div class="card"><p class="hint">Loading customer details…</p></div>`;
    try {
      const [detailRes, ordersRes] = await Promise.all([
        AdminCustomerAPI.byId(id),
        AdminCustomerAPI.orders(id, { limit: 20 }),
      ]);
      const c = detailRes.customer;
      const orders = ordersRes.orders || [];
      box.innerHTML = `<div class="card">
        <div class="row"><h2>${esc(c.name)}</h2><button type="button" class="link" id="close-cust-detail">Close</button></div>
        <p>${esc(c.email)}${c.phone ? ` · ${esc(c.phone)}` : ''} · Joined ${esc(formatDate(c.createdAt))} · <span class="badge ${c.isActive ? 'Delivered' : 'Cancelled'}">${c.isActive ? 'Active' : 'Inactive'}</span></p>
        <p><strong>${c.orderCount}</strong> total order(s) (${c.eligibleOrderCount} eligible, ${c.cancelledOrderCount} cancelled) · Total spent: <strong>${money(c.totalSpent)}</strong></p>
        <h3>Saved addresses</h3>
        ${c.addresses?.length
          ? c.addresses.map(a => `<p class="hint">${esc(a.label || 'Home')}: ${esc(a.address)}, ${esc(a.city)}, ${esc(a.state)} ${esc(a.pincode)}</p>`).join('')
          : '<p class="hint">No saved addresses.</p>'}
        <h3>Order history</h3>
        ${table(
          ['Order', 'Date', 'Items', 'Total', 'Payment', 'Status'],
          orders.map(o => `<tr>
            <td>${esc(o.orderNumber)}</td>
            <td>${esc(formatDate(o.createdAt))}</td>
            <td>${(o.orderItems || []).map(i => `${esc(i.name)} (${esc(i.selectedSize)}, ${esc(i.selectedColor)}) × ${i.quantity}`).join('<br>')}</td>
            <td>${money(o.totalAmount)}</td>
            <td>${esc(o.paymentMethod)} (${esc(o.paymentStatus)})</td>
            <td><span class="badge ${esc(o.orderStatus)}">${esc(o.orderStatus)}</span></td>
          </tr>`)
        )}
      </div>`;
      $('#close-cust-detail', box).onclick = () => { box.innerHTML = ''; };
      box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) {
      box.innerHTML = `<div class="card"><p class="error">${esc(err.message)}</p></div>`;
    }
  };

  let debounce;
  $('#cust-q', root).oninput = () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => { page = 1; load(); }, 220);
  };
  $('#cust-status', root).onchange = () => { page = 1; load(); };

  root.addEventListener('click', async e => {
    const { viewCust, toggleCust, active } = e.target.dataset;
    if (viewCust) {
      await showDetails(viewCust);
      return;
    }
    if (toggleCust) {
      const nextActive = active === 'true';
      const msg = nextActive
        ? 'Reactivate this customer account?'
        : 'Deactivate this customer account? Their active sessions will be logged out immediately.';
      if (!confirm(msg)) return;
      e.target.disabled = true;
      try {
        await AdminCustomerAPI.updateStatus(toggleCust, nextActive);
        toast(nextActive ? 'Customer activated' : 'Customer deactivated');
        await load();
        if ($('#cust-detail', root).innerHTML) {
          await showDetails(toggleCust);
        }
      } catch (err) {
        e.target.disabled = false;
        toast(err.message);
      }
    }
  });

  await load();
};

Pages.inventory = async root => {
  let list = [];
  const load = async () => {
    try {
      const res = await ProductAPI.list({ includeInactive: 'true', limit: 100 });
      list = res.products || [];
      draw();
    } catch (err) {
      root.innerHTML = `<p class="error">${esc(err.message)}</p>`;
    }
  };

  const draw = () => {
    const low = list.flatMap(p =>
      (p.stockMatrix || [])
        .filter(e => e.quantity <= LOW)
        .map(e => `${p.name} (${e.size}/${e.color}: ${e.quantity})`)
    );

    const rows = list.flatMap(p => {
      const colors = [...new Set((p.stockMatrix || []).map(e => e.color))];
      if (!colors.length) {
        return [`<tr><td>${esc(p.name)}</td><td colspan="${SIZES.length + 2}">No size/colour stock configured. <a class="link" href="add-product.html?id=${esc(p.id)}">Edit</a></td></tr>`];
      }
      return colors.map(color => {
        const entries = p.stockMatrix.filter(e => e.color === color);
        const rowTotal = entries.reduce((sum, e) => sum + e.quantity, 0);
        return `<tr>
          <td>${esc(p.name)}</td>
          <td>${esc(color)}</td>
          ${SIZES.map(s => {
            const found = entries.find(e => e.size === s);
            return found
              ? `<td><input type="number" min="0" class="stock ${found.quantity <= LOW ? 'low' : ''}" value="${found.quantity}" data-id="${esc(p.id)}" data-size="${esc(s)}" data-color="${esc(color)}" aria-label="${esc(p.name)} ${esc(color)} ${esc(s)}"></td>`
              : '<td>–</td>';
          }).join('')}
          <td>${rowTotal}</td>
        </tr>`;
      });
    });

    root.innerHTML = `<div class="notice">${low.length ? `<strong>${low.length} low-stock variants (${LOW} or fewer):</strong> ${esc(low.slice(0, 8).join(', '))}${low.length > 8 ? '…' : ''}` : 'All size &amp; colour variants are well stocked.'}</div>
      ${table(['Product', 'Colour', ...SIZES, 'Total'], rows)}`;
  };

  root.addEventListener('change', async e => {
    const { id, size, color } = e.target.dataset;
    if (!id) return;
    const quantity = Math.max(0, parseInt(e.target.value, 10) || 0);
    try {
      await ProductAPI.updateStock(id, { size, color, quantity });
      toast('Stock saved');
      await load();
    } catch (err) {
      toast(err.message);
    }
  });

  await load();
};

Pages.coupons = async root => {
  let editingId = '';
  let coupons = [];

  const toDateInput = (iso) => {
    if (!iso) return isoDate(30);
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return isoDate(30);
    return d.toISOString().slice(0, 10);
  };

  const load = async () => {
    root.innerHTML = `<p class="hint">Loading coupons…</p>`;
    try {
      coupons = await CouponAPI.list();
      draw();
    } catch (err) {
      root.innerHTML = `<div class="card"><p class="error">${esc(err.message)}</p></div>`;
    }
  };

  const draw = () => {
    const c = coupons.find(x => x._id === editingId) || {
      code: '',
      description: '',
      discountType: 'percent',
      discount: '',
      minOrderAmount: 0,
      maxDiscountAmount: '',
      expiryDate: isoDate(30),
      usageLimit: '',
      perUserLimit: 1,
      isActive: true,
    };

    root.innerHTML = `<form class="card" id="coupon-form" novalidate>
      <h2>${editingId ? 'Edit coupon ' + esc(c.code) : 'Create coupon'}</h2>
      ${field('code', 'Code', 'text', 'required minlength="3" maxlength="30"', c.code)}
      ${field('description', 'Description (optional)', 'text', 'maxlength="200"', c.description || '')}
      <label>Discount type<select name="discountType">
        <option value="percent" ${c.discountType === 'percent' ? 'selected' : ''}>Percent off (%)</option>
        <option value="flat" ${c.discountType === 'flat' ? 'selected' : ''}>Flat ₹ off</option>
      </select></label>
      ${field('discount', 'Discount value', 'number', 'required min="0.01" step="any"', c.discount)}
      ${field('minOrderAmount', 'Minimum order value (₹)', 'number', 'required min="0"', c.minOrderAmount ?? 0)}
      ${field('maxDiscountAmount', 'Maximum discount limit (₹, optional)', 'number', 'min="0"', c.maxDiscountAmount ?? '')}
      ${field('expiryDate', 'Expiry date', 'date', 'required', toDateInput(c.expiryDate))}
      ${field('usageLimit', 'Total usage limit (blank = unlimited)', 'number', 'min="1" step="1"', c.usageLimit ?? '')}
      ${field('perUserLimit', 'Per-customer limit (blank = unlimited)', 'number', 'min="1" step="1"', c.perUserLimit ?? '')}
      <label class="check"><input type="checkbox" name="isActive" ${c.isActive !== false ? 'checked' : ''}> Active</label>
      <p class="error" id="msg"></p>
      <button class="btn" id="save-coupon">${editingId ? 'Update coupon' : 'Save coupon'}</button>
      ${editingId ? '<button type="button" class="btn ghost" id="cancel">Cancel</button>' : ''}
    </form>
    ${table(
      ['Code', 'Discount', 'Min Order', 'Usage', 'Per User', 'Expiry', 'Status', 'Actions'],
      coupons.map(x => {
        const discountLabel = x.discountType === 'percent'
          ? `${x.discount}%${x.maxDiscountAmount !== null ? ` (max ${money(x.maxDiscountAmount)})` : ''}`
          : money(x.discount);
        const usageLabel = `${x.usedCount || 0} / ${x.usageLimit ?? '∞'}`;
        const perUserLabel = x.perUserLimit ?? '∞';
        const statusBadges = [
          `<span class="badge ${x.isActive ? 'Delivered' : 'Cancelled'}">${x.isActive ? 'Active' : 'Inactive'}</span>`,
          x.isExpired ? '<span class="badge Cancelled">Expired</span>' : '',
          x.isExhausted ? '<span class="badge Placed">Exhausted</span>' : '',
        ].filter(Boolean).join(' ');
        return `<tr>
          <td><strong>${esc(x.code)}</strong>${x.description ? `<br><small>${esc(x.description)}</small>` : ''}</td>
          <td>${discountLabel}</td>
          <td>${money(x.minOrderAmount || 0)}</td>
          <td>${usageLabel}</td>
          <td>${perUserLabel}</td>
          <td>${esc(toDateInput(x.expiryDate))}</td>
          <td>${statusBadges}</td>
          <td>
            <button class="link" data-edit="${esc(x._id)}">Edit</button>
            <button class="link" data-toggle="${esc(x._id)}" data-active="${!x.isActive}">${x.isActive ? 'Deactivate' : 'Activate'}</button>
            <button class="link danger" data-del="${esc(x._id)}">Delete</button>
          </td>
        </tr>`;
      })
    )}`;

    $('#coupon-form', root).onsubmit = async e => {
      e.preventDefault();
      const d = validate(e.target);
      if (!d) return;

      const payload = {
        code: d.code.toUpperCase(),
        description: d.description,
        discountType: d.discountType,
        discount: Number(d.discount),
        minOrderAmount: d.minOrderAmount === '' ? 0 : Number(d.minOrderAmount),
        maxDiscountAmount: d.maxDiscountAmount === '' ? null : Number(d.maxDiscountAmount),
        expiryDate: d.expiryDate,
        usageLimit: d.usageLimit === '' ? null : Number(d.usageLimit),
        perUserLimit: d.perUserLimit === '' ? null : Number(d.perUserLimit),
        isActive: $('[name=isActive]', e.target).checked,
      };

      const btn = $('#save-coupon', root);
      btn.disabled = true;
      $('#msg', root).textContent = '';

      try {
        if (editingId) {
          await CouponAPI.update(editingId, payload);
          toast('Coupon updated');
        } else {
          await CouponAPI.create(payload);
          toast('Coupon created');
        }
        editingId = '';
        coupons = await CouponAPI.list();
        draw();
      } catch (err) {
        $('#msg', root).textContent = err.message;
        btn.disabled = false;
      }
    };

    if ($('#cancel', root)) {
      $('#cancel', root).onclick = () => { editingId = ''; draw(); };
    }
    $$('[data-edit]', root).forEach(b => b.onclick = () => { editingId = b.dataset.edit; draw(); });
    $$('[data-toggle]', root).forEach(b => b.onclick = async () => {
      try {
        await CouponAPI.updateStatus(b.dataset.toggle, b.dataset.active === 'true');
        toast('Coupon status updated');
        coupons = await CouponAPI.list();
        draw();
      } catch (err) {
        toast(err.message);
      }
    });
    $$('[data-del]', root).forEach(b => b.onclick = async () => {
      if (!confirm('Delete this coupon?')) return;
      try {
        await CouponAPI.remove(b.dataset.del);
        toast('Coupon deleted');
        if (editingId === b.dataset.del) editingId = '';
        coupons = await CouponAPI.list();
        draw();
      } catch (err) {
        toast(err.message);
      }
    });
  };

  await load();
};

(async () => {
  const page = document.body.dataset.page;
  const title = ADMIN_NAV.find(n => n[0] === page)[1];
  $('#sidebar').innerHTML = `<a class="brand" href="dashboard.html">MAA BETI <small>Admin</small></a>
    <nav>${ADMIN_NAV.map(([f, t]) => `<a href="${f}.html" class="${f === page ? 'active' : ''}">${t}</a>`).join('')}<a href="../index.html">← View store</a></nav>`;
  $('#top').innerHTML = `<button class="icon" id="toggle" aria-label="Toggle menu">☰</button><h1>${title}</h1>`;
  $('#toggle').onclick = () => document.body.classList.toggle('nav-toggled');

  const root = $('#app');
  const user = await Auth.refresh();
  if (!user || user.role !== 'admin') {
    root.innerHTML = `<div class="card narrow"><h2>Admin access required</h2>
      <p>Please log in with an administrator account to manage products, categories, and inventory.</p>
      <a class="btn block" href="../login.html?next=account.html">Go to Login</a></div>`;
    return;
  }

  Pages[page](root);
})();

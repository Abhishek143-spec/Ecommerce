/* Data layer + API helpers for MAA BETI. */
const Pages = {};
const ROOT = document.body.dataset.root || '';

const PROD_API_BASE = 'https://maa-beti.onrender.com/api';
const isLocalOrigin = () =>
  location.hostname === 'localhost' || location.hostname === '127.0.0.1';

const getApiBase = () => {
  if (window.MB_API_BASE) {
    return String(window.MB_API_BASE).replace(/\/+$/, '');
  }
  if (isLocalOrigin()) {
    return `http://${location.hostname}:5000/api`;
  }
  return PROD_API_BASE;
};

const apiFetch = async (path, options = {}) => {
  const isFormData = options.body instanceof FormData;
  const headers = { ...(options.headers || {}) };
  if (options.body && !isFormData && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const apiBase = getApiBase();
  let res;
  try {
    res = await fetch(`${apiBase}${path}`, {
      ...options,
      headers,
      credentials: 'include',
    });
  } catch {
    if (location.protocol === 'file:') {
      throw new Error('Please open this site with VS Code Live Server (http://127.0.0.1:5500), not as a local file.');
    }
    throw new Error(
      isLocalOrigin()
        ? `Unable to reach the backend server at ${apiBase}. Please make sure it is running on port 5000.`
        : `Unable to reach the server at ${apiBase}. Please try again shortly.`
    );
  }

  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }

  if (!res.ok) {
    const err = new Error(data.message || `Request failed (${res.status}).`);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
};

const DB = {
  get(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem('mb_' + key)); return v ?? fallback; }
    catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('mb_' + key, JSON.stringify(value)); return true; }
    catch { alert('Browser storage is full or blocked. Try a smaller image.'); return false; }
  }
};

const DEFAULT_CATEGORIES = ['Ethnic Wear', 'Western Wear', 'Kurtis', 'Dresses', 'Co-ord Sets', 'Festive Wear'];
const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const COLORS = ['Rose', 'Maroon', 'Teal', 'Indigo', 'Mustard', 'Green', 'Beige', 'Black', 'Plum', 'Rust', 'Ivory', 'Blue'];

/* Normalize a MongoDB Product document (or legacy local item) for frontend pages */
const normalizeProduct = (raw) => {
  if (!raw) return null;
  const id = String(raw._id || raw.id || '');
  const categoryName =
    raw.category && typeof raw.category === 'object' ? raw.category.name : String(raw.category || '');
  const categoryId =
    raw.category && typeof raw.category === 'object' ? String(raw.category._id || '') : String(raw.categoryId || '');

  const rawImages = Array.isArray(raw.images)
    ? raw.images.map((im) =>
        typeof im === 'string'
          ? { url: im, publicId: '' }
          : { url: String(im?.url || ''), publicId: String(im?.publicId || '') }
      ).filter((im) => im.url)
    : [];

  const imageUrls = rawImages.map((im) => im.url);
  if (!imageUrls.length && raw.image) {
    imageUrls.push(raw.image);
    rawImages.push({ url: raw.image, publicId: '' });
  }

  const stockMatrix = Array.isArray(raw.stock)
    ? raw.stock.map((entry) => ({
        size: entry.size,
        color: entry.color,
        quantity: Number(entry.quantity) || 0,
      }))
    : [];

  // Aggregate size -> total qty map for backward compatibility with cart/wishlist helpers
  const sizeStock = {};
  if (stockMatrix.length) {
    stockMatrix.forEach((entry) => {
      sizeStock[entry.size] = (sizeStock[entry.size] || 0) + entry.quantity;
    });
  } else if (raw.stock && typeof raw.stock === 'object' && !Array.isArray(raw.stock)) {
    Object.assign(sizeStock, raw.stock);
  }

  const totalStock =
    typeof raw.totalStock === 'number'
      ? raw.totalStock
      : Object.values(sizeStock).reduce((sum, n) => sum + (Number(n) || 0), 0);

  const price = Number(raw.price) || 0;
  const discountPrice =
    raw.discountPrice !== null && raw.discountPrice !== undefined && raw.discountPrice !== ''
      ? Number(raw.discountPrice)
      : price;

  const sizes = Array.isArray(raw.sizes) && raw.sizes.length ? raw.sizes : Object.keys(sizeStock);
  const colors = Array.isArray(raw.colors) ? raw.colors : [];

  return {
    id,
    _id: id,
    name: raw.name || '',
    description: raw.description || '',
    category: categoryName,
    categoryId,
    price,
    discountPrice,
    rawDiscountPrice: raw.discountPrice ?? null,
    rating: Number(raw.rating) || 0,
    numReviews: Number(raw.numReviews) || 0,
    popularity: Number(raw.popularity) || 0,
    featured: Boolean(raw.featured),
    isActive: raw.isActive !== undefined ? Boolean(raw.isActive) : true,
    sizes,
    colors,
    stock: sizeStock,
    stockMatrix,
    totalStock,
    image: imageUrls[0] || 'images/products/p01-1.svg',
    images: imageUrls.length ? imageUrls : ['images/products/p01-1.svg'],
    rawImages,
    createdAt: raw.createdAt || 0,
  };
};

/* name | category | price | sale price | main colour | other colour | rating | popularity | description */
const SEED = [
  ['Gulaab Anarkali Set', 'Ethnic Wear', 2999, 2199, 'Rose', 'Maroon', 4.8, 320, 'A flowing rayon anarkali with a gold-tone border and a soft, full flare.'],
  ['Neer Straight Kurti', 'Kurtis', 1199, 799, 'Teal', 'Indigo', 4.5, 410, 'Breathable cotton straight kurti with a buttoned placket for everyday wear.'],
  ['Meher Flared Dress', 'Dresses', 1899, 1399, 'Rose', 'Ivory', 4.6, 265, 'A light georgette dress with a cinched waist and scattered motifs.'],
  ['Saanjh Co-ord Set', 'Co-ord Sets', 2299, 1699, 'Beige', 'Black', 4.4, 190, 'Matching top and trousers in a linen blend that moves from desk to dinner.'],
  ['Rang Mahal Lehenga', 'Festive Wear', 5999, 4499, 'Maroon', 'Green', 4.9, 150, 'A festive lehenga with a wide zari-look border and a sheer dupatta.'],
  ['Ivory Weekend Top and Denim', 'Western Wear', 1699, 1199, 'Ivory', 'Black', 4.2, 230, 'A relaxed top paired with straight-fit denim for easy weekends.'],
  ['Haldi Cotton Kurti', 'Kurtis', 1099, 749, 'Mustard', 'Rust', 4.3, 355, 'A cheerful handblock-style cotton kurti with contrast trim.'],
  ['Neelam Anarkali', 'Ethnic Wear', 3299, 2499, 'Indigo', 'Plum', 4.7, 205, 'Deep indigo anarkali with panelled flare, made for evening gatherings.'],
  ['Tulsi Summer Dress', 'Dresses', 1599, 1099, 'Green', 'Beige', 4.1, 175, 'An easy sage dress in soft viscose for warm afternoons.'],
  ['Jamun Lounge Co-ord', 'Co-ord Sets', 1999, 1499, 'Plum', 'Teal', 4.3, 140, 'A plum co-ord with a comfortable waistband and fluid drape.'],
  ['Panna Festive Lehenga', 'Festive Wear', 6499, 4999, 'Green', 'Maroon', 4.8, 120, 'Emerald lehenga with a rich border for weddings and celebrations.'],
  ['Noir City Top and Denim', 'Western Wear', 1799, 1299, 'Black', 'Ivory', 4.4, 280, 'A sleek black top with straight denim that goes with everything.'],
  ['Gulmohar Printed Kurti', 'Kurtis', 999, 699, 'Rose', 'Mustard', 4.0, 390, 'A lightweight printed kurti that washes and wears well.'],
  ['Lavanya Anarkali', 'Ethnic Wear', 3499, 2699, 'Plum', 'Rose', 4.6, 130, 'A graceful lavender-plum anarkali with a gold waistband.'],
  ['Sagar Midi Dress', 'Dresses', 2099, 1599, 'Blue', 'Black', 4.5, 160, 'A navy midi with a flattering A-line fall.'],
  ['Mitti Co-ord Set', 'Co-ord Sets', 2199, 1649, 'Rust', 'Beige', 4.7, 245, 'Earthy rust co-ord in textured cotton.'],
  ['Kesar Celebration Lehenga', 'Festive Wear', 5499, 3999, 'Mustard', 'Rose', 4.6, 115, 'A golden lehenga that brings warmth to every festive photo.'],
  ['Anaar Casual Set', 'Western Wear', 1499, 999, 'Rust', 'Blue', 3.9, 170, 'A bright pomegranate top with everyday denim.'],
  ['Pudina A-line Kurti', 'Kurtis', 1299, 899, 'Green', 'Ivory', 4.2, 215, 'A fresh green A-line kurti with a relaxed fit.'],
  ['Samudra Anarkali', 'Ethnic Wear', 3199, 2399, 'Teal', 'Indigo', 4.5, 185, 'Sea-teal anarkali with fine panel lines and a sweeping hem.'],
  ['Sunehri Day Dress', 'Dresses', 1799, 1249, 'Mustard', 'Teal', 4.3, 200, 'A sunny dress with a neat waist and breezy skirt.'],
  ['Aasmaan Co-ord Set', 'Co-ord Sets', 2399, 1799, 'Blue', 'Ivory', 4.4, 155, 'Powder-blue co-ord with clean tailoring.']
].map((r, i) => {
  const n = String(i + 1).padStart(2, '0');
  const [name, category, price, discountPrice, c1, c2, rating, popularity, description] = r;
  const stock = {};
  ['S', 'M', 'L', 'XL'].forEach((s, j) => stock[s] = (i * 3 + j * 5) % 11 + 2);
  if (i % 7 === 3) stock.XL = 0;
  return {
    id: 'P' + n, name, category, description, price, discountPrice, rating, popularity,
    colors: [c1, c2], stock, sizes: Object.keys(stock),
    image: `images/products/p${n}-1.svg`,
    images: [1, 2, 3].map(v => `images/products/p${n}-${v}.svg`),
    createdAt: i
  };
});

const CategoryAPI = {
  async list({ includeInactive = false } = {}) {
    const qs = includeInactive ? '?includeInactive=true' : '';
    const data = await apiFetch(`/categories${qs}`);
    return data.categories || [];
  },
  async create(payload) {
    const body = payload instanceof FormData ? payload : JSON.stringify(payload);
    const data = await apiFetch('/categories', { method: 'POST', body });
    return data.category;
  },
  async update(id, payload) {
    const body = payload instanceof FormData ? payload : JSON.stringify(payload);
    const data = await apiFetch(`/categories/${encodeURIComponent(id)}`, { method: 'PATCH', body });
    return data.category;
  },
  async remove(id) {
    return apiFetch(`/categories/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
};

const ProductAPI = {
  async list(params = {}) {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        search.set(k, String(v));
      }
    });
    const qs = search.toString() ? `?${search.toString()}` : '';
    const data = await apiFetch(`/products${qs}`);
    return {
      ...data,
      products: (data.products || []).map(normalizeProduct),
    };
  },
  async featured(limit = 4) {
    const data = await apiFetch(`/products/featured?limit=${encodeURIComponent(limit)}`);
    return (data.products || []).map(normalizeProduct);
  },
  async newArrivals(limit = 4) {
    const data = await apiFetch(`/products/new-arrivals?limit=${encodeURIComponent(limit)}`);
    return (data.products || []).map(normalizeProduct);
  },
  async byId(id) {
    const data = await apiFetch(`/products/${encodeURIComponent(id)}`);
    return normalizeProduct(data.product);
  },
  async create(formDataOrJson) {
    const body = formDataOrJson instanceof FormData ? formDataOrJson : JSON.stringify(formDataOrJson);
    const data = await apiFetch('/products', { method: 'POST', body });
    return normalizeProduct(data.product);
  },
  async update(id, formDataOrJson) {
    const body = formDataOrJson instanceof FormData ? formDataOrJson : JSON.stringify(formDataOrJson);
    const data = await apiFetch(`/products/${encodeURIComponent(id)}`, { method: 'PATCH', body });
    return normalizeProduct(data.product);
  },
  async updateStock(id, payload) {
    const data = await apiFetch(`/products/${encodeURIComponent(id)}/stock`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return normalizeProduct(data.product);
  },
  async updateStatus(id, payload) {
    const data = await apiFetch(`/products/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return normalizeProduct(data.product);
  },
  async remove(id) {
    return apiFetch(`/products/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
};

const CouponAPI = {
  async validate(code) {
    return apiFetch('/coupons/validate', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
  },
  async list(params = {}) {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') search.set(k, String(v));
    });
    const qs = search.toString() ? `?${search.toString()}` : '';
    const data = await apiFetch(`/coupons${qs}`);
    return data.coupons || [];
  },
  async create(payload) {
    const data = await apiFetch('/coupons', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return data.coupon;
  },
  async update(id, payload) {
    const data = await apiFetch(`/coupons/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return data.coupon;
  },
  async updateStatus(id, isActive) {
    const data = await apiFetch(`/coupons/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    });
    return data.coupon;
  },
  async remove(id) {
    return apiFetch(`/coupons/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
};

const OrderAPI = {
  async create(payload, idempotencyKey) {
    const headers = {};
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    return apiFetch('/orders', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...payload, idempotencyKey }),
    });
  },
  async myOrders(params = {}) {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') search.set(k, String(v));
    });
    const qs = search.toString() ? `?${search.toString()}` : '';
    return apiFetch(`/orders/my-orders${qs}`);
  },
  async byId(id) {
    const data = await apiFetch(`/orders/${encodeURIComponent(id)}`);
    return data.order;
  },
  async cancel(id, reason = '') {
    return apiFetch(`/orders/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },
  async adminList(params = {}) {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') search.set(k, String(v));
    });
    const qs = search.toString() ? `?${search.toString()}` : '';
    return apiFetch(`/orders${qs}`);
  },
  async updateStatus(id, payload) {
    return apiFetch(`/orders/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  async stats() {
    return apiFetch('/orders/stats');
  },
};

const ReviewAPI = {
  async forProduct(productId, params = {}) {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') search.set(k, String(v));
    });
    const qs = search.toString() ? `?${search.toString()}` : '';
    return apiFetch(`/reviews/product/${encodeURIComponent(productId)}${qs}`);
  },
  async create(payload) {
    return apiFetch('/reviews', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async update(id, payload) {
    return apiFetch(`/reviews/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  async remove(id) {
    return apiFetch(`/reviews/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  async adminList(params = {}) {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') search.set(k, String(v));
    });
    const qs = search.toString() ? `?${search.toString()}` : '';
    return apiFetch(`/reviews${qs}`);
  },
  async moderate(id, { isApproved, moderationNote = '' }) {
    return apiFetch(`/reviews/${encodeURIComponent(id)}/moderate`, {
      method: 'PATCH',
      body: JSON.stringify({ isApproved, moderationNote }),
    });
  },
};

const AdminCustomerAPI = {
  async list(params = {}) {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') search.set(k, String(v));
    });
    const qs = search.toString() ? `?${search.toString()}` : '';
    return apiFetch(`/admin/customers${qs}`);
  },
  async byId(id) {
    return apiFetch(`/admin/customers/${encodeURIComponent(id)}`);
  },
  async orders(id, params = {}) {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') search.set(k, String(v));
    });
    const qs = search.toString() ? `?${search.toString()}` : '';
    return apiFetch(`/admin/customers/${encodeURIComponent(id)}/orders${qs}`);
  },
  async updateStatus(id, isActive) {
    return apiFetch(`/admin/customers/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    });
  },
};

const Products = {
  all: () => DB.get('products', SEED),
  byId: id => Products.all().find(p => p.id === id),
  save(list) { return DB.set('products', list); },
  upsert(p) {
    const list = Products.all();
    const i = list.findIndex(x => x.id === p.id);
    if (i < 0) list.push(p); else list[i] = p;
    return Products.save(list);
  },
  remove(id) { Products.save(Products.all().filter(p => p.id !== id)); },
  totalStock: p => {
    if (typeof p.totalStock === 'number') return p.totalStock;
    if (Array.isArray(p.stockMatrix) && p.stockMatrix.length) {
      return p.stockMatrix.reduce((a, e) => a + (Number(e.quantity) || 0), 0);
    }
    if (Array.isArray(p.stock)) {
      return p.stock.reduce((a, e) => a + (Number(e.quantity) || 0), 0);
    }
    return Object.values(p.stock || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  },
  variantStock: (p, size, color) => {
    if (Array.isArray(p.stockMatrix) && p.stockMatrix.length) {
      const hit = p.stockMatrix.find(
        e => e.size === size && String(e.color).toLowerCase() === String(color).toLowerCase()
      );
      return hit ? hit.quantity : 0;
    }
    return p.stock?.[size] || 0;
  },
  categories: () => DB.get('categories', DEFAULT_CATEGORIES),
  saveCategories: c => DB.set('categories', c),
  adjustStock(items, sign) {
    const list = Products.all();
    items.forEach(it => {
      const p = list.find(x => x.id === it.id);
      if (p && p.stock && it.size in p.stock) {
        p.stock[it.size] = Math.max(0, p.stock[it.size] + sign * it.qty);
      }
    });
    Products.save(list);
  },
  async syncFromApi({ includeInactive = false } = {}) {
    const [prodRes, cats] = await Promise.all([
      ProductAPI.list({ limit: 100, includeInactive: includeInactive ? 'true' : '' }),
      CategoryAPI.list({ includeInactive }),
    ]);
    if (Array.isArray(prodRes.products)) {
      Products.save(prodRes.products);
    }
    if (Array.isArray(cats) && cats.length) {
      Products.saveCategories(cats.map(c => c.name));
    }
    return { products: prodRes.products, categories: cats };
  },
};

const isoDate = offsetDays => {
  const d = new Date(Date.now() + offsetDays * 864e5);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const Coupons = {
  all() {
    let list = DB.get('coupons', null);
    if (!list) {
      list = [
        { code: 'WELCOME10', type: 'percent', value: 10, min: 0, expiry: isoDate(365) },
        { code: 'BETI250', type: 'flat', value: 250, min: 1999, expiry: isoDate(180) }
      ];
      DB.set('coupons', list);
    }
    return list;
  },
  save: list => DB.set('coupons', list),
  check(code, subtotal) {
    const c = Coupons.all().find(x => x.code === String(code).trim().toUpperCase());
    if (!c) return { error: 'That coupon code does not exist.' };
    if (c.expiry < isoDate(0)) return { error: 'This coupon has expired.' };
    if (subtotal < c.min) return { error: `Add items worth at least ₹${c.min} to use this coupon.` };
    const amount = c.type === 'percent' ? Math.round(subtotal * c.value / 100) : c.value;
    return { coupon: c, amount: Math.min(amount, subtotal) };
  }
};

const STATUSES = ['Placed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];

const Orders = {
  all() {
    let list = DB.get('orders', null);
    if (!list) {
      const people = [['Priya Sharma', 'priya@example.com', 'Pune'], ['Neha Patil', 'neha@example.com', 'Thane'], ['Aisha Khan', 'aisha@example.com', 'Mumbai']];
      list = people.map(([name, email, city], i) => {
        const p = SEED[i * 4];
        return {
          id: 'MB' + (1001 + i), date: isoDate(-(i * 31 + 3)), status: ['Processing', 'Shipped', 'Delivered'][i],
          customer: { name, email, phone: '9000000000', address: 'Demo address', city, state: 'Maharashtra', pincode: '400001' },
          items: [{ id: p.id, name: p.name, image: p.image, size: 'M', color: p.colors[0], qty: 1, price: p.discountPrice }],
          subtotal: p.discountPrice, discount: 0, shipping: 0, total: p.discountPrice, payment: 'Cash on Delivery', demo: true
        };
      });
      DB.set('orders', list);
    }
    return list;
  },
  add(order) { DB.set('orders', [order, ...Orders.all()]); },
  setStatus(id, status) {
    const list = Orders.all();
    const o = list.find(x => x.id === id);
    if (!o || o.status === status || o.status === 'Cancelled') return;
    if (status === 'Cancelled' && !o.demo) Products.adjustStock(o.items, 1);
    o.status = status;
    DB.set('orders', list);
  }
};

/* Small shared helpers */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '₹' + Number(n).toLocaleString('en-IN');
const src = path => {
  const s = String(path || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return esc(s);
  if (/^[a-z]+:/i.test(s) || s.startsWith('//') || s.includes('..')) return '';
  return esc(ROOT + s);
};
const param = k => new URLSearchParams(location.search).get(k);

function toast(message) {
  let box = $('#toasts');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toasts';
    box.setAttribute('role', 'status');
    document.body.append(box);
  }
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = message;
  box.append(t);
  setTimeout(() => t.remove(), 3000);
}

/* Returns the form values, or null after showing the first problem. */
function validate(form) {
  const data = {};
  let firstBad = null;
  $$('input, select, textarea', form).forEach(f => {
    if (!f.name || f.type === 'file' || f.type === 'checkbox') return;
    if (f.type === 'radio') { if (f.checked) data[f.name] = f.value; return; }
    const v = f.value.trim();
    let msg = '';
    if (f.required && !v) msg = 'This field is required.';
    else if (v && f.type === 'email' && !/^\S+@\S+\.\S+$/.test(v)) msg = 'Enter a valid email address.';
    else if (v && f.name === 'phone' && !/^[6-9]\d{9}$/.test(v)) msg = 'Enter a 10-digit Indian mobile number.';
    else if (v && f.name === 'pincode' && !/^[1-9]\d{5}$/.test(v)) msg = 'Enter a 6-digit pincode.';
    else if (v && f.minLength > 0 && v.length < f.minLength) msg = `Use at least ${f.minLength} characters.`;
    else if (v && f.type === 'number' && f.min !== '' && Number(v) < Number(f.min)) msg = `Must be at least ${f.min}.`;
    const label = f.closest('label');
    if (label) {
      let e = $('.error', label);
      if (!e) { e = document.createElement('small'); e.className = 'error'; label.append(e); }
      e.textContent = msg;
    }
    f.setAttribute('aria-invalid', Boolean(msg));
    if (msg && !firstBad) firstBad = f;
    data[f.name] = v;
  });
  if (firstBad) { firstBad.focus(); return null; }
  return data;
}

const field = (name, label, type = 'text', extra = 'required', value = '') =>
  `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;

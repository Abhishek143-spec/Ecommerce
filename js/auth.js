/* Authentication via Express backend API (HttpOnly JWT cookie + Fetch API). */
const getAuthApiBase = () => {
  if (typeof getApiBase === 'function') {
    return getApiBase();
  }
  if (window.MB_API_BASE) {
    return String(window.MB_API_BASE).replace(/\/+$/, '');
  }
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    return `http://${location.hostname}:5000/api`;
  }
  return 'https://maa-beti.onrender.com/api';
};

async function apiRequest(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const apiBase = getAuthApiBase();
  let res;
  try {
    res = await fetch(`${apiBase}${path}`, {
      ...options,
      headers,
      credentials: 'include',
    });
  } catch {
    if (location.protocol === 'file:') {
      throw new Error(
        'Please open this site with VS Code Live Server (http://127.0.0.1:5500), not as a local file.'
      );
    }
    throw new Error(
      `Unable to reach the server at ${apiBase}. Make sure the backend is running and ${location.origin} is allowed in CORS_ORIGIN.`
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
}

const USER_CACHE_KEY = 'mb_user';

const setCachedUser = (user) => {
  try {
    if (user) {
      sessionStorage.setItem(USER_CACHE_KEY, JSON.stringify(user));
    } else {
      sessionStorage.removeItem(USER_CACHE_KEY);
    }
  } catch {
    /* storage blocked */
  }
};

const getCachedUser = () => {
  try {
    const raw = sessionStorage.getItem(USER_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const Auth = {
  current() {
    return getCachedUser();
  },
  async refresh() {
    try {
      const data = await apiRequest('/auth/me');
      setCachedUser(data.user || null);
      return data.user || null;
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        setCachedUser(null);
      }
      return null;
    }
  },
  async register({ name, email, phone, password, confirm }) {
    try {
      const data = await apiRequest('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          phone,
          password,
          confirmPassword: confirm,
        }),
      });
      setCachedUser(data.user || null);
      if (typeof Cart !== 'undefined' && Cart.syncGuestToServer) {
        await Cart.syncGuestToServer().catch(() => {});
      }
      if (typeof Wishlist !== 'undefined' && Wishlist.syncGuestToServer) {
        await Wishlist.syncGuestToServer().catch(() => {});
      }
      return '';
    } catch (err) {
      return err.message;
    }
  },
  async login(email, password) {
    try {
      const data = await apiRequest('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setCachedUser(data.user || null);
      if (typeof Cart !== 'undefined' && Cart.syncGuestToServer) {
        await Cart.syncGuestToServer().catch(() => {});
      }
      if (typeof Wishlist !== 'undefined' && Wishlist.syncGuestToServer) {
        await Wishlist.syncGuestToServer().catch(() => {});
      }
      return '';
    } catch (err) {
      return err.message;
    }
  },
  async logout() {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      /* Clear local cache even if backend is unreachable */
    }
    setCachedUser(null);
  },
  async updateProfile(updates) {
    const data = await apiRequest('/auth/me', {
      method: 'PATCH',
      body: JSON.stringify(updates),
    });
    setCachedUser(data.user || null);
    return data.user;
  },
  async changePassword({ currentPassword, newPassword, confirmPassword }) {
    return apiRequest('/auth/change-password', {
      method: 'PATCH',
      body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
    });
  },
  async forgotPassword(email) {
    return apiRequest('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },
  async resetPassword(token, { password, confirmPassword }) {
    return apiRequest(`/auth/reset-password/${encodeURIComponent(token)}`, {
      method: 'POST',
      body: JSON.stringify({ password, confirmPassword }),
    });
  },
  update(user) {
    setCachedUser(user);
    if (user && Array.isArray(user.addresses)) {
      Auth.updateProfile({ addresses: user.addresses }).catch(() => {
        /* keep UI non-blocking if offline */
      });
    }
  },
};

/* Only follow a ?next= value that is one of our own pages. */
const nextPage = () =>
  ['checkout.html', 'orders.html', 'account.html'].includes(param('next'))
    ? param('next')
    : 'account.html';

const renderForgotPassword = (root) => {
  root.innerHTML = `<form class="card narrow" id="forgot-form" novalidate><h1>Reset password</h1>
    <p class="hint">Enter your account email to request a password reset token.</p>
    ${field('email', 'Email', 'email')}
    <p class="error" id="msg"></p>
    <p class="hint" id="info"></p>
    <button class="btn block" id="submit-btn">Send reset token</button>
    <p><button type="button" class="link" id="back-login">← Back to login</button></p></form>`;

  $('#back-login', root).onclick = () => Pages.login(root);

  $('#forgot-form', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = validate(e.target);
    if (!d) return;
    const btn = $('#submit-btn', root);
    btn.disabled = true;
    $('#msg', root).textContent = '';
    $('#info', root).textContent = '';
    try {
      const data = await Auth.forgotPassword(d.email);
      $('#info', root).textContent = data.message;
      if (data.resetToken) {
        renderResetPassword(root, data.resetToken);
      }
    } catch (err) {
      $('#msg', root).textContent = err.message;
    } finally {
      if (btn) btn.disabled = false;
    }
  });
};

const renderResetPassword = (root, presetToken = '') => {
  root.innerHTML = `<form class="card narrow" id="reset-form" novalidate><h1>Set new password</h1>
    <p class="hint">Development mode: reset token pre-filled below. In production this is emailed to you.</p>
    ${field('token', 'Reset token', 'text', 'required', presetToken)}
    ${field('password', 'New password', 'password', 'required minlength="6"')}
    ${field('confirm', 'Confirm new password', 'password')}
    <p class="error" id="msg"></p>
    <button class="btn block" id="submit-btn">Reset password</button>
    <p><button type="button" class="link" id="back-login">← Back to login</button></p></form>`;

  $('#back-login', root).onclick = () => Pages.login(root);

  $('#reset-form', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = validate(e.target);
    if (!d) return;
    if (d.password !== d.confirm) {
      $('#msg', root).textContent = 'Passwords do not match.';
      return;
    }
    const btn = $('#submit-btn', root);
    btn.disabled = true;
    $('#msg', root).textContent = '';
    try {
      await Auth.resetPassword(d.token, { password: d.password, confirmPassword: d.confirm });
      toast('Password reset successfully. Please log in.');
      Pages.login(root);
    } catch (err) {
      $('#msg', root).textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });
};

Pages.login = (root) => {
  root.innerHTML = `<form class="card narrow" novalidate><h1>Welcome back</h1>
    ${field('email', 'Email', 'email')}${field('password', 'Password', 'password')}
    <p class="error" id="msg"></p><button class="btn block" id="submit-btn">Log in</button>
    <p><button type="button" class="link" id="forgot-btn">Forgot password?</button></p>
    <p>New here? <a href="register.html">Create an account</a></p></form>`;

  $('#forgot-btn', root).onclick = () => renderForgotPassword(root);

  $('form', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = validate(e.target);
    if (!d) return;
    const btn = $('#submit-btn', root);
    btn.disabled = true;
    $('#msg', root).textContent = '';
    const err = await Auth.login(d.email, d.password);
    btn.disabled = false;
    if (err) {
      $('#msg', root).textContent = err;
    } else {
      location.href = nextPage();
    }
  });
};

Pages.register = (root) => {
  root.innerHTML = `<form class="card narrow" novalidate><h1>Create account</h1>
    ${field('name', 'Full name')}${field('email', 'Email', 'email')}${field('phone', 'Mobile number', 'tel')}
    ${field('password', 'Password', 'password', 'required minlength="6"')}${field('confirm', 'Confirm password', 'password')}
    <p class="error" id="msg"></p><button class="btn block" id="submit-btn">Register</button>
    <p>Have an account? <a href="login.html">Log in</a></p></form>`;

  $('form', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = validate(e.target);
    if (!d) return;
    if (d.password !== d.confirm) {
      $('#msg', root).textContent = 'Passwords do not match.';
      return;
    }
    const btn = $('#submit-btn', root);
    btn.disabled = true;
    $('#msg', root).textContent = '';
    const err = await Auth.register(d);
    btn.disabled = false;
    if (err) {
      $('#msg', root).textContent = err;
    } else {
      location.href = 'account.html';
    }
  });
};

/* DEMO authentication only. Replace with a server (JWT/sessions, bcrypt) before real use. */
const Auth = {
  users: () => DB.get('users', []),
  current() {
    let email = null;
    try { email = sessionStorage.getItem('mb_session'); } catch { /* storage blocked */ }
    return Auth.users().find(u => u.email === email) || null;
  },
  async hash(text) {
    if (!crypto.subtle) return 'plain:' + btoa(unescape(encodeURIComponent(text)));
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  },
  async register({ name, email, phone, password }) {
    email = email.toLowerCase();
    if (Auth.users().some(u => u.email === email)) return 'An account with this email already exists.';
    DB.set('users', [...Auth.users(), { name, email, phone, password: await Auth.hash(password), addresses: [] }]);
    sessionStorage.setItem('mb_session', email);
    return '';
  },
  async login(email, password) {
    email = email.toLowerCase();
    const h = await Auth.hash(password);
    if (!Auth.users().some(u => u.email === email && u.password === h)) return 'Email or password is incorrect.';
    sessionStorage.setItem('mb_session', email);
    return '';
  },
  logout() { sessionStorage.removeItem('mb_session'); },
  update(user) { DB.set('users', Auth.users().map(u => u.email === user.email ? user : u)); }
};

/* Only follow a ?next= value that is one of our own pages. */
const nextPage = () => ['checkout.html', 'orders.html', 'account.html'].includes(param('next')) ? param('next') : 'account.html';

Pages.login = root => {
  root.innerHTML = `<form class="card narrow" novalidate><h1>Welcome back</h1>
    ${field('email', 'Email', 'email')}${field('password', 'Password', 'password')}
    <p class="error" id="msg"></p><button class="btn block">Log in</button>
    <p>New here? <a href="register.html">Create an account</a></p></form>`;
  $('form', root).addEventListener('submit', async e => {
    e.preventDefault();
    const d = validate(e.target);
    if (!d) return;
    const err = await Auth.login(d.email, d.password);
    if (err) $('#msg').textContent = err; else location.href = nextPage();
  });
};

Pages.register = root => {
  root.innerHTML = `<form class="card narrow" novalidate><h1>Create account</h1>
    <p class="hint">Demo only: please do not use a real password.</p>
    ${field('name', 'Full name')}${field('email', 'Email', 'email')}${field('phone', 'Mobile number', 'tel')}
    ${field('password', 'Password', 'password', 'required minlength="6"')}${field('confirm', 'Confirm password', 'password')}
    <p class="error" id="msg"></p><button class="btn block">Register</button>
    <p>Have an account? <a href="login.html">Log in</a></p></form>`;
  $('form', root).addEventListener('submit', async e => {
    e.preventDefault();
    const d = validate(e.target);
    if (!d) return;
    const err = d.password !== d.confirm ? 'Passwords do not match.' : await Auth.register(d);
    if (err) $('#msg').textContent = err; else location.href = 'account.html';
  });
};

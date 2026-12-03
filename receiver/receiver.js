const $ = (selector) => document.querySelector(selector);
const sessionKey = 'campus-safety-sos.account';
let session = null;
let account = null;
let refreshTask = null;
let stopStudent = null;
let timer = null;
let rendered = '';
let generation = 0;
let responseErrorId = null;
const responding = new Set();
const timestamp = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'medium',
});
const relativeTime = new Intl.RelativeTimeFormat('id-ID', { numeric: 'always' });

async function request(path, options, credentials) {
  const headers = {};
  if (credentials?.token) headers.Authorization = 'Bearer ' + credentials.token;
  if (options.body) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api' + path, {
    method: options.method || 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(path === '/session' ? 20000 : 8000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const error = new Error(data?.error || 'Backend demo sedang tidak dapat dihubungi.');
    error.status = response.ok ? 502 : response.status;
    throw error;
  }
  return data;
}

function rememberAccount() {
  try {
    if (session && account) sessionStorage.setItem(sessionKey, JSON.stringify({ session, account }));
    else sessionStorage.removeItem(sessionKey);
  } catch {
    // Signing in still works when tab storage is unavailable.
  }
}

async function api(path, options = {}) {
  const owner = generation;
  const previous = session;
  try {
    return await request(path, options, previous);
  } catch (error) {
    if (error.status !== 401 || path.startsWith('/session') ||
        owner !== generation || !previous?.refreshToken) throw error;
    if (session === previous) {
      const task = refreshTask ??= request('/session/refresh', {
        method: 'POST', body: { refreshToken: previous.refreshToken },
      }).then((updated) => {
        if (owner !== generation) return;
        session = updated;
        rememberAccount();
      });
      try {
        await task;
      } finally {
        if (refreshTask === task) refreshTask = null;
      }
    }
    if (owner !== generation || !session) throw error;
    return request(path, options, session);
  }
}

function signOut() {
  generation += 1;
  clearTimeout(timer);
  stopStudent?.();
  stopStudent = null;
  session = null;
  account = null;
  refreshTask = null;
  rememberAccount();
  rendered = '';
  responding.clear();
  responseFeedback('');
  $('#student').hidden = true;
  $('#inbox').hidden = true;
  $('#signin').hidden = false;
  $('#alerts').replaceChildren();
  $('#live-count').textContent = '';
  $('#login-status').hidden = true;
  $('#password').value = '';
  $('#email').focus();
  document.title = 'Campus Safety SOS';
}

function requireSignIn(message = 'Sesi berakhir. Masuk kembali dengan akun yang sama untuk melanjutkan.') {
  const email = account?.email;
  signOut();
  if (email) $('#email').value = email;
  $('#login-status').hidden = false;
  $('#login-status').textContent = message;
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function responseFeedback(text, id = null) {
  responseErrorId = id;
  const feedback = $('#response-feedback');
  feedback.hidden = !text;
  feedback.textContent = text;
  feedback.classList.toggle('error', id !== null);
}

async function respond(id, button) {
  if (responding.has(id)) return;
  const owner = generation;
  responding.add(id);
  button.setAttribute('aria-disabled', 'true');
  responseFeedback('');
  try {
    await api('/inbox/' + id + '/respond', { method: 'POST' });
    if (owner === generation) responseFeedback('Tanggapan tercatat.');
  } catch (error) {
    if (owner !== generation) return;
    if (error.status === 401) requireSignIn();
    else if (document.getElementById(button.id)) {
      responseFeedback(error.status ? error.message : 'Tanggapan belum tercatat. Coba lagi.', id);
    }
  } finally {
    if (owner === generation) {
      responding.delete(id);
      const current = document.getElementById(button.id);
      current?.removeAttribute('aria-disabled');
    }
  }
}

function updateLocationAges() {
  const now = Date.now();
  for (const time of $('#alerts').querySelectorAll('time')) {
    const seconds = Math.max(0, Math.floor((now - Date.parse(time.dateTime)) / 1000));
    const [elapsed, unit] = seconds < 60 ? [seconds, 'second']
      : seconds < 3600 ? [Math.floor(seconds / 60), 'minute']
      : seconds < 86400 ? [Math.floor(seconds / 3600), 'hour']
      : [Math.floor(seconds / 86400), 'day'];
    const label = elapsed === 0 ? 'Baru saja diperbarui' : 'Diperbarui ' + relativeTime.format(-elapsed, unit);
    if (time.textContent !== label) time.textContent = label;
  }
}

function alertCard(alert, canRespond) {
  const finished = alert.status === 'finished';
  const card = element('article', '', 'alert' + (finished ? ' finished' : ''));
  card.id = 'sos-' + alert.id;
  card.tabIndex = -1;
  const summary = element('div', '', 'alert-head');
  summary.append(
    element('h2', alert.senderName),
    element('span', finished ? 'SOS selesai' : 'SOS aktif', 'alert-state'),
  );
  const meta = element('p', 'Kejadian ' + timestamp.format(new Date(alert.occurredAt)) +
    ' · Masuk ' + timestamp.format(new Date(alert.receivedAt)), 'alert-meta');
  card.append(summary, meta);
  if (alert.senderPhone) card.append(element('p', 'Telepon uji ' + alert.senderPhone, 'alert-meta'));
  if (alert.respondedAt) {
    card.append(element('p', 'Petugas kampus mulai menanggapi', 'response-label'));
  } else if (!finished && canRespond) {
    const button = element('button', 'Saya tanggapi', 'primary response-action');
    button.type = 'button';
    button.id = 'respond-' + alert.id;
    if (responding.has(alert.id)) button.setAttribute('aria-disabled', 'true');
    button.addEventListener('click', () => void respond(alert.id, button));
    card.append(button);
  }
  const location = element('div', '', 'location');
  const position = alert.location;
  if (!position) {
    location.append(element('p', 'Koordinat belum tersedia.'));
  } else {
    const label = position.latitude.toFixed(5) + ', ' + position.longitude.toFixed(5);
    const time = element('time', '', 'location-age');
    time.dateTime = position.observedAt;
    time.title = timestamp.format(new Date(position.observedAt));
    location.append(
      time,
      element('p', 'Akurasi sekitar ' + Math.round(position.accuracy) + ' m' +
        (position.accuracy > 50 ? ' · perkiraan' : ''), 'alert-meta'),
    );
    const map = element('a', 'Buka di peta', 'map-link');
    map.id = 'map-' + alert.id;
    map.href = 'https://www.google.com/maps/search/?api=1&query=' +
      encodeURIComponent(position.latitude + ',' + position.longitude);
    map.target = '_blank';
    map.rel = 'noopener noreferrer';
    location.append(
      map,
      element('p', label, 'coords'),
      element('p', (position.inCampus ? 'Di dalam' : 'Di luar') +
        ' area kampus uji · ' + position.distanceToPost + ' m dari pos uji', 'alert-meta'),
    );
  }
  card.append(location);
  return card;
}

function connection(text, state) {
  const status = $('#connection');
  if (status.textContent !== text) status.textContent = text;
  status.className = 'connection ' + state;
}

async function refresh(owner) {
  try {
    const { alerts, canRespond } = await api('/inbox');
    if (owner !== generation) return;
    connection('Terhubung ke backend demo', 'online');
    const canonical = JSON.stringify({ alerts, canRespond });
    if (canonical === rendered) return;
    rendered = canonical;
    const active = alerts.filter((alert) => alert.status === 'active');
    const history = alerts.filter((alert) => alert.status === 'finished');
    $('#live-count').textContent = active.length + ' SOS aktif';
    document.title = active.length ? '(' + active.length + ') SOS aktif · Campus Safety'
      : 'Penerima SOS · Campus Safety';
    const focused = document.activeElement;
    const focusedCard = focused?.closest('#alerts article');
    $('#alerts').replaceChildren(...(alerts.length
      ? [...active, ...history].map((alert) => alertCard(alert, canRespond))
      : [element('p', 'Belum ada SOS untuk akun ini.', 'empty')]));
    if (focusedCard) {
      const target = document.getElementById(focused.id) ?? document.getElementById(focusedCard.id);
      target?.focus({ preventScroll: true });
    }
    if (responseErrorId && !document.getElementById('respond-' + responseErrorId)) responseFeedback('');
  } catch (error) {
    if (owner !== generation) return;
    if (error.status === 401 || error.status === 403) {
      requireSignIn(error.status === 403 ? 'Akses penerima sudah berubah. Masuk kembali.' : undefined);
      return;
    }
    connection('Sambungan terputus. Mencoba kembali…', 'offline');
  } finally {
    if (owner === generation) {
      updateLocationAges();
      timer = setTimeout(() => refresh(owner), 2000);
    }
  }
}

function showAccount(profile) {
  if (!['student', 'contact', 'campus'].includes(profile?.role)) {
    throw new Error('Peran akun ini tidak didukung.');
  }
  account = profile;
  rememberAccount();
  const owner = ++generation;
  $('#signin').hidden = true;
  $('#password').value = '';
  if (profile.role === 'student') {
    $('#student').hidden = false;
    document.title = 'Permintaan bantuan · Campus Safety';
    stopStudent = startStudentView(profile, api, rememberAccount, requireSignIn);
    return;
  }
  $('#recipient').textContent = profile.name;
  $('#inbox').hidden = false;
  connection('Memuat permintaan…', '');
  void refresh(owner);
}

$('#logout').addEventListener('click', signOut);
$('#student-logout').addEventListener('click', signOut);
for (const button of document.querySelectorAll('[data-account]')) {
  button.addEventListener('click', () => {
    $('#email').value = button.dataset.account + '@example.test';
    $('#password').value = 'CampusDemo2026!';
    $('#submit').focus();
  });
}
$('#login').addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = $('#submit');
  const message = $('#login-status');
  if (submit.disabled) return;
  submit.disabled = true;
  message.hidden = true;
  try {
    session = await api('/session', {
      method: 'POST',
      body: { email: $('#email').value, password: $('#password').value },
    });
    showAccount(await api('/me'));
  } catch (error) {
    session = null;
    account = null;
    rememberAccount();
    message.hidden = false;
    message.textContent = error.status ? error.message
      : (error instanceof TypeError || error.name === 'TimeoutError'
        ? 'Backend demo belum dapat dihubungi.' : error.message);
  } finally {
    submit.disabled = false;
  }
});

try {
  const saved = JSON.parse(sessionStorage.getItem(sessionKey));
  if (saved?.session?.token && saved?.account?.uid) {
    session = saved.session;
    showAccount(saved.account);
  }
} catch {
  signOut();
}

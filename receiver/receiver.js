const $ = (selector) => document.querySelector(selector);
let token = null;
let timer = null;
let rendered = '';
let generation = 0;
const timestamp = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'medium',
});

async function api(path, options = {}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (options.body) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api' + path, {
    method: options.method || 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(path === '/session' ? 20000 : 8000),
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || 'Backend demo sedang tidak dapat dihubungi.');
    error.status = response.status;
    throw error;
  }
  return data;
}

function signOut() {
  generation += 1;
  clearTimeout(timer);
  token = null;
  rendered = '';
  $('#inbox').hidden = true;
  $('#signin').hidden = false;
  $('#alerts').replaceChildren();
  $('#live-count').textContent = '';
  $('#login-status').hidden = true;
  $('#password').value = '';
  $('#email').focus();
  document.title = 'Penerima SOS · Campus Safety';
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function alertCard(alert) {
  const finished = alert.status === 'finished';
  const card = element('article', '', 'alert' + (finished ? ' finished' : ''));
  const summary = element('div', '', 'alert-head');
  summary.append(
    element('h2', alert.senderName),
    element('span', finished ? 'SOS selesai' : 'SOS aktif', 'alert-state'),
  );
  const meta = element('p', 'Kejadian ' + timestamp.format(new Date(alert.occurredAt)) +
    ' · Masuk ' + timestamp.format(new Date(alert.receivedAt)), 'alert-meta');
  card.append(summary, meta);
  if (alert.senderPhone) card.append(element('p', 'Telepon uji ' + alert.senderPhone, 'alert-meta'));
  const location = element('div', '', 'location');
  const position = alert.location;
  if (!position) {
    location.append(element('p', 'Koordinat belum tersedia.'));
  } else {
    const label = position.latitude.toFixed(5) + ', ' + position.longitude.toFixed(5);
    location.append(
      element('p', label, 'coords'),
      element('p', 'Akurasi sekitar ' + Math.round(position.accuracy) + ' m' +
        (position.accuracy > 50 ? ' · perkiraan' : '') + ' · Diperbarui ' +
        timestamp.format(new Date(position.observedAt)), 'alert-meta'),
      element('p', (position.inCampus ? 'Di dalam' : 'Di luar') +
        ' area kampus uji · ' + position.distanceToPost + ' m dari pos uji', 'alert-meta'),
    );
    const map = element('a', 'Buka di peta', 'map-link');
    map.href = 'https://www.google.com/maps/search/?api=1&query=' +
      encodeURIComponent(position.latitude + ',' + position.longitude);
    map.target = '_blank';
    map.rel = 'noopener noreferrer';
    location.append(map);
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
    const { alerts } = await api('/inbox');
    if (owner !== generation) return;
    connection('Terhubung ke backend demo', 'online');
    const canonical = JSON.stringify(alerts);
    if (canonical === rendered) return;
    rendered = canonical;
    const active = alerts.filter((alert) => alert.status === 'active');
    const history = alerts.filter((alert) => alert.status === 'finished');
    $('#live-count').textContent = active.length + ' SOS aktif';
    document.title = active.length ? '(' + active.length + ') SOS aktif · Campus Safety'
      : 'Penerima SOS · Campus Safety';
    $('#alerts').replaceChildren(...(alerts.length ? [...active, ...history].map(alertCard)
      : [element('p', 'Belum ada SOS untuk akun ini.', 'empty')]));
  } catch (error) {
    if (owner !== generation) return;
    if (error.status === 401) {
      signOut();
      $('#login-status').hidden = false;
      $('#login-status').textContent = 'Sesi berakhir. Masuk kembali.';
      return;
    }
    connection('Sambungan terputus. Mencoba kembali…', 'offline');
  } finally {
    if (owner === generation) timer = setTimeout(() => refresh(owner), 2000);
  }
}

$('#logout').addEventListener('click', signOut);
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
  submit.disabled = true;
  message.hidden = true;
  try {
    const session = await api('/session', {
      method: 'POST',
      body: { email: $('#email').value, password: $('#password').value },
    });
    token = session.token;
    const profile = await api('/me');
    if (profile.role === 'student') throw new Error('Gunakan akun kontak atau petugas uji.');
    $('#recipient').textContent = profile.name;
    $('#signin').hidden = true;
    $('#password').value = '';
    $('#inbox').hidden = false;
    connection('Memuat permintaan…', '');
    refresh(++generation);
  } catch (error) {
    token = null;
    message.hidden = false;
    message.textContent = error.status ? error.message
      : (error instanceof TypeError || error.name === 'TimeoutError'
        ? 'Backend demo belum dapat dihubungi.' : error.message);
  } finally {
    submit.disabled = false;
  }
});

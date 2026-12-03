const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { password } = require('../server/demo-data');

const origin = process.env.CAMPUS_TEST_ORIGIN;
const selection = 'campus-safety-sos.student.student.selected';
const outbox = 'campus-safety-sos.student.student.outbox.';

async function signIn(page, account, heading) {
  await page.getByRole('button', { name: 'Isi akun ' + account + ' uji', exact: true }).click();
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await page.getByRole('heading', { name: heading, exact: true }).waitFor();
}

const send = (page) => page.getByRole('button', { name: /Minta bantuan/ }).click();
const pending = (page) => page.getByRole('heading', { name: 'Menunggu koneksi' }).waitFor();
const selected = (page) => page.evaluate((key) => sessionStorage.getItem(key), selection);

test('web roles and SOS recovery through the Firebase emulators', { timeout: 145000 }, async (t) => {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  const browser = await chromium.launch(
    process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
  );
  t.after(() => browser.close());
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    permissions: ['geolocation'],
    geolocation: { latitude: -7.9608, longitude: 112.6174, accuracy: 12 },
  });
  const page = await context.newPage();
  await page.goto(origin);
  await signIn(page, 'mahasiswa', 'Permintaan bantuan');

  await send(page);
  await page.getByRole('button', { name: 'Batalkan SOS' }).click();
  await page.getByText('Pengiriman SOS dibatalkan.', { exact: true }).waitFor();

  let transport = 'offline';
  let statusReadFails = false;
  await page.route('**/api/sos/**', async (route) => {
    if (transport === 'offline') await route.abort('internetdisconnected');
    else if (transport === 'expired') {
      await route.fulfill({ status: 401, json: { error: 'Sesi berakhir.' } });
    } else if (statusReadFails && route.request().method() === 'GET') {
      await route.fulfill({ status: 503, json: { error: 'Status belum tersedia.' } });
    } else {
      await route.continue();
    }
  });
  await page.route('**/api/session/refresh', (route) =>
    route.fulfill({ status: 401, json: { error: 'Sesi berakhir.' } }));
  await send(page);
  await pending(page);
  const id = await selected(page);
  assert.match(id, /^[a-f0-9]{32}$/);

  await page.reload();
  await pending(page);
  assert.equal(await selected(page), id);
  transport = 'expired';
  await page.getByText(/Sesi berakhir. Masuk kembali/).waitFor();
  transport = 'online';
  await signIn(page, 'mahasiswa', 'Permintaan bantuan');
  await page.getByRole('heading', { name: 'SOS aktif', exact: true }).waitFor();
  assert.equal(await selected(page), id);

  statusReadFails = true;
  await context.setGeolocation({ latitude: -7.961, longitude: 112.6181, accuracy: 8 });
  await page.getByText('-7.96100, 112.61810', { exact: true }).waitFor();
  statusReadFails = false;
  const recipientContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const contact = await recipientContext.newPage();
  await contact.goto(origin);
  await signIn(contact, 'kontak', 'Kotak masuk SOS');
  await contact.getByText('SOS aktif', { exact: true }).waitFor();
  assert.equal(await contact.getByRole('button', { name: 'Saya tanggapi' }).count(), 0);
  await contact.close();
  const operator = await recipientContext.newPage();
  await operator.goto(origin);
  await signIn(operator, 'petugas', 'Kotak masuk SOS');
  const alert = operator.locator('article').filter({
    has: operator.getByText('-7.96100, 112.61810', { exact: true }),
  });
  await alert.getByText('Akurasi sekitar 8 m', { exact: true }).waitFor();
  assert.match(await alert.locator('.location-age').innerText(), /diperbarui/i);
  await alert.getByRole('link', { name: 'Buka di peta' }).waitFor();
  const respond = alert.getByRole('button', { name: 'Saya tanggapi' });
  const inboxRoute = '**/api/inbox';
  await operator.route(inboxRoute, (route) =>
    route.fulfill({ status: 503, json: { error: 'Kotak masuk belum tersedia.' } }));
  await operator.route('**/api/inbox/*/respond', async (route) => {
    const result = await route.fetch();
    assert.equal(result.status(), 200);
    await route.abort('connectionreset');
  });
  await respond.press('Enter');
  const missingReceipt = operator.getByText('Tanggapan belum tercatat. Coba lagi.', { exact: true });
  await missingReceipt.waitFor();
  await operator.unroute(inboxRoute);
  await alert.getByText('Petugas kampus mulai menanggapi', { exact: true }).waitFor();
  await missingReceipt.waitFor({ state: 'hidden' });
  assert.equal(await alert.evaluate((card) => card === document.activeElement), true);
  await page.bringToFront();
  await page.getByText('Petugas kampus mulai menanggapi', { exact: true }).waitFor();
  transport = 'offline';
  await page.reload();
  await page.getByText('Petugas kampus mulai menanggapi', { exact: true }).waitFor();
  transport = 'online';
  const mirror = await context.newPage();
  await mirror.goto(origin);
  await signIn(mirror, 'mahasiswa', 'Permintaan bantuan');
  await mirror.getByRole('heading', { name: 'SOS aktif', exact: true }).waitFor();
  await mirror.evaluate(() => Object.defineProperty(document, 'hidden', { configurable: true, value: true }));
  const bufferedRead = Promise.withResolvers();
  const readGate = Promise.withResolvers();
  await page.route('**/api/sos/' + id, async (route) => {
    if (route.request().method() === 'GET') {
      bufferedRead.resolve();
      await readGate.promise;
    }
    await route.fallback();
  });
  try {
    await bufferedRead.promise;
    await page.getByRole('button', { name: 'Akhiri SOS', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Akhiri SOS', exact: true }).click();
    await page.getByRole('heading', { name: 'SOS selesai', exact: true }).waitFor({ timeout: 6000 });
  } finally {
    readGate.resolve();
  }
  await alert.getByText('SOS selesai', { exact: true }).waitFor();
  assert.equal(await respond.count(), 0);
  await recipientContext.close();

  const auth = await page.request.post(origin + '/api/session', {
    data: { email: 'petugas@example.test', password },
  });
  assert.equal(auth.status(), 200);
  const headers = { Authorization: 'Bearer ' + (await auth.json()).token };
  const receipt = await page.request.get(origin + '/api/inbox', { headers });
  const matches = (await receipt.json()).alerts.filter((alert) => alert.id === 'student_' + id);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].status, 'finished');
  assert.equal(matches[0].location.longitude, 112.6181);

  await send(page);
  await page.getByRole('heading', { name: 'SOS aktif', exact: true }).waitFor();
  assert.notEqual(await selected(page), id);
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), outbox + id), null);
  await mirror.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await mirror.getByRole('heading', { name: 'SOS selesai', exact: true }).waitFor();
  assert.equal(await mirror.getByRole('button', { name: 'Keluar', exact: true }).isEnabled(), true);
  await mirror.close();
  await page.getByRole('button', { name: 'Akhiri SOS', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Akhiri SOS', exact: true }).click();
  await page.getByRole('heading', { name: 'SOS selesai', exact: true }).waitFor();

  for (const [role, name] of [['kontak', 'Raka (Kontak darurat)'], ['petugas', 'Petugas kampus uji']]) {
    await page.getByRole('button', { name: 'Keluar', exact: true }).click();
    await signIn(page, role, 'Kotak masuk SOS');
    await page.locator('#recipient').getByText(name, { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: /Minta bantuan/ }).isVisible(), false);
  }
  await page.route('**/api/inbox', (route) => route.fulfill({ status: 403, json: { error: 'Akses ditolak.' } }));
  await page.getByText('Akses penerima sudah berubah. Masuk kembali.', { exact: true }).waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Kotak masuk SOS' }).isVisible(), false);

  const tabs = await browser.newContext({
    permissions: ['geolocation'], geolocation: { latitude: -7.96, longitude: 112.61, accuracy: 20 },
  });
  const first = await tabs.newPage();
  const second = await tabs.newPage();
  for (const tab of [first, second]) {
    await tab.goto(origin);
    await signIn(tab, 'mahasiswa', 'Permintaan bantuan');
    await tab.route('**/api/sos/**', (route) => route.abort('internetdisconnected'));
  }
  await Promise.all([send(first), send(second)]);
  await Promise.all([pending(first), pending(second)]);
  const ids = await Promise.all([selected(first), selected(second)]);
  assert.match(ids[0], /^[a-f0-9]{32}$/);
  assert.match(ids[1], /^[a-f0-9]{32}$/);
  assert.notEqual(ids[0], ids[1]);
  await Promise.all([first.reload(), second.reload()]);
  await Promise.all([pending(first), pending(second)]);
  assert.deepEqual(await Promise.all([selected(first), selected(second)]), ids);
  const stored = await first.evaluate(({ key, ids }) => ids.map((id) =>
    JSON.parse(localStorage.getItem(key + id)).id), { key: outbox, ids });
  assert.deepEqual(stored, ids);
  await first.close();
  const futureId = 'b0'.repeat(16);
  await second.evaluate(({ key, id }) => {
    localStorage.setItem(key + id, JSON.stringify({
      id, status: 'pending', occurredAt: new Date(Date.now() + 600000).toISOString(), location: null,
    }));
  }, { key: outbox, id: futureId });
  const rejected = second.waitForResponse((response) =>
    response.url() === origin + '/api/sos/' + futureId && response.status() === 400);
  const recovered = second.waitForResponse((response) =>
    response.url() === origin + '/api/sos/' + ids[0] && response.ok());
  await second.unroute('**/api/sos/**');
  await second.evaluate(() => window.dispatchEvent(new Event('online')));
  await rejected;
  assert.equal((await (await recovered).json()).status, 'active');
  await second.getByRole('heading', { name: 'SOS aktif', exact: true }).waitFor();
  await second.getByRole('button', { name: 'Akhiri SOS', exact: true }).click();
  await second.getByRole('dialog').getByRole('button', { name: 'Akhiri SOS', exact: true }).click();
  await second.getByRole('heading', { name: 'SOS selesai', exact: true }).waitFor();
});

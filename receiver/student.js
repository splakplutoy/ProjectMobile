function startStudentView(profile, api, rememberAccount, requireSignIn) {
  const root = document.querySelector('#student');
  const element = (id) => root.querySelector('#student-' + id);
  const listeners = new AbortController();
  const outbox = studentOutbox(profile.uid);
  const dialog = element('finish-dialog');
  const secureLocation = window.isSecureContext && !!navigator.geolocation;
  const status = {
    idle: ['Siap mengirim SOS', 'Kontak darurat dan petugas uji dapat membuka SOS di kotak masuk.'],
    locating: ['Mengambil lokasi', 'SOS tetap dikirim jika lokasi belum tersedia.'],
    pending: ['Menunggu koneksi', 'SOS tersimpan di perangkat dan dikirim ulang saat koneksi pulih.'],
    active: ['SOS aktif', 'Server sudah menyimpan SOS untuk penerima yang dipilih.'],
    closing: ['Menunggu konfirmasi akhir', 'Pembaruan lokasi berhenti. Status akhir dikirim saat koneksi tersedia.'],
    finished: ['SOS selesai', 'Pembaruan lokasi telah dihentikan.'],
  };
  let incident = null;
  let countdown = null;
  let seconds = 0;
  let syncing = false;
  let readingStatus = false;
  let stopped = false;
  let nextUpdate = 0;
  let notice = '';
  let contacts = new Set(profile.contactIds);
  try {
    incident = outbox.restore();
    if (incident?.status === 'locating') {
      incident.status = 'pending';
      persist();
    }
  } catch {
    notice = 'Penyimpanan SOS di browser belum tersedia.';
  }

  function persist() {
    incident = outbox.save(incident);
  }

  function distance(from, to) {
    const rad = (value) => value * Math.PI / 180;
    const a = Math.sin(rad(to.latitude - from.latitude) / 2) ** 2
      + Math.cos(rad(from.latitude)) * Math.cos(rad(to.latitude))
        * Math.sin(rad(to.longitude - from.longitude) / 2) ** 2;
    return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
  }

  function render() {
    const phase = incident?.status ?? 'idle';
    const canStart = !seconds && !syncing && (phase === 'idle' || phase === 'finished');
    element('name').textContent = profile.name;
    element('recipients').textContent = contacts.size + ' kontak pribadi · Petugas kampus uji';
    element('send').hidden = !canStart;
    element('resume').hidden = true;
    if (canStart) {
      try { element('resume').hidden = !outbox.pending(incident?.id).length; } catch { /* Storage may be blocked. */ }
    }
    element('countdown').hidden = !seconds;
    const secondsLabel = seconds + ' detik';
    if (seconds && element('seconds').textContent !== secondsLabel) {
      element('seconds').textContent = secondsLabel;
    }
    element('finish').hidden = phase !== 'active' && phase !== 'pending';
    element('logout').disabled = !canStart;
    const title = status[phase][0];
    if (element('status').textContent !== title) element('status').textContent = title;
    const detail = phase === 'active' && incident.respondedAt
      ? 'Petugas kampus mulai menanggapi'
      : status[phase][1];
    if (element('status-detail').textContent !== detail) {
      element('status-detail').textContent = detail;
    }
    element('notice').textContent = notice;
    element('notice').hidden = !notice;
    element('location-help').hidden = secureLocation;
    element('location-help').textContent = 'Alamat HTTP jaringan lokal membatasi akses lokasi di browser. SOS tetap bisa dikirim.';
    element('location').hidden = !incident;
    const position = incident?.location;
    element('coordinates').textContent = position
      ? position.latitude.toFixed(5) + ', ' + position.longitude.toFixed(5)
      : 'Koordinat belum tersedia.';
    element('accuracy').textContent = position
      ? 'Akurasi sekitar ' + Math.round(position.accuracy) + ' m'
      : '';
    element('campus').textContent = position && profile.campus
      ? (distance(position, profile.campus.center) <= profile.campus.radiusMeters ? 'Di dalam' : 'Di luar')
        + ' area kampus uji · ' + Math.round(distance(position, profile.campus.post)) + ' m dari pos uji'
      : '';
  }

  function getLocation() {
    if (!secureLocation) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timeout = setTimeout(() => resolve(null), 7500);
      navigator.geolocation.getCurrentPosition((position) => {
        clearTimeout(timeout);
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          observedAt: new Date(position.timestamp).toISOString(),
        });
      }, () => {
        clearTimeout(timeout);
        resolve(null);
      }, { enableHighAccuracy: true, timeout: 7000, maximumAge: 0 });
    });
  }

  function refreshStored() {
    if (!incident) return;
    try {
      const latest = outbox.latest(incident);
      const changed = latest.status !== incident.status ||
        latest.respondedAt !== incident.respondedAt ||
        latest.location?.observedAt !== incident.location?.observedAt;
      incident = latest;
      if (changed) render();
    } catch { /* Keep the in-memory incident when storage is unavailable. */ }
  }

  async function sendStored(entry) {
    const route = '/sos/' + entry.id;
    const result = entry.status === 'closing'
      ? await api(route + '/finish', { method: 'POST' })
      : await api(route, {
        method: 'POST', body: { occurredAt: entry.occurredAt, location: entry.location },
      });
    return { ...entry, status: result.status };
  }

  function isActiveIncident(id) {
    return !stopped && incident?.id === id && incident.status === 'active';
  }

  function receiveActiveState(id, result, location) {
    if (stopped) return;
    refreshStored();
    if (!isActiveIncident(id)) return;
    const previousResponse = incident.respondedAt;
    const respondedAt = result.respondedAt ?? previousResponse;
    if (!location && result.status === 'active' && respondedAt === previousResponse) return;
    if (location && result.status === 'active') incident.location = location;
    incident.status = result.status;
    incident.respondedAt = respondedAt;
    try {
      persist();
    } catch (error) {
      incident.respondedAt = previousResponse;
      throw error;
    }
  }

  function syncError(error) {
    if (error.status === 401) requireSignIn();
    else notice = error.status ? error.message : 'Sambungan terputus. Mencoba kembali…';
  }

  async function readActiveState(id) {
    if (readingStatus) return;
    readingStatus = true;
    try {
      const result = await api('/sos/' + id);
      if (!isActiveIncident(id)) return;
      receiveActiveState(id, result);
      notice = '';
    } catch (error) {
      if (isActiveIncident(id)) syncError(error);
    } finally {
      readingStatus = false;
      if (!stopped) render();
    }
  }

  async function sync() {
    if (stopped || syncing) return;
    refreshStored();
    if (document.hidden) return;
    const phase = incident?.status;
    let queued = [];
    try {
      queued = outbox.pending(incident?.id).filter((entry) =>
        entry.status === 'pending' || entry.status === 'closing' ||
        (entry.status === 'locating' && Date.now() - Date.parse(entry.occurredAt) > 8000));
    } catch { /* The open incident can still use its in-memory copy. */ }
    const sendCurrent = phase === 'pending' || phase === 'closing';
    const updateLocation = phase === 'active' && Date.now() >= nextUpdate && secureLocation;
    if (!sendCurrent && !queued.length && !updateLocation) {
      if (phase === 'active') void readActiveState(incident.id);
      return;
    }
    syncing = true;
    let deliveryError = '';
    async function deliver(entry) {
      try {
        return await sendStored(entry);
      } catch (error) {
        if (error.status !== 400 && error.status !== 403) throw error;
        deliveryError = error.message;
        return null;
      }
    }
    try {
      if (sendCurrent) {
        const result = await deliver(incident);
        if (stopped) return;
        if (result && incident.status === phase) {
          incident = result;
          persist();
        }
        nextUpdate = Date.now() + 15000;
      }
      for (const entry of queued) {
        const latest = outbox.latest(entry);
        if (latest.status === 'active' || latest.status === 'finished') continue;
        const result = await deliver(latest);
        if (stopped) return;
        if (!result) continue;
        const saved = outbox.save(result, false);
        if (!seconds && (!incident || incident.status === 'finished')) {
          incident = outbox.save(saved);
        }
      }
      if (phase === 'active' && incident.status === 'active' && !document.hidden) {
        const id = incident.id;
        let location = null;
        if (updateLocation) {
          nextUpdate = Date.now() + 15000;
          location = await getLocation();
          if (stopped || document.hidden) return;
          refreshStored();
          if (!isActiveIncident(id)) return;
        }
        if (location) {
          const result = await api('/sos/' + id + '/location', { method: 'POST', body: { location } });
          receiveActiveState(id, result, location);
        } else {
          void readActiveState(id);
        }
      }
      notice = deliveryError;
    } catch (error) {
      if (stopped) return;
      syncError(error);
    } finally {
      syncing = false;
      if (!stopped) {
        render();
        if (phase !== 'closing' && incident?.status === 'closing') void sync();
      }
    }
  }

  async function prepare() {
    const previous = incident;
    incident = {
      id: Array.from(crypto.getRandomValues(new Uint8Array(16)),
        (byte) => byte.toString(16).padStart(2, '0')).join(''),
      status: 'locating',
      occurredAt: new Date().toISOString(),
      location: null,
    };
    try {
      persist();
    } catch {
      incident = previous;
      notice = 'Browser gagal menyimpan SOS pada perangkat. Izinkan penyimpanan lalu coba lagi.';
      render();
      return;
    }
    render();
    const location = await getLocation();
    if (stopped) return;
    incident.location = location;
    incident.status = 'pending';
    try {
      persist();
    } catch {
      notice = 'SOS sudah tersimpan. Koordinat belum bisa disimpan.';
      incident.location = null;
    }
    render();
    void sync();
  }

  function on(id, type, handler) {
    element(id).addEventListener(type, handler, { signal: listeners.signal });
  }

  on('resume', 'click', () => {
    try {
      const saved = outbox.pending(incident?.id)[0];
      if (!saved) return;
      incident = saved;
      if (incident.status === 'locating') incident.status = 'pending';
      persist();
      notice = '';
      render();
      void sync();
    } catch {
      notice = 'SOS tersimpan belum bisa dibuka.';
      render();
    }
  });
  on('send', 'click', () => {
    if (element('send').hidden) return;
    notice = '';
    seconds = 5;
    const deadline = Date.now() + 5000;
    countdown = setInterval(() => {
      seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      if (seconds === 0) {
        clearInterval(countdown);
        void prepare();
      } else {
        render();
      }
    }, 200);
    render();
    element('cancel').focus();
  });
  on('cancel', 'click', () => {
    clearInterval(countdown);
    seconds = 0;
    notice = 'Pengiriman SOS dibatalkan.';
    render();
    element('send').focus();
  });
  on('finish', 'click', () => dialog.showModal());
  on('finish-back', 'click', () => dialog.close());
  on('finish-yes', 'click', () => {
    dialog.close();
    if (!incident || !['pending', 'active'].includes(incident.status)) return;
    const previous = incident.status;
    incident.status = 'closing';
    notice = '';
    try {
      persist();
    } catch {
      incident.status = previous;
      notice = 'Browser gagal menyimpan status akhir. Coba lagi.';
      render();
      return;
    }
    render();
    void sync();
  });

  const options = element('contacts');
  options.replaceChildren(...(profile.contacts ?? []).map((contact) => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = contact.id;
    input.checked = contacts.has(contact.id);
    label.append(input, document.createTextNode(contact.name));
    return label;
  }));
  element('profile').textContent = [profile.nim, profile.email, profile.phone].filter(Boolean).join(' · ');
  element('contact-status').textContent = '';
  element('save-contacts').disabled = false;
  on('save-contacts', 'click', async () => {
    const button = element('save-contacts');
    const feedback = element('contact-status');
    button.disabled = true;
    feedback.textContent = 'Menyimpan kontak…';
    try {
      const selected = Array.from(options.querySelectorAll('input:checked'), (input) => input.value);
      const result = await api('/contacts', { method: 'PUT', body: { ids: selected } });
      if (stopped) return;
      profile.contactIds = result.contactIds;
      rememberAccount();
      contacts = new Set(result.contactIds);
      feedback.textContent = 'Kontak darurat tersimpan.';
      render();
    } catch (error) {
      if (stopped) return;
      if (error.status === 401) requireSignIn();
      else feedback.textContent = error.status ? error.message : 'Kontak belum tersimpan. Coba lagi.';
    } finally {
      if (!stopped) button.disabled = false;
    }
  });

  const timer = setInterval(sync, 5000);
  window.addEventListener('online', sync, { signal: listeners.signal });
  document.addEventListener('visibilitychange', sync, { signal: listeners.signal });
  window.addEventListener('storage', (event) => {
    if (event.key && outbox.owns(event.key)) {
      if (!syncing) refreshStored();
      render();
      void sync();
    }
  }, { signal: listeners.signal });
  render();
  void sync();
  return () => {
    stopped = true;
    listeners.abort();
    clearInterval(countdown);
    clearInterval(timer);
    if (dialog.open) dialog.close();
    options.replaceChildren();
    for (const id of ['name', 'recipients', 'profile', 'coordinates', 'accuracy', 'campus', 'notice', 'contact-status']) {
      element(id).textContent = '';
    }
  };
}

const { onRequest } = require('firebase-functions/v2/https');
const { projectId, campus } = require('./demo-data');

let services;
function localServices() {
  if (services) return services;
  const { initializeApp } = require('firebase-admin/app');
  const { getAuth } = require('firebase-admin/auth');
  const { getFirestore } = require('firebase-admin/firestore');
  const app = initializeApp({ projectId });
  services = { auth: getAuth(app), db: getFirestore(app) };
  return services;
}

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function instant(value) {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  if (!Number.isFinite(time) || time > Date.now() + 300000) {
    throw new ApiError(400, 'Waktu kejadian tidak valid.');
  }
  return new Date(time).toISOString();
}

function meters(from, to) {
  const rad = (value) => value * Math.PI / 180;
  const a = Math.sin(rad(to.latitude - from.latitude) / 2) ** 2
    + Math.cos(rad(from.latitude)) * Math.cos(rad(to.latitude))
      * Math.sin(rad(to.longitude - from.longitude) / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
}

function capture(input) {
  if (input == null) return null;
  const { latitude, longitude, accuracy, observedAt } = input;
  if (![latitude, longitude, accuracy].every(Number.isFinite)
      || Math.abs(latitude) > 90 || Math.abs(longitude) > 180
      || accuracy < 0) {
    throw new ApiError(400, 'Koordinat tidak valid.');
  }
  return {
    latitude, longitude, accuracy, observedAt: instant(observedAt),
    distanceToPost: Math.round(meters(input, campus.post)),
    inCampus: meters(input, campus.center) <= campus.radiusMeters,
  };
}

async function credentials(action, data) {
  const authBase = 'http://' + process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const refresh = action === 'refresh';
  const path = refresh ? '/securetoken.googleapis.com/v1/token?key=demo'
    : '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo';
  const sid = refresh ? { grant_type: 'refresh_token', refresh_token: data.refreshToken }
    : { email: data.email, password: data.password, returnSecureToken: true };
  if (!(refresh ? typeof data.refreshToken === 'string'
    : typeof data.email === 'string' && typeof data.password === 'string')) {
    throw new ApiError(400, 'Masukkan kredensial akun uji.');
  }
  const response = await fetch(authBase + path, {
    method: 'POST',
    headers: { 'Content-Type': refresh ? 'application/x-www-form-urlencoded' : 'application/json' },
    body: refresh ? new URLSearchParams(sid) : JSON.stringify(sid),
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) throw new ApiError(401, 'Akun atau kata sandi tidak valid.');
  const token = await response.json();
  return {
    token: token.idToken ?? token.id_token,
    refreshToken: token.refreshToken ?? token.refresh_token,
  };
}

async function identity(req, db, auth) {
  const authorization = req.get('authorization') || '';
  if (!authorization.startsWith('Bearer ')) throw new ApiError(401, 'Masuk terlebih dahulu.');
  const token = await auth.verifyIdToken(authorization.slice(7)).catch(() => null);
  if (!token) throw new ApiError(401, 'Sesi berakhir. Masuk kembali.');
  const profile = await db.collection('profiles').doc(token.uid).get();
  if (!profile.exists) throw new ApiError(403, 'Akun belum terdaftar pada demo.');
  return { ...profile.data(), uid: token.uid };
}

async function directory(db) {
  const result = await db.collection('profiles').where('role', '==', 'contact').get();
  return result.docs.map((doc) => ({ id: doc.id, name: doc.data().name, email: doc.data().email }));
}

function alertView(id, data) {
  return {
    id, status: data.status, senderName: data.senderName,
    senderPhone: data.senderPhone, occurredAt: data.occurredAt,
    receivedAt: data.receivedAt, finishedAt: data.finishedAt ?? null,
    respondedAt: data.respondedAt ?? null,
    location: data.location ?? null,
  };
}

function senderState(data) {
  return { status: data.status, respondedAt: data.respondedAt ?? null };
}

exports.api = onRequest({ region: 'us-central1' }, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    if (process.env.FUNCTIONS_EMULATOR !== 'true'
        || !process.env.FIREBASE_AUTH_EMULATOR_HOST || !process.env.FIRESTORE_EMULATOR_HOST) {
      throw new ApiError(503, 'Jalankan seluruh emulator Campus Safety SOS.');
    }

    const path = req.path.replace(/^\/api(?=\/|$)/u, '');
    const method = req.method;
    const body = req.body || {};
    if (method === 'POST' && (path === '/session' || path === '/session/refresh')) {
      res.json(await credentials(path.endsWith('/refresh') ? 'refresh' : 'sign-in', body));
      return;
    }

    const { db, auth } = localServices();
    const profile = await identity(req, db, auth);
    if (method === 'GET' && path === '/me') {
      const { uid, name, role, email, phone, nim, contactIds } = profile;
      res.json({ uid, name, role, email, phone, nim, contactIds: contactIds || [],
        contacts: role === 'student' ? await directory(db) : [], campus });
      return;
    }

    if (method === 'GET' && path === '/inbox') {
      if (profile.role !== 'contact' && profile.role !== 'campus') {
        throw new ApiError(403, 'Gunakan akun penerima.');
      }
      const result = await db.collection('alerts').where('recipientIds', 'array-contains', profile.uid).get();
      const alerts = result.docs.map((doc) => alertView(doc.id, doc.data()));
      alerts.sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
      res.json({ alerts, canRespond: profile.role === 'campus' });
      return;
    }

    const responseRoute = /^\/inbox\/([\w-]{1,128}_[a-f0-9]{32})\/respond$/u.exec(path);
    if (method === 'POST' && responseRoute) {
      if (profile.role !== 'campus') throw new ApiError(403, 'Gunakan akun petugas kampus.');
      const reference = db.collection('alerts').doc(responseRoute[1]);
      const outcome = await db.runTransaction(async (transaction) => {
        const current = (await transaction.get(reference)).data();
        if (!current?.recipientIds?.includes(profile.uid)) {
          throw new ApiError(404, 'SOS tidak ditemukan di kotak masuk.');
        }
        if (current.status !== 'active') throw new ApiError(409, 'SOS sudah selesai.');
        if (current.respondedAt) return { respondedAt: current.respondedAt };
        const respondedAt = new Date().toISOString();
        transaction.update(reference, { respondedAt });
        return { respondedAt };
      });
      res.json(outcome);
      return;
    }

    if (profile.role !== 'student') throw new ApiError(403, 'Gunakan akun mahasiswa.');
    if (method === 'PUT' && path === '/contacts') {
      const allowed = new Set((await directory(db)).map((contact) => contact.id));
      if (!Array.isArray(body.ids) || body.ids.some((id) => !allowed.has(id))) {
        throw new ApiError(400, 'Pilih kontak demo yang tersedia.');
      }
      const contactIds = [...new Set(body.ids)];
      await db.collection('profiles').doc(profile.uid).update({ contactIds });
      res.json({ contactIds });
      return;
    }

    const match = /^\/sos\/([a-f0-9]{32})(?:\/(location|finish))?$/u.exec(path);
    if (!match) throw new ApiError(404, 'Halaman tidak ditemukan.');
    const [, id, action] = match;
    const reference = db.collection('alerts').doc(profile.uid + '_' + id);
    if (method === 'GET' && !action) {
      const current = (await reference.get()).data();
      if (!current) throw new ApiError(404, 'SOS belum tersimpan.');
      res.json(senderState(current));
      return;
    }
    if (method !== 'POST') throw new ApiError(404, 'Halaman tidak ditemukan.');
    const outcome = await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(reference);
      const current = snapshot.data();
      if (action === 'finish') {
        if (current?.status !== 'finished') {
          const finished = {
            status: 'finished', finishedAt: new Date().toISOString(),
          };
          transaction.set(reference, current ? finished : { ...finished, recipientIds: [] }, { merge: true });
        }
        return { status: 'finished' };
      }
      if (action === 'location') {
        if (!current) throw new ApiError(404, 'SOS belum tersimpan.');
        if (current.status === 'finished') return senderState(current);
        const location = capture(body.location);
        if (!location) throw new ApiError(400, 'Lokasi belum tersedia.');
        if (!current.location || location.observedAt > current.location.observedAt) {
          transaction.update(reference, { location });
        }
        return senderState(current);
      }
      if (current) return { status: current.status };
      transaction.create(reference, {
        status: 'active', occurredAt: instant(body.occurredAt),
        receivedAt: new Date().toISOString(), location: capture(body.location),
        senderName: profile.name, senderPhone: profile.phone,
        recipientIds: [...new Set([...(profile.contactIds || []), 'campus'])],
      });
      return { status: 'active' };
    });
    res.json(outcome);
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500;
    if (status === 500) console.error(error);
    res.status(status).json({ error: status === 500 ? 'Backend demo belum siap. Coba lagi.' : error.message });
  }
});

const projectId = 'demo-campus-safety';
const password = 'CampusDemo2026!';
const accounts = [
  { uid: 'student', email: 'mahasiswa@example.test', name: 'Nara Pratama', role: 'student', nim: 'DEMO-001', phone: '08XX-0000-0001', contactIds: ['friend'] },
  { uid: 'friend', email: 'kontak@example.test', name: 'Raka (Kontak darurat)', role: 'contact' },
  { uid: 'friend-2', email: 'kontak2@example.test', name: 'Dina (Kontak darurat)', role: 'contact' },
  { uid: 'campus', email: 'petugas@example.test', name: 'Petugas kampus uji', role: 'campus' },
];

const campus = {
  name: 'Area kampus uji',
  center: { latitude: -7.9617, longitude: 112.6169 },
  post: { latitude: -7.9608, longitude: 112.6174 },
  radiusMeters: 400,
};

module.exports = { projectId, password, accounts, campus };

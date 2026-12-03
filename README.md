# Campus Safety SOS

Demo akademik melalui aplikasi Android dan browser. Keduanya terhubung ke Firebase Emulator Suite di laptop melalui jaringan lokal. Gunakan akun dan data uji.

## Persiapan

- Flutter dan Android SDK untuk membangun APK.
- Node.js 24 dan Java 21. Java bawaan Android Studio dapat digunakan.
- Laptop dan HP pada Wi-Fi atau hotspot yang sama.

Jalankan dari root repositori.

```powershell
npm ci
npm --prefix server ci
npm run demo
```

Setelah semua emulator siap, buka terminal kedua di root repositori dan jalankan `npm run seed`. UI Firebase Emulator tersedia di `http://127.0.0.1:4000`.

Kalau terminal memilih Java versi lama, arahkan sesi terminal ke Java 21 sebelum memulai emulator. Untuk Android Studio di lokasi standar Windows, gunakan perintah berikut.

```powershell
$env:JAVA_HOME = 'C:/Program Files/Android/Android Studio/jbr'
$env:PATH = "$env:JAVA_HOME/bin;$env:PATH"
$env:FUNCTIONS_DISCOVERY_TIMEOUT = '60'
```

## Android dan web

Bangun APK dari folder `mobile` dengan `flutter pub get` dan `flutter build apk --debug`. Pasang APK pada HP uji.

Di HP, isi alamat laptop pada layar masuk dengan format `http://IP-LAPTOP:5000`. Browser bisa membuka alamat yang sama. Di browser laptop, buka `http://127.0.0.1:5000`. Alamat bawaan untuk emulator Android adalah `http://10.0.2.2:5000`. Untuk koneksi USB lewat ADB, jalankan `adb reverse tcp:5000 tcp:5000`, lalu gunakan `http://127.0.0.1:5000` di aplikasi.

| Peran | Email sintetis | Akses pada Android dan web |
| --- | --- | --- |
| Mahasiswa | `mahasiswa@example.test` | Mengelola kontak, mengirim SOS, dan mengakhiri SOS |
| Kontak darurat | `kontak@example.test` | Melihat SOS yang ditujukan ke akun ini |
| Kontak darurat kedua | `kontak2@example.test` | Melihat SOS yang ditujukan ke akun ini |
| Petugas kampus | `petugas@example.test` | Melihat SOS yang diteruskan ke petugas kampus uji |

Kata sandi semua akun sintetis adalah `CampusDemo2026!`. Tombol **Isi akun mahasiswa uji**, **Isi akun kontak uji**, dan **Isi akun petugas uji** mengisi kredensial demo. Setelah masuk, layar mengikuti peran akun.

## Skenario demo

1. Masuk sebagai mahasiswa di Android dan sebagai petugas di browser laptop. Kontak awal mahasiswa adalah Raka. Petugas kampus selalu menerima SOS.
2. Tekan **SOS**, tunggu lima detik, dan beri izin lokasi saat diminta. Tunjukkan waktu pembaruan dan akurasi lokasi di kotak masuk. Gunakan **Buka di peta** jika koordinat tersedia.
3. Sebagai petugas, tekan **Saya tanggapi** dan periksa pesan **Petugas kampus mulai menanggapi** di HP mahasiswa. Dari HP, pilih **Akhiri SOS** dan periksa status **SOS selesai** di kotak masuk. Selama SOS aktif, pengirim mencoba mengambil lokasi baru setiap sekitar 15 detik saat aplikasinya terlihat.
4. Ulangi dengan peran sebaliknya. Masuk sebagai mahasiswa di web dan sebagai kontak atau petugas di Android. Pakai **Batalkan SOS** saat hitung mundur untuk memastikan kotak masuk tidak bertambah.
5. Untuk latihan cadangan, putuskan koneksi HP ke laptop ketika aplikasi mahasiswa sudah terbuka, lalu mulai SOS. Tunjukkan **Menunggu koneksi** di HP. Pulihkan koneksi, biarkan pengirim terbuka, dan pastikan hanya satu SOS baru muncul di kotak masuk.
6. Cabut izin lokasi Android atau gunakan web dari alamat HTTP jaringan lokal, lalu ulangi. SOS tetap tampil dengan **Koordinat belum tersedia** dan petugas bisa menanggapinya.

Browser bisa meminta izin lokasi melalui HTTPS atau alamat loopback seperti `http://127.0.0.1:5000` di laptop. Melalui alamat HTTP jaringan lokal, SOS dari web dikirim tanpa koordinat. APK dapat memakai lokasi Android di kedua jaringan jika izin tersedia.

Area kampus berupa lingkaran uji dengan radius 400 meter. Jarak ke pos dihitung dengan Haversine. Biarkan kotak masuk terbuka selama demo untuk melihat pembaruan.

## Pemeriksaan

- Dari root, jalankan `npm run test:demo`. Pemeriksaan memakai emulator loopback terpisah. Pemeriksaan integrasi menjalankan Auth, Firestore, Functions, dan Hosting lokal dan menguji izin penerima, fallback lokasi, retry, pembaruan, serta penghentian.
- Untuk uji browser, pasang Chromium dengan `npx playwright install chromium`, lalu jalankan `npm run test:ci`.
- Dari `mobile`, jalankan `flutter pub get --enforce-lockfile`, `flutter analyze`, dan `flutter test`.

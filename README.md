# Campus Safety SOS

Demo akademik Android dan browser penerima. Aplikasi mengirimkan SOS melalui jaringan lokal ke Firebase Emulator Suite di laptop. Gunakan data uji.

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

Kalau terminal memilih Java versi lama, arahkan sesi terminal ke Java 21 sebelum memulai emulator. Untuk Android Studio di lokasi standar Windows, gunakan:

```powershell
$env:JAVA_HOME = 'C:/Program Files/Android/Android Studio/jbr'
$env:PATH = "$env:JAVA_HOME/bin;$env:PATH"
$env:FUNCTIONS_DISCOVERY_TIMEOUT = '60'
```

## Android dan penerima

Bangun APK dari folder `mobile` dengan `flutter pub get` dan `flutter build apk --debug`. Pasang APK pada HP uji.

Di HP, isi alamat laptop pada layar masuk dengan format `http://IP-LAPTOP:5000`. Browser penerima membuka alamat yang sama. Pada emulator Android standar, alamat aplikasi bawaan adalah `http://10.0.2.2:5000`. Untuk HP yang terhubung lewat ADB dan memerlukan koneksi USB ke laptop, jalankan `adb reverse tcp:5000 tcp:5000` lalu gunakan `http://127.0.0.1:5000` di aplikasi.

| Peran | Email sintetis |
| --- | --- |
| Mahasiswa | `mahasiswa@example.test` |
| Kontak darurat | `kontak@example.test` |
| Kontak darurat kedua | `kontak2@example.test` |
| Petugas kampus | `petugas@example.test` |

Kata sandi semua akun sintetis adalah `CampusDemo2026!`. Tombol **Isi akun mahasiswa uji**, **Isi akun kontak uji**, dan **Isi akun petugas uji** mengisi kredensial demo.

## Skenario demo

1. Masuk sebagai mahasiswa pada HP dan sebagai kontak atau petugas pada halaman penerima. Kontak awal mahasiswa adalah Raka. Petugas kampus selalu menerima SOS.
2. Tekan **SOS**, tunggu lima detik, dan beri izin lokasi saat diminta. Tunjukkan SOS di browser. Buka tautan peta jika koordinat tersedia. Perkiraan posisi, akurasi, dan waktu pembaruan juga tersedia di halaman.
3. Buka kembali aplikasi, pilih **Akhiri SOS**, lalu periksa status **SOS selesai** di browser. Selama SOS aktif, aplikasi mencoba mengambil lokasi baru setiap sekitar 15 detik saat terlihat di layar.
4. Ulangi lalu pilih **Batalkan SOS** selama hitung mundur. Kotak masuk tidak bertambah.
5. Putuskan akses jaringan HP ke laptop, mulai SOS baru, lalu sambungkan kembali. Saat aplikasi tampil, permintaan yang tersimpan dikirim ulang dengan ID yang sama. Browser menunjukkan satu kejadian. Untuk uji pemulihan proses, buka kembali aplikasi selama jaringan masih terputus.
6. Cabut izin lokasi Android dan ulangi. SOS tetap tampil di browser dengan status **Koordinat belum tersedia**.

Setelah memulai emulator, gunakan `npm run seed` untuk memastikan akun demo ada. Area kampus berupa lingkaran uji dengan radius 400 meter, dan jarak ke pos dihitung dengan Haversine. Halaman browser hanya menampilkan SOS untuk akun yang masuk. Biarkan halaman terbuka selama demo untuk melihat pembaruan.

## Pemeriksaan

- Dari root, jalankan `npm run test:demo` tanpa emulator lain pada port yang sama. Pemeriksaan integrasi menjalankan Auth, Firestore, Functions, dan Hosting lokal dan menguji izin penerima, fallback lokasi, retry, pembaruan, serta penghentian.
- Dari `mobile`, jalankan `flutter analyze` dan `flutter test`.

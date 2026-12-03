# Gunakan Firebase Emulator untuk demo

Tanggal keputusan 3 Desember 2026.

Demo akademik memakai APK Android pada HP fisik dan halaman penerima di browser. Lingkungan harus berjalan tanpa billing. Jalankan Auth, Firestore, Cloud Functions, dan Hosting melalui Firebase Local Emulator Suite di laptop. HP mengakses Hosting lewat Wi-Fi atau hotspot. Gunakan akun dan data sintetis.

Backend memverifikasi sesi dan menentukan penerima. Halaman browser menunjukkan SOS serta lokasi terbaru kepada penerima yang berhak. Kanal demo adalah halaman browser yang terbuka. Aplikasi memperbarui lokasi selama SOS aktif dan layar aplikasi terlihat.

SOS tanpa koordinat tetap dapat dikirim. Jika pengiriman tertunda, simpan permintaan pada perangkat dan gunakan ID yang sama untuk setiap percobaan ulang. Jika pengguna mengakhiri permintaan sebelum sinkronisasi, simpan pembatalan dan selesaikan status server jika server sempat menerima SOS. Data kejadian menyimpan waktu awal agar penerima bisa menilai usianya.

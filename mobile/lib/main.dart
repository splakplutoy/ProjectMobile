import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'sos.dart';

part 'recipient.dart';

const ink = Color(0xFF132D40);
const muted = Color(0xFF496275);
const field = Color(0xFFF2F6F8);
const line = Color(0xFFD5E1E8);
const signal = Color(0xFFA82230);
const pine = Color(0xFF166253);

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const CampusSafetyApp());
}

class CampusSafetyApp extends StatefulWidget {
  const CampusSafetyApp({super.key});

  @override
  State<CampusSafetyApp> createState() => _CampusSafetyAppState();
}

class _CampusSafetyAppState extends State<CampusSafetyApp> {
  late final SosController sos;

  @override
  void initState() {
    super.initState();
    sos = SosController();
    unawaited(sos.initialize());
  }

  @override
  void dispose() {
    sos.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Campus Safety SOS',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: const ColorScheme.light(
          primary: ink,
          secondary: pine,
          error: signal,
          surface: Colors.white,
        ),
        scaffoldBackgroundColor: field,
        textTheme: const TextTheme(
          headlineLarge: TextStyle(
            fontWeight: FontWeight.w800,
            height: 1.12,
            letterSpacing: -1.25,
          ),
          headlineSmall: TextStyle(
            fontWeight: FontWeight.w800,
            letterSpacing: -.45,
          ),
          titleMedium: TextStyle(fontWeight: FontWeight.w700),
        ),
        inputDecorationTheme: const InputDecorationTheme(
          filled: true,
          fillColor: Colors.white,
          border: OutlineInputBorder(),
        ),
        cardTheme: const CardThemeData(
          color: Colors.white,
          elevation: 0,
          margin: EdgeInsets.zero,
          shape: RoundedRectangleBorder(
            side: BorderSide(color: line),
            borderRadius: BorderRadius.all(Radius.circular(14)),
          ),
        ),
      ),
      home: ListenableBuilder(
        listenable: sos,
        builder: (context, child) {
          if (sos.loading) {
            return const Scaffold(
              body: Center(child: CircularProgressIndicator()),
            );
          }
          if (!sos.signedIn || sos.reauthenticationRequired) {
            return SignIn(sos: sos);
          }
          return sos.isStudent ? SenderHome(sos: sos) : RecipientHome(sos: sos);
        },
      ),
    );
  }
}

class SignIn extends StatefulWidget {
  const SignIn({super.key, required this.sos});

  final SosController sos;

  @override
  State<SignIn> createState() => _SignInState();
}

class _SignInState extends State<SignIn> {
  late final TextEditingController address;
  final email = TextEditingController();
  final password = TextEditingController();

  @override
  void initState() {
    super.initState();
    address = TextEditingController(text: widget.sos.serverInput);
    if (widget.sos.reauthenticationRequired) {
      email.text = widget.sos.profile?['email'] as String? ?? '';
    }
  }

  @override
  void dispose() {
    address.dispose();
    email.dispose();
    password.dispose();
    super.dispose();
  }

  void submit() {
    FocusScope.of(context).unfocus();
    unawaited(widget.sos.signIn(address.text, email.text, password.text));
  }

  @override
  Widget build(BuildContext context) {
    final sos = widget.sos;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 460),
            child: ListView(
              shrinkWrap: true,
              padding: const EdgeInsets.all(24),
              children: [
                const Brand(),
                const SizedBox(height: 32),
                Text('Masuk', style: Theme.of(context).textTheme.headlineLarge),
                const SizedBox(height: 10),
                const Text(
                  'Gunakan alamat laptop dan pilih akun uji.',
                  style: TextStyle(color: muted),
                ),
                const SizedBox(height: 24),
                TextField(
                  controller: address,
                  keyboardType: TextInputType.url,
                  autocorrect: false,
                  decoration: const InputDecoration(
                    labelText: 'Alamat laptop',
                    prefixIcon: Icon(Icons.lan_outlined),
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: email,
                  keyboardType: TextInputType.emailAddress,
                  autocorrect: false,
                  decoration: const InputDecoration(labelText: 'Email akun'),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: password,
                  obscureText: true,
                  onSubmitted: (_) => submit(),
                  decoration: const InputDecoration(labelText: 'Kata sandi'),
                ),
                if (sos.message != null) Notice(sos.message!, color: signal),
                const SizedBox(height: 16),
                FilledButton(
                  onPressed: sos.signingIn ? null : submit,
                  child: Text(sos.signingIn ? 'Sedang masuk…' : 'Masuk'),
                ),
                Wrap(
                  alignment: WrapAlignment.center,
                  children: [
                    for (final (account, label) in const [
                      ('mahasiswa', 'Isi akun mahasiswa uji'),
                      ('kontak', 'Isi akun kontak uji'),
                      ('petugas', 'Isi akun petugas uji'),
                    ])
                      TextButton(
                        onPressed: sos.signingIn
                            ? null
                            : () {
                                email.text = '$account@example.test';
                                password.text = 'CampusDemo2026!';
                              },
                        child: Text(label),
                      ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class Brand extends StatelessWidget {
  const Brand({super.key});

  @override
  Widget build(BuildContext context) {
    return const Row(
      children: [
        DecoratedBox(
          decoration: BoxDecoration(
            color: ink,
            borderRadius: BorderRadius.all(Radius.circular(11)),
          ),
          child: Padding(
            padding: EdgeInsets.all(9),
            child: Icon(Icons.shield_outlined, color: Colors.white, size: 23),
          ),
        ),
        SizedBox(width: 11),
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Campus Safety SOS',
              style: TextStyle(
                fontWeight: FontWeight.w800,
                fontSize: 16,
                color: ink,
              ),
            ),
            Text('Demo kampus', style: TextStyle(fontSize: 12, color: muted)),
          ],
        ),
      ],
    );
  }
}

class SenderHome extends StatefulWidget {
  const SenderHome({super.key, required this.sos});

  final SosController sos;

  @override
  State<SenderHome> createState() => _SenderHomeState();
}

class _SenderHomeState extends State<SenderHome> {
  int tab = 0;

  @override
  Widget build(BuildContext context) {
    final sos = widget.sos;
    return Scaffold(
      appBar: AppBar(
        title: const Brand(),
        backgroundColor: field,
        surfaceTintColor: Colors.transparent,
      ),
      body: SafeArea(
        top: false,
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 640),
            child: switch (tab) {
              1 => Contacts(sos: sos),
              2 => Profile(sos: sos),
              _ => Dashboard(sos: sos),
            },
          ),
        ),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: tab,
        backgroundColor: Colors.white,
        indicatorColor: const Color(0xFFDDE9F2),
        onDestinationSelected: (index) => setState(() => tab = index),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.shield_outlined),
            label: 'SOS',
          ),
          NavigationDestination(
            icon: Icon(Icons.contacts_outlined),
            label: 'Kontak',
          ),
          NavigationDestination(
            icon: Icon(Icons.person_outline),
            label: 'Profil',
          ),
        ],
      ),
    );
  }
}

class Dashboard extends StatelessWidget {
  const Dashboard({super.key, required this.sos});

  final SosController sos;

  @override
  Widget build(BuildContext context) {
    final contacts = (sos.profile!['contactIds'] as List).length;
    final (title, help, color, icon) = switch (sos.status) {
      'locating' => (
        'Mengambil lokasi',
        'SOS tetap dikirim jika lokasi tidak tersedia.',
        ink,
        Icons.my_location,
      ),
      'pending' => (
        'Menunggu koneksi',
        'SOS tersimpan di HP. Aplikasi akan mencoba lagi saat backend dapat dihubungi.',
        signal,
        Icons.cloud_off_outlined,
      ),
      'active' => (
        'SOS aktif',
        sos.hasResponse
            ? 'Petugas kampus mulai menanggapi'
            : 'Server sudah menyimpan SOS untuk penerima yang dipilih.',
        pine,
        Icons.check_circle_outline,
      ),
      'closing' => (
        'Menunggu konfirmasi akhir',
        'Pelacakan berhenti. Status akhir akan dikirim saat backend dapat dihubungi.',
        ink,
        Icons.cloud_upload_outlined,
      ),
      'finished' => (
        'SOS selesai',
        'Pembaruan lokasi telah dihentikan.',
        pine,
        Icons.check_circle_outline,
      ),
      _ => (
        'Siap mengirim SOS',
        'Kontak darurat dan petugas uji dapat membuka SOS di browser.',
        ink,
        Icons.sensors_outlined,
      ),
    };
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 14, 20, 24),
      children: [
        Text(
          'Halo, ${sos.profile!['name']}',
          style: Theme.of(context).textTheme.headlineSmall,
        ),
        const SizedBox(height: 4),
        Text(
          '$contacts kontak pribadi  •  Petugas kampus uji',
          style: const TextStyle(color: muted),
        ),
        const SizedBox(height: 20),
        if (sos.seconds > 0)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Column(
                children: [
                  Text(
                    'Kirim SOS dalam',
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                  Semantics(
                    liveRegion: true,
                    child: Text(
                      '${sos.seconds}',
                      style: const TextStyle(
                        fontSize: 68,
                        fontWeight: FontWeight.w900,
                        height: 1.12,
                        color: signal,
                      ),
                    ),
                  ),
                  const Text('detik'),
                  const SizedBox(height: 18),
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton(
                      onPressed: sos.cancelCountdown,
                      child: const Text('Batalkan SOS'),
                    ),
                  ),
                ],
              ),
            ),
          )
        else if (sos.canStart)
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: signal,
              minimumSize: const Size.fromHeight(112),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(18),
              ),
            ),
            onPressed: sos.startCountdown,
            child: const Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Icon(Icons.emergency_outlined, size: 31),
                SizedBox(width: 12),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      'SOS',
                      style: TextStyle(
                        fontSize: 30,
                        fontWeight: FontWeight.w900,
                        height: 1.05,
                      ),
                    ),
                    Text('Minta bantuan'),
                  ],
                ),
              ],
            ),
          ),
        const SizedBox(height: 16),
        Semantics(
          liveRegion: true,
          child: Section(
            title: title,
            icon: icon,
            color: color,
            children: [
              Text(help, style: const TextStyle(color: muted)),
              if (sos.syncing && sos.status != 'active') ...[
                const SizedBox(height: 12),
                const LinearProgressIndicator(),
              ],
            ],
          ),
        ),
        if (sos.message != null) Notice(sos.message!, color: signal),
        if (sos.incident != null) ...[
          const SizedBox(height: 12),
          LocationCard(sos: sos),
        ],
        if (sos.canEnd) ...[
          const SizedBox(height: 16),
          OutlinedButton(
            onPressed: () async {
              final confirmed = await showDialog<bool>(
                context: context,
                builder: (context) => AlertDialog(
                  title: const Text('Akhiri SOS?'),
                  content: const Text(
                    'Aplikasi akan berhenti memperbarui lokasi.',
                  ),
                  actions: [
                    TextButton(
                      onPressed: () => Navigator.pop(context, false),
                      child: const Text('Kembali'),
                    ),
                    FilledButton(
                      onPressed: () => Navigator.pop(context, true),
                      child: const Text('Akhiri SOS'),
                    ),
                  ],
                ),
              );
              if (confirmed == true) await sos.finish();
            },
            child: const Text('Akhiri SOS'),
          ),
        ],
      ],
    );
  }
}

class LocationCard extends StatelessWidget {
  const LocationCard({super.key, required this.sos});

  final SosController sos;

  @override
  Widget build(BuildContext context) {
    final location = sos.location;
    final campus = sos.profile!['campus'] as Json;
    if (location == null) {
      return const Section(
        title: 'Lokasi terbaru',
        icon: Icons.location_off_outlined,
        children: [
          Text('Koordinat belum tersedia.', style: TextStyle(color: muted)),
        ],
      );
    }
    final radius = campus['radiusMeters'] as num;
    final inside = haversine(location, campus['center'] as Json) <= radius;
    final distance = haversine(location, campus['post'] as Json).round();
    final accuracy = (location['accuracy'] as num).round();
    final latitude = (location['latitude'] as num).toStringAsFixed(5);
    final longitude = (location['longitude'] as num).toStringAsFixed(5);
    final observed = DateTime.parse(location['observedAt'] as String).toLocal();
    return Section(
      title: 'Lokasi terbaru',
      icon: Icons.location_on_outlined,
      children: [
        Text(
          '$latitude, $longitude',
          style: const TextStyle(color: ink, fontWeight: FontWeight.w700),
        ),
        Text(
          'Akurasi sekitar $accuracy m${accuracy > 50 ? ' • perkiraan' : ''}',
          style: const TextStyle(color: muted),
        ),
        Text(
          'Pembaruan ${TimeOfDay.fromDateTime(observed).format(context)}',
          style: const TextStyle(color: muted),
        ),
        const Divider(height: 20),
        Text(inside ? 'Di dalam area kampus uji' : 'Di luar area kampus uji'),
        Text('$distance m dari pos uji', style: const TextStyle(color: muted)),
      ],
    );
  }
}

class Contacts extends StatefulWidget {
  const Contacts({super.key, required this.sos});

  final SosController sos;

  @override
  State<Contacts> createState() => _ContactsState();
}

class _ContactsState extends State<Contacts> {
  late final Set<String> ids = (widget.sos.profile!['contactIds'] as List)
      .cast<String>()
      .toSet();
  bool saving = false;

  @override
  Widget build(BuildContext context) {
    final sos = widget.sos;
    final contacts = (sos.profile!['contacts'] as List).cast<Json>();
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 14, 20, 24),
      children: [
        Text(
          'Kontak darurat',
          style: Theme.of(context).textTheme.headlineSmall,
        ),
        const SizedBox(height: 6),
        const Text(
          'Pilihan ini berlaku untuk SOS berikutnya.',
          style: TextStyle(color: muted),
        ),
        const SizedBox(height: 18),
        const Section(
          title: 'Petugas kampus uji',
          icon: Icons.shield_outlined,
          children: [Text('Selalu menerima SOS dalam demo.')],
        ),
        const SizedBox(height: 12),
        Card(
          child: Column(
            children: [
              for (final contact in contacts)
                CheckboxListTile(
                  title: Text(contact['name'] as String),
                  subtitle: Text(contact['email'] as String),
                  value: ids.contains(contact['id']),
                  onChanged: saving
                      ? null
                      : (checked) => setState(() {
                          if (checked == true) {
                            ids.add(contact['id'] as String);
                          } else {
                            ids.remove(contact['id']);
                          }
                        }),
                ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: saving
              ? null
              : () async {
                  setState(() => saving = true);
                  final saved = await sos.saveContacts(ids);
                  if (!context.mounted) return;
                  setState(() => saving = false);
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      content: Text(
                        saved
                            ? 'Kontak darurat tersimpan.'
                            : sos.message ?? 'Kontak belum tersimpan.',
                      ),
                    ),
                  );
                },
          child: Text(saving ? 'Menyimpan…' : 'Simpan kontak'),
        ),
      ],
    );
  }
}

class Profile extends StatelessWidget {
  const Profile({super.key, required this.sos});

  final SosController sos;

  @override
  Widget build(BuildContext context) {
    final student = sos.profile!;
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 14, 20, 24),
      children: [
        Text(
          'Profil mahasiswa',
          style: Theme.of(context).textTheme.headlineSmall,
        ),
        const SizedBox(height: 18),
        Section(
          title: student['name'] as String,
          icon: Icons.badge_outlined,
          children: [
            Text('NIM ${student['nim']}'),
            Text(student['email'] as String),
            Text(student['phone'] as String),
          ],
        ),
        const SizedBox(height: 12),
        Section(
          title: 'Koneksi demo',
          icon: Icons.lan_outlined,
          children: [Text(sos.serverInput)],
        ),
        const SizedBox(height: 16),
        OutlinedButton(
          onPressed: sos.canStart ? sos.signOut : null,
          child: const Text('Keluar'),
        ),
        if (!sos.canStart)
          const Text(
            'Selesaikan SOS sebelum keluar.',
            style: TextStyle(color: muted),
          ),
      ],
    );
  }
}

class Section extends StatelessWidget {
  const Section({
    super.key,
    required this.title,
    required this.icon,
    required this.children,
    this.color = ink,
  });

  final String title;
  final IconData icon;
  final List<Widget> children;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(15),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Icon(icon, color: color, size: 21),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    title,
                    style: Theme.of(
                      context,
                    ).textTheme.titleMedium?.copyWith(color: color),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            ...children,
          ],
        ),
      ),
    );
  }
}

class Notice extends StatelessWidget {
  const Notice(this.message, {super.key, required this.color});

  final String message;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: Semantics(
        liveRegion: true,
        child: Text(
          message,
          style: TextStyle(color: color, fontWeight: FontWeight.w600),
        ),
      ),
    );
  }
}

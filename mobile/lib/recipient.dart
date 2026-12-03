part of 'main.dart';

class RecipientHome extends StatefulWidget {
  const RecipientHome({super.key, required this.sos});

  final SosController sos;

  @override
  State<RecipientHome> createState() => _RecipientHomeState();
}

class _RecipientHomeState extends State<RecipientHome>
    with WidgetsBindingObserver {
  List<Json> _alerts = [];
  Timer? _poll;
  bool _loading = true;
  bool _reading = false;
  bool _visible = true;
  bool _canRespond = false;
  String? _error;
  ({String id, String text})? _responseError;
  final Set<String> _responding = {};

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _poll = Timer.periodic(const Duration(seconds: 2), (_) => _load());
    unawaited(_load());
  }

  Future<void> _load() async {
    if (!mounted || !_visible || _reading) return;
    _reading = true;
    try {
      final inbox = await widget.sos.readInbox();
      if (!mounted) return;
      setState(() {
        _alerts = inbox.alerts;
        _canRespond = inbox.canRespond;
        if (_responseError case final error?
            when !_isResponseAvailable(error.id)) {
          _responseError = null;
        }
        _error = null;
        _loading = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error is ApiFailure
            ? error.message
            : 'Koneksi ke laptop terputus. Mencoba kembali…';
        _loading = false;
      });
    } finally {
      _reading = false;
    }
  }

  bool _isResponseAvailable(String id) =>
      _canRespond &&
      _alerts.any(
        (alert) =>
            alert['id'] == id &&
            alert['status'] == 'active' &&
            alert['respondedAt'] == null,
      );

  Future<void> _respond(String id) async {
    if (!_isResponseAvailable(id) || _responding.contains(id)) return;
    setState(() {
      _responding.add(id);
      _responseError = null;
    });
    try {
      await widget.sos.respond(id);
      await _load();
    } catch (error) {
      if (!mounted || !_isResponseAvailable(id)) return;
      setState(() {
        _responseError = (
          id: id,
          text: error is ApiFailure
              ? error.message
              : 'Tanggapan belum tercatat. Coba lagi.',
        );
      });
    } finally {
      if (mounted) setState(() => _responding.remove(id));
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _visible = state == AppLifecycleState.resumed;
    if (_visible) unawaited(_load());
  }

  @override
  void dispose() {
    _poll?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final active = _alerts.where((alert) => alert['status'] == 'active');
    final finished = _alerts.where((alert) => alert['status'] == 'finished');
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
            child: RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.fromLTRB(20, 14, 20, 24),
                children: [
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              widget.sos.profile?['name'] as String? ?? '',
                              style: const TextStyle(color: muted),
                            ),
                            Text(
                              'Kotak masuk SOS',
                              style: Theme.of(context).textTheme.headlineSmall,
                            ),
                          ],
                        ),
                      ),
                      TextButton(
                        onPressed: widget.sos.signOut,
                        child: const Text('Keluar'),
                      ),
                    ],
                  ),
                  if (_loading) const LinearProgressIndicator(),
                  if (_error != null) Notice(_error!, color: signal),
                  if (_responseError case final error?)
                    Notice(error.text, color: signal),
                  if (!_loading && _error == null) ...[
                    const SizedBox(height: 6),
                    Text(
                      '${active.length} SOS aktif',
                      style: const TextStyle(color: muted),
                    ),
                  ],
                  const SizedBox(height: 14),
                  if (!_loading && _alerts.isEmpty && _error == null)
                    const Section(
                      title: 'Belum ada SOS',
                      icon: Icons.inbox_outlined,
                      children: [
                        Text('SOS untuk akun ini akan muncul di sini.'),
                      ],
                    ),
                  for (final alert in [...active, ...finished])
                    Padding(
                      key: ValueKey(alert['id']),
                      padding: const EdgeInsets.only(bottom: 12),
                      child: _ReceivedSos(
                        alert: alert,
                        canRespond: _canRespond,
                        onRespond: _responding.contains(alert['id'])
                            ? null
                            : () => _respond(alert['id'] as String),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _ReceivedSos extends StatelessWidget {
  const _ReceivedSos({
    required this.alert,
    required this.canRespond,
    required this.onRespond,
  });

  final Json alert;
  final bool canRespond;
  final VoidCallback? onRespond;

  String _time(BuildContext context, Object? value) {
    final date = DateTime.tryParse(value as String? ?? '')?.toLocal();
    if (date == null) return 'Waktu belum tersedia';
    final local = MaterialLocalizations.of(context);
    return '${local.formatMediumDate(date)} · ${TimeOfDay.fromDateTime(date).format(context)}';
  }

  String _locationAge(Object? value) {
    final observed = DateTime.tryParse(value as String? ?? '');
    if (observed == null) return 'Waktu lokasi belum tersedia';
    final age = DateTime.now().difference(observed);
    if (age.inSeconds <= 0) return 'Baru saja diperbarui';
    final elapsed = switch (age) {
      Duration(inDays: final days) when days > 0 => '$days hari',
      Duration(inHours: final hours) when hours > 0 => '$hours jam',
      Duration(inMinutes: final minutes) when minutes > 0 => '$minutes menit',
      _ => '${age.inSeconds} detik',
    };
    return 'Diperbarui $elapsed lalu';
  }

  @override
  Widget build(BuildContext context) {
    final location = alert['location'] as Json?;
    final active = alert['status'] == 'active';
    return Section(
      title: alert['senderName'] as String? ?? 'Mahasiswa',
      icon: active ? Icons.emergency_outlined : Icons.check_circle_outline,
      color: active ? signal : pine,
      children: [
        Text(
          active ? 'SOS aktif' : 'SOS selesai',
          style: TextStyle(
            color: active ? signal : pine,
            fontWeight: FontWeight.w700,
          ),
        ),
        Text(
          'Kejadian ${_time(context, alert['occurredAt'])}',
          style: const TextStyle(color: muted),
        ),
        if (alert['senderPhone'] case final String phone)
          Text('Telepon uji $phone'),
        if (alert['respondedAt'] != null)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Semantics(
              liveRegion: true,
              child: const Text(
                'Petugas kampus mulai menanggapi',
                style: TextStyle(color: pine, fontWeight: FontWeight.w700),
              ),
            ),
          )
        else if (active && canRespond)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Align(
              alignment: Alignment.centerLeft,
              child: FilledButton(
                onPressed: onRespond,
                child: const Text('Saya tanggapi'),
              ),
            ),
          ),
        const Divider(height: 22),
        if (location == null)
          const Text('Koordinat belum tersedia.')
        else ...[
          Tooltip(
            message: _time(context, location['observedAt']),
            child: Text(
              _locationAge(location['observedAt']),
              style: Theme.of(context).textTheme.titleMedium,
            ),
          ),
          Text(
            'Akurasi sekitar ${(location['accuracy'] as num).round()} m',
            style: const TextStyle(color: muted),
          ),
          const SizedBox(height: 8),
          Align(
            alignment: Alignment.centerLeft,
            child: OutlinedButton(
              onPressed: () async {
                try {
                  await const MethodChannel(
                    'campus_safety/device',
                  ).invokeMethod<void>('openMap', {
                    'latitude': location['latitude'],
                    'longitude': location['longitude'],
                  });
                } on PlatformException {
                  if (context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        content: Text(
                          'Peta belum bisa dibuka di perangkat ini.',
                        ),
                      ),
                    );
                  }
                }
              },
              child: const Text('Buka di peta'),
            ),
          ),
          const SizedBox(height: 8),
          Text(
            '${(location['latitude'] as num).toStringAsFixed(5)}, '
            '${(location['longitude'] as num).toStringAsFixed(5)}',
            style: const TextStyle(color: muted),
          ),
          if (location['inCampus'] case final bool inside)
            Text(
              inside ? 'Di dalam area kampus uji' : 'Di luar area kampus uji',
            ),
          if (location['distanceToPost'] case final num distance)
            Text(
              '${distance.round()} m dari pos uji',
              style: const TextStyle(color: muted),
            ),
        ],
      ],
    );
  }
}

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:geolocator/geolocator.dart';

typedef Json = Map<String, dynamic>;

const suggestedServer = String.fromEnvironment(
  'DEMO_SERVER',
  defaultValue: 'http://10.0.2.2:5000',
);

Uri demoServer(String input) {
  final text = input.trim();
  final uri = Uri.tryParse(text.contains('://') ? text : 'http://$text');
  final ip = uri == null ? null : InternetAddress.tryParse(uri.host);
  final bytes = ip?.rawAddress;
  final direct =
      bytes != null &&
      bytes.length == 4 &&
      (bytes[0] == 127 ||
          bytes[0] == 10 ||
          (bytes[0] == 192 && bytes[1] == 168) ||
          (bytes[0] == 172 && bytes[1] >= 16 && bytes[1] <= 31));
  if (uri == null ||
      (!direct && uri.host != 'localhost') ||
      uri.scheme != 'http' ||
      uri.userInfo.isNotEmpty ||
      uri.hasQuery ||
      uri.hasFragment ||
      (uri.path.isNotEmpty && uri.path != '/')) {
    throw const FormatException(
      'Masukkan alamat IPv4 lokal laptop, misalnya 192.168.1.10:5000.',
    );
  }
  return uri.replace(port: uri.hasPort ? uri.port : 5000, path: '/');
}

double haversine(Json first, Json second) {
  double radians(num degrees) => degrees * math.pi / 180;
  final aLat = first['latitude'] as num;
  final bLat = second['latitude'] as num;
  final deltaLat = radians(bLat - aLat);
  final deltaLon = radians(
    (second['longitude'] as num) - (first['longitude'] as num),
  );
  final a =
      math.pow(math.sin(deltaLat / 2), 2) +
      math.cos(radians(aLat)) *
          math.cos(radians(bLat)) *
          math.pow(math.sin(deltaLon / 2), 2);
  return 2 * 6371000 * math.asin(math.sqrt(a.clamp(0, 1)));
}

class ApiFailure implements Exception {
  const ApiFailure(this.code, this.message);
  final int code;
  final String message;
}

class DemoApi {
  DemoApi(this.origin, [this.session]);
  final Uri origin;
  Json? session;
  final _http = HttpClient()..connectionTimeout = const Duration(seconds: 3);

  Future<Json> call(
    String method,
    String route, {
    Json? body,
    bool renew = true,
  }) async {
    final request = await _http.openUrl(method, origin.resolve('/api/$route'));
    final token = session?['token'] as String?;
    if (token != null) {
      request.headers.set(HttpHeaders.authorizationHeader, 'Bearer $token');
    }
    final bytes = body == null ? const <int>[] : utf8.encode(jsonEncode(body));
    request.contentLength = bytes.length;
    if (body != null) {
      request.headers.contentType = ContentType.json;
      request.add(bytes);
    }
    final response = await request.close().timeout(const Duration(seconds: 5));
    final payload = await response
        .transform(utf8.decoder)
        .join()
        .timeout(const Duration(seconds: 5));
    if (response.statusCode == 401 &&
        renew &&
        session?['refreshToken'] is String) {
      session = await call(
        'POST',
        'session/refresh',
        body: {'refreshToken': session!['refreshToken']},
        renew: false,
      );
      return call(method, route, body: body, renew: false);
    }
    if (response.statusCode >= 400 &&
        response.headers.contentType?.mimeType != 'application/json') {
      throw ApiFailure(
        response.statusCode,
        'Backend demo mengembalikan kesalahan. Coba lagi.',
      );
    }
    final data = jsonDecode(payload) as Json;
    if (response.statusCode >= 400) {
      throw ApiFailure(
        response.statusCode,
        data['error'] as String? ?? 'Backend demo belum siap.',
      );
    }
    return data;
  }

  void close() => _http.close(force: true);
}

class SosController extends ChangeNotifier with WidgetsBindingObserver {
  static const _storage = MethodChannel('campus_safety/device');

  bool loading = true;
  bool signingIn = false;
  bool reauthenticationRequired = false;
  bool syncing = false;
  bool _savingFinish = false;
  bool _readingStatus = false;
  String? message;
  String serverInput = suggestedServer;
  Json? profile;
  Json? incident;
  int seconds = 0;
  DemoApi? _api;
  File? _file;
  Timer? _clock;
  Timer? _poll;
  Future<void> _write = Future.value();
  bool _visible = true;
  DateTime _nextPosition = DateTime.now();

  bool get signedIn => profile != null;
  bool get isStudent => profile?['role'] == 'student';
  String get status => incident?['status'] as String? ?? 'idle';
  bool get hasResponse => incident?['respondedAt'] != null;
  Json? get location => incident?['location'] as Json?;
  bool get canStart =>
      isStudent &&
      seconds == 0 &&
      !syncing &&
      (status == 'idle' || status == 'finished');
  bool get canEnd => isStudent && (status == 'pending' || status == 'active');
  final Set<String> _retryStatuses = {'pending', 'closing'};

  Future<void> initialize() async {
    WidgetsBinding.instance.addObserver(this);
    try {
      final directory = await _storage.invokeMethod<String>('stateDirectory');
      if (directory == null) {
        throw const FileSystemException('Folder aplikasi tidak tersedia.');
      }
      _file = File('$directory/campus-safety-demo.json');
      if (await _file!.exists()) {
        final state = jsonDecode(await _file!.readAsString()) as Json;
        serverInput = state['server'] as String? ?? suggestedServer;
        profile = state['profile'] as Json?;
        incident = state['incident'] as Json?;
        if (status == 'locating') incident!['status'] = 'pending';
        if (profile != null && state['session'] is Json) {
          _api = DemoApi(demoServer(serverInput), state['session'] as Json);
        } else {
          profile = null;
        }
      }
    } catch (_) {
      profile = null;
      incident = null;
      message = 'Data demo di perangkat tidak bisa dibuka. Masuk kembali.';
    } finally {
      loading = false;
      notifyListeners();
      if (isStudent) _startPolling();
    }
  }

  Future<void> _persist() {
    final file = _file;
    if (file == null) {
      return Future.error(
        const FileSystemException('Penyimpanan belum tersedia.'),
      );
    }
    final snapshot = jsonEncode({
      'server': serverInput,
      'session': _api?.session,
      'profile': profile,
      'incident': incident,
    });
    _write = _write.catchError((Object _) {}).then((_) async {
      final temporary = File('${file.path}.tmp');
      await temporary.writeAsString(snapshot, flush: true);
      await temporary.rename(file.path);
    });
    return _write;
  }

  Future<bool> signIn(String address, String email, String password) async {
    if (signingIn) return false;
    signingIn = true;
    message = null;
    notifyListeners();
    DemoApi? next;
    try {
      next = DemoApi(demoServer(address));
      next.session = await next.call(
        'POST',
        'session',
        body: {'email': email.trim(), 'password': password},
      );
      final user = await next.call('GET', 'me');
      if (!const {'student', 'contact', 'campus'}.contains(user['role'])) {
        throw const ApiFailure(403, 'Peran akun ini tidak didukung.');
      }
      final sameSession =
          profile?['uid'] == user['uid'] && next.origin == _api?.origin;
      if (isStudent &&
          !canStart &&
          (!sameSession || user['role'] != 'student')) {
        throw const ApiFailure(
          403,
          'Masuk kembali dengan akun mahasiswa dan alamat yang sama untuk melanjutkan SOS.',
        );
      }
      final previous = (_api, profile, incident, serverInput);
      _api = next;
      if (!sameSession) incident = null;
      serverInput = next.origin.origin;
      profile = user;
      try {
        await _persist();
      } catch (_) {
        final (
          previousApi,
          previousProfile,
          previousIncident,
          previousAddress,
        ) = previous;
        _api = previousApi;
        profile = previousProfile;
        incident = previousIncident;
        serverInput = previousAddress;
        rethrow;
      }
      previous.$1?.close();
      next = null;
      reauthenticationRequired = false;
      if (isStudent) _startPolling();
      return true;
    } catch (error) {
      message = _describe(error);
      return false;
    } finally {
      next?.close();
      signingIn = false;
      notifyListeners();
    }
  }

  Future<void> signOut() async {
    if (isStudent && !canStart) return;
    _poll?.cancel();
    _api?.close();
    _api = null;
    profile = null;
    incident = null;
    message = null;
    try {
      await _persist();
    } catch (error) {
      message = _describe(error);
    } finally {
      notifyListeners();
    }
  }

  Future<({List<Json> alerts, bool canRespond})> readInbox() async {
    final api = _api;
    if (api == null || isStudent) {
      throw const ApiFailure(403, 'Masuk dengan akun penerima.');
    }
    try {
      final data = await api.call('GET', 'inbox');
      return (
        alerts: (data['alerts'] as List).cast<Json>(),
        canRespond: data['canRespond'] == true,
      );
    } on ApiFailure catch (error) {
      if (identical(_api, api)) {
        if (error.code == 403) {
          reauthenticationRequired = true;
          message = 'Akses penerima sudah berubah. Masuk kembali.';
        } else {
          _handleRequestError(error);
        }
        notifyListeners();
      }
      rethrow;
    }
  }

  Future<void> respond(String id) async {
    final api = _api;
    if (api == null || isStudent) {
      throw const ApiFailure(403, 'Masuk dengan akun penerima.');
    }
    try {
      await api.call('POST', 'inbox/$id/respond');
    } on ApiFailure catch (error) {
      if (identical(_api, api) && error.code == 401) {
        _handleRequestError(error);
        notifyListeners();
      }
      rethrow;
    }
  }

  Future<bool> saveContacts(Set<String> ids) async {
    final api = _api;
    if (api == null) return false;
    try {
      final result = await api.call(
        'PUT',
        'contacts',
        body: {'ids': ids.toList()},
      );
      profile?['contactIds'] = result['contactIds'];
      await _persist();
      return true;
    } catch (error) {
      _handleRequestError(error);
      return false;
    } finally {
      notifyListeners();
    }
  }

  void startCountdown() {
    if (!signedIn || !canStart) return;
    message = null;
    seconds = 5;
    notifyListeners();
    _clock = Timer.periodic(const Duration(seconds: 1), (timer) {
      seconds -= 1;
      if (seconds == 0) {
        timer.cancel();
        unawaited(_prepareIncident());
      } else {
        notifyListeners();
      }
    });
  }

  void cancelCountdown() {
    if (seconds == 0) return;
    _clock?.cancel();
    seconds = 0;
    message = 'Pengiriman SOS dibatalkan.';
    notifyListeners();
  }

  Future<void> _prepareIncident() async {
    final random = math.Random.secure();
    final id = List.generate(
      16,
      (_) => random.nextInt(256).toRadixString(16).padLeft(2, '0'),
    ).join();
    incident = {
      'id': id,
      'status': 'locating',
      'occurredAt': DateTime.now().toUtc().toIso8601String(),
      'location': null,
    };
    notifyListeners();
    try {
      await _persist();
    } catch (error) {
      incident = null;
      message = _describe(error);
      notifyListeners();
      return;
    }
    incident!['location'] = await _position(askPermission: true);
    incident!['status'] = 'pending';
    try {
      await _persist();
    } catch (error) {
      // The initial SOS is already durable. It can still be sent without location.
      incident!['location'] = null;
      message = _describe(error);
    }
    notifyListeners();
    await sync();
  }

  Future<void> finish() async {
    if (!canEnd) return;
    final previous = status;
    _savingFinish = true;
    incident!['status'] = 'closing';
    message = null;
    notifyListeners();
    try {
      await _persist();
    } catch (error) {
      incident!['status'] = previous;
      message = _describe(error);
      notifyListeners();
      return;
    } finally {
      _savingFinish = false;
    }
    await sync();
  }

  void _startPolling() {
    _poll?.cancel();
    _poll = Timer.periodic(
      const Duration(seconds: 5),
      (_) => unawaited(sync()),
    );
    unawaited(sync());
  }

  Future<void> sync() async {
    final api = _api;
    final entry = incident;
    if (!_visible ||
        reauthenticationRequired ||
        api == null ||
        entry == null ||
        syncing ||
        _savingFinish) {
      return;
    }
    final current = status;
    final shouldUpdate =
        current == 'active' && DateTime.now().isAfter(_nextPosition);
    if (!_retryStatuses.contains(current) && current != 'active') return;
    if (current == 'active' && !shouldUpdate) {
      await _readActiveState(api, entry);
      return;
    }
    syncing = true;
    notifyListeners();
    final route = 'sos/${entry['id']}';
    try {
      if (current == 'pending') {
        final result = await api.call(
          'POST',
          route,
          body: {
            'occurredAt': entry['occurredAt'],
            'location': entry['location'],
          },
        );
        if (status != current) return;
        entry['status'] = result['status'] as String;
        _nextPosition = DateTime.now().add(const Duration(seconds: 15));
      } else if (current == 'closing') {
        await api.call('POST', '$route/finish');
        entry['status'] = 'finished';
      } else {
        final result = await _updateLocation(api, route, entry);
        if (!_isActiveEntry(api, entry)) return;
        if (result != null) {
          await _receiveActiveState(entry, result);
          message = null;
        } else if (_visible) {
          unawaited(_readActiveState(api, entry));
        }
        return;
      }
      await _persist();
      message = null;
    } catch (error) {
      if (identical(_api, api)) _handleRequestError(error);
    } finally {
      syncing = false;
      if (_api != null) {
        notifyListeners();
        if (current != 'closing' && status == 'closing') unawaited(sync());
      }
    }
  }

  bool _isActiveEntry(DemoApi api, Json entry) =>
      identical(_api, api) && identical(incident, entry) && status == 'active';

  Future<void> _receiveActiveState(Json entry, Json result) async {
    final previousResponse = entry['respondedAt'];
    final respondedAt = result['respondedAt'] ?? previousResponse;
    final nextStatus = result['status'] as String;
    if (nextStatus == 'active' && respondedAt == previousResponse) return;
    entry['respondedAt'] = respondedAt;
    entry['status'] = nextStatus;
    try {
      await _persist();
    } catch (_) {
      entry['respondedAt'] = previousResponse;
      rethrow;
    }
  }

  Future<void> _readActiveState(DemoApi api, Json entry) async {
    if (_readingStatus) return;
    _readingStatus = true;
    try {
      final result = await api.call('GET', 'sos/${entry['id']}');
      if (!_isActiveEntry(api, entry)) return;
      await _receiveActiveState(entry, result);
      if (identical(_api, api) && status != 'closing') message = null;
    } catch (error) {
      if (_isActiveEntry(api, entry)) _handleRequestError(error);
    } finally {
      _readingStatus = false;
      if (identical(_api, api)) notifyListeners();
    }
  }

  Future<Json?> _updateLocation(DemoApi api, String route, Json entry) async {
    _nextPosition = DateTime.now().add(const Duration(seconds: 15));
    final position = await _position();
    if (!_visible || position == null || !_isActiveEntry(api, entry)) {
      return null;
    }
    entry['location'] = position;
    await _persist();
    if (!_visible || !_isActiveEntry(api, entry)) return null;
    return api.call('POST', '$route/location', body: {'location': position});
  }

  Future<Json?> _position({bool askPermission = false}) async {
    try {
      if (!await Geolocator.isLocationServiceEnabled()) return null;
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied && askPermission) {
        permission = await Geolocator.requestPermission();
      }
      if (permission != LocationPermission.always &&
          permission != LocationPermission.whileInUse) {
        return null;
      }
      const settings = LocationSettings(
        accuracy: LocationAccuracy.high,
        timeLimit: Duration(seconds: 7),
      );
      final position = await Geolocator.getCurrentPosition(
        locationSettings: settings,
      );
      return {
        'latitude': position.latitude,
        'longitude': position.longitude,
        'accuracy': position.accuracy,
        'observedAt': position.timestamp.toUtc().toIso8601String(),
      };
    } catch (_) {
      return null;
    }
  }

  void _handleRequestError(Object error) {
    if (error is ApiFailure && error.code == 401) {
      reauthenticationRequired = true;
      message = 'Sesi berakhir. Masuk kembali untuk melanjutkan.';
      return;
    }
    message = _describe(error);
  }

  String _describe(Object error) {
    if (error is ApiFailure) return error.message;
    if (error is FormatException) {
      return 'Periksa alamat laptop dan pastikan backend demo aktif.';
    }
    if (error is FileSystemException) {
      return 'Penyimpanan di perangkat gagal. Periksa ruang penyimpanan.';
    }
    return 'Koneksi ke laptop terputus. Pastikan perangkat terhubung ke jaringan demo.';
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _visible = state == AppLifecycleState.resumed;
    if (_visible) unawaited(sync());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _poll?.cancel();
    _clock?.cancel();
    _api?.close();
    _api = null;
    super.dispose();
  }
}

import 'dart:convert';
import 'dart:io';

import 'package:campus_safety_sos/sos.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

class _LoopbackHttp extends HttpOverrides {}

Future<void> _waitFor(bool Function() ready) async {
  final deadline = DateTime.now().add(const Duration(seconds: 15));
  while (!ready() && DateTime.now().isBefore(deadline)) {
    await Future<void>.delayed(const Duration(milliseconds: 30));
  }
  expect(ready(), isTrue, reason: 'The expected app state was never reached.');
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test(
    'pending SOS survives an app restart and retries the same request',
    () async {
      await HttpOverrides.runWithHttpOverrides(() async {
        final directory = await Directory.systemTemp.createTemp(
          'campus-sos-test-',
        );
        final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
        final attempts = <String>[];
        var reachable = false;
        final binding =
            TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
        const storage = MethodChannel('campus_safety/device');
        binding.setMockMethodCallHandler(storage, (_) async => directory.path);
        server.listen((request) async {
          final bytes = await request.expand((part) => part).toList();
          final path = request.uri.path;
          if (request.method == 'POST' &&
              request.contentLength != bytes.length) {
            request.response
              ..statusCode = HttpStatus.badRequest
              ..write('Expected a fixed request size.');
            await request.response.close();
            return;
          }
          final response = request.response
            ..headers.contentType = ContentType.json;
          switch (path) {
            case '/api/session':
              response.write(
                jsonEncode({'token': 'demo', 'refreshToken': 'demo'}),
              );
            case '/api/me':
              response.write(jsonEncode({'uid': 'student', 'role': 'student'}));
            default:
              attempts.add(path);
              if (!reachable) {
                response.statusCode = HttpStatus.serviceUnavailable;
              }
              response.write(
                jsonEncode(
                  reachable ? {'status': 'active'} : {'error': 'Offline'},
                ),
              );
          }
          await response.close();
        });

        SosController? controller;
        try {
          final first = SosController();
          controller = first;
          await first.initialize();
          expect(
            await first.signIn(
              '127.0.0.1:${server.port}',
              'demo@example.test',
              'demo',
            ),
            isTrue,
          );
          first.startCountdown();
          await _waitFor(() => attempts.isNotEmpty && !first.syncing);
          expect(first.status, 'pending');
          expect(first.location, isNull);
          final id = first.incident!['id'];
          first.dispose();

          final reopened = SosController();
          controller = reopened;
          await reopened.initialize();
          await _waitFor(() => attempts.length >= 2 && !reopened.syncing);
          expect(reopened.status, 'pending');
          expect(reopened.incident!['id'], id);
          reachable = true;
          await reopened.sync();
          expect(reopened.status, 'active');
          expect(attempts.toSet(), {'/api/sos/$id'});
        } finally {
          controller?.dispose();
          binding.setMockMethodCallHandler(storage, null);
          await server.close(force: true);
          for (final file in await directory.list().toList()) {
            if (file is File) await file.delete();
          }
          await directory.delete();
        }
      }, _LoopbackHttp());
    },
  );
}

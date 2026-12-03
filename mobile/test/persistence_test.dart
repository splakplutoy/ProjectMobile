import 'dart:async';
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
    'Sender retries after restart; recipient roles open the inbox',
    () async {
      await HttpOverrides.runWithHttpOverrides(() async {
        final directory = await Directory.systemTemp.createTemp(
          'campus-sos-test-',
        );
        final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
        final attempts = <String>[];
        var reachable = false;
        var expired = false;
        var inboxForbidden = false;
        String? respondedAt;
        var responsePosts = 0;
        var role = 'student';
        Completer<void>? holdCreate;
        Completer<void>? holdRead;
        Completer<void>? readStarted;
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
            case '/api/session/refresh':
              response.statusCode = HttpStatus.unauthorized;
              response.write(jsonEncode({'error': 'Sesi berakhir.'}));
            case '/api/me':
              response.write(jsonEncode({'uid': role, 'role': role}));
            case '/api/inbox':
              if (inboxForbidden) {
                response.statusCode = HttpStatus.forbidden;
                response.write(jsonEncode({'error': 'Akses ditolak.'}));
                break;
              }
              response.write(
                jsonEncode({
                  'canRespond': role == 'campus',
                  'alerts': [
                    {'id': 'test-sos'},
                  ],
                }),
              );
            case '/api/inbox/test-sos/respond':
              if (role != 'campus') {
                response.statusCode = HttpStatus.forbidden;
                response.write(
                  jsonEncode({'error': 'Gunakan akun petugas kampus.'}),
                );
                break;
              }
              responsePosts += 1;
              response.write(jsonEncode({'respondedAt': respondedAt}));
            default:
              attempts.add(path);
              final finishing = path.endsWith('/finish');
              if (request.method == 'GET' && holdRead != null) {
                readStarted!.complete();
                await holdRead.future;
              }
              if (!finishing && holdCreate != null) await holdCreate.future;
              if (expired) {
                response.statusCode = HttpStatus.unauthorized;
                response.write(jsonEncode({'error': 'Sesi berakhir.'}));
              } else if (!reachable) {
                response.statusCode = HttpStatus.serviceUnavailable;
                response.write(jsonEncode({'error': 'Offline'}));
              } else {
                response.write(
                  jsonEncode({
                    'status': finishing ? 'finished' : 'active',
                    if (request.method == 'GET') 'respondedAt': respondedAt,
                  }),
                );
              }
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
          expired = true;
          await reopened.sync();
          expect(reopened.reauthenticationRequired, isTrue);
          expect(reopened.incident!['id'], id);

          final address = '127.0.0.1:${server.port}';
          role = 'contact';
          expect(
            await reopened.signIn(address, 'demo@example.test', 'demo'),
            isFalse,
          );
          expect(reopened.incident!['id'], id);
          role = 'student';
          expired = false;
          reachable = true;
          expect(
            await reopened.signIn(address, 'demo@example.test', 'demo'),
            isTrue,
          );
          await _waitFor(
            () => reopened.status == 'active' && !reopened.syncing,
          );
          expect(reopened.reauthenticationRequired, isFalse);
          expect(attempts.toSet(), {'/api/sos/$id'});
          respondedAt = DateTime.now().toUtc().toIso8601String();
          await reopened.sync();
          expect(reopened.hasResponse, isTrue);
          final saved = File('${directory.path}/campus-safety-demo.json');
          final state = jsonDecode(await saved.readAsString()) as Json;
          expect((state['incident'] as Json)['respondedAt'], respondedAt);
          expect(reopened.canEnd, isTrue);
          holdRead = Completer<void>();
          readStarted = Completer<void>();
          final reading = reopened.sync();
          await readStarted.future.timeout(const Duration(seconds: 3));
          await reopened.finish();
          expect(reopened.status, 'finished');
          holdRead.complete();
          holdRead = null;
          await reading;
          expect(reopened.status, 'finished');

          attempts.clear();
          holdCreate = Completer<void>();
          reopened.startCountdown();
          await _waitFor(() => attempts.isNotEmpty && reopened.syncing);
          expect(reopened.canEnd, isTrue);
          await reopened.finish();
          expect(reopened.status, 'closing');
          holdCreate.complete();
          await _waitFor(
            () => reopened.status == 'finished' && !reopened.syncing,
          );
          final second = reopened.incident!['id'];
          expect(attempts, ['/api/sos/$second', '/api/sos/$second/finish']);
          await expectLater(reopened.readInbox(), throwsA(isA<ApiFailure>()));
          await reopened.signOut();

          for (final receiverRole in ['contact', 'campus']) {
            role = receiverRole;
            expect(
              await reopened.signIn(
                '127.0.0.1:${server.port}',
                'demo@example.test',
                'demo',
              ),
              isTrue,
            );
            expect(reopened.profile?['role'], receiverRole);
            final inbox = await reopened.readInbox();
            expect(inbox.alerts.single['id'], 'test-sos');
            expect(inbox.canRespond, receiverRole == 'campus');
            if (receiverRole == 'campus') {
              await reopened.respond('test-sos');
            } else {
              await expectLater(
                reopened.respond('test-sos'),
                throwsA(isA<ApiFailure>()),
              );
            }
            reopened.startCountdown();
            expect(reopened.seconds, 0);
            inboxForbidden = true;
            await expectLater(reopened.readInbox(), throwsA(isA<ApiFailure>()));
            expect(reopened.reauthenticationRequired, isTrue);
            inboxForbidden = false;
            await reopened.signOut();
            expect(reopened.signedIn, isFalse);
          }
          expect(responsePosts, 1);
        } finally {
          if (holdCreate != null && !holdCreate.isCompleted) {
            holdCreate.complete();
          }
          if (holdRead != null && !holdRead.isCompleted) holdRead.complete();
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

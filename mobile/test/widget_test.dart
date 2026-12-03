import 'package:campus_safety_sos/main.dart';
import 'package:campus_safety_sos/sos.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

class _TestRecipient extends SosController {
  _TestRecipient({this.withLocation = true, this.loseReceipt = false});

  final bool withLocation;
  final bool loseReceipt;
  String? respondedTo;

  @override
  Future<void> respond(String id) async {
    respondedTo = id;
    if (loseReceipt) throw StateError('The response was lost after saving');
  }

  @override
  Future<({List<Json> alerts, bool canRespond})> readInbox() async => (
    canRespond: profile?['role'] == 'campus',
    alerts: [
      {
        'id': 'test-alert',
        'status': 'active',
        'senderName': 'Mahasiswa uji',
        'occurredAt': '2026-12-03T09:00:00Z',
        if (respondedTo != null) 'respondedAt': '2026-12-03T09:00:01Z',
        if (withLocation)
          'location': {
            'latitude': -7.9608,
            'longitude': 112.6174,
            'accuracy': 15,
            'observedAt': DateTime.now()
                .subtract(const Duration(seconds: 30))
                .toIso8601String(),
          },
      },
    ],
  );
}

void main() {
  test('normalizes and limits demo server addresses to the LAN', () {
    expect(demoServer('192.168.1.10').origin, 'http://192.168.1.10:5000');
    expect(demoServer('http://10.0.2.2:5000').origin, 'http://10.0.2.2:5000');
    expect(() => demoServer('https://host.example'), throwsFormatException);
    expect(
      () => demoServer('http://192.168.1.10/not-the-demo'),
      throwsFormatException,
    );
  });

  test('Haversine gives distance between two points on the equator', () {
    const first = {'latitude': 0, 'longitude': 0};
    const second = {'latitude': 0, 'longitude': 1};
    expect(haversine(first, first), 0);
    expect(haversine(first, second), closeTo(111195, 2));
  });

  testWidgets('cancelling during countdown leaves no incident', (tester) async {
    final controller = SosController()
      ..profile = {'uid': 'student', 'role': 'student'};
    controller.startCountdown();
    expect(controller.seconds, 5);
    await tester.pump(const Duration(seconds: 2));
    expect(controller.seconds, greaterThan(0));
    controller.cancelCountdown();
    await tester.pump(const Duration(seconds: 10));
    expect(controller.status, 'idle');
    expect(controller.incident, isNull);
    controller.dispose();
  });
  testWidgets('recipient sees the Android inbox and map action', (
    tester,
  ) async {
    final controller = _TestRecipient()
      ..profile = {'uid': 'contact', 'role': 'contact', 'name': 'Kontak uji'};
    await tester.pumpWidget(MaterialApp(home: RecipientHome(sos: controller)));
    await tester.pump();
    expect(find.text('Kotak masuk SOS'), findsOneWidget);
    expect(find.text('Mahasiswa uji'), findsOneWidget);
    expect(find.text('Buka di peta'), findsOneWidget);
    expect(
      find.textContaining(RegExp(r'Diperbarui \d+ detik lalu')),
      findsOneWidget,
    );
    expect(find.text('Akurasi sekitar 15 m'), findsOneWidget);
    expect(find.text('Saya tanggapi'), findsNothing);
    expect(find.text('Minta bantuan'), findsNothing);
    await tester.pumpWidget(const SizedBox.shrink());
    controller.dispose();
  });

  testWidgets('campus operator can respond without a location', (tester) async {
    final controller = _TestRecipient(withLocation: false, loseReceipt: true)
      ..profile = {'uid': 'campus', 'role': 'campus', 'name': 'Petugas uji'};
    await tester.pumpWidget(MaterialApp(home: RecipientHome(sos: controller)));
    await tester.pump();
    expect(find.text('Koordinat belum tersedia.'), findsOneWidget);
    await tester.tap(find.text('Saya tanggapi'));
    await tester.pump();
    expect(controller.respondedTo, 'test-alert');
    expect(find.text('Tanggapan belum tercatat. Coba lagi.'), findsOneWidget);
    await tester.pump(const Duration(seconds: 2));
    await tester.pump();
    expect(find.text('Tanggapan belum tercatat. Coba lagi.'), findsNothing);
    expect(find.text('Petugas kampus mulai menanggapi'), findsOneWidget);
    expect(find.text('Saya tanggapi'), findsNothing);
    await tester.pumpWidget(const SizedBox.shrink());
    controller.dispose();
  });
}

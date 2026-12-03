import 'package:campus_safety_sos/sos.dart';
import 'package:flutter_test/flutter_test.dart';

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
    final controller = SosController()..profile = {'uid': 'student'};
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
}

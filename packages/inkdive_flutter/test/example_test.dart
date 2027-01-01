import 'dart:convert';
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import '../example/lib/main.dart';
import 'fixtures.dart';

void main() {
  test('the offline example uses the same canonical content fixture', () {
    expect(jsonDecode(File('example/assets/document.json').readAsStringSync()),
        fixture('all-blocks.blocks.json'));
  });

  testWidgets(
      'standalone example supports themes, text scaling and newer content',
      (tester) async {
    await tester.pumpWidget(
        ReaderExample(initialData: fixture('all-blocks.blocks.json')));
    await tester.pumpAndSettle();
    expect(find.text('Inkdive reader'), findsOneWidget);
    await tester.tap(find.text('Dark theme'));
    await tester.pumpAndSettle();
    expect(find.text('Light theme'), findsOneWidget);
    await tester.tap(find.text('Show newer content'));
    await tester.pumpAndSettle();
    expect(find.text('This part cannot be displayed.'), findsOneWidget);
    await tester.tap(find.text('Text: 100%'));
    await tester.pumpAndSettle();
    expect(find.text('Text: 200%'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}

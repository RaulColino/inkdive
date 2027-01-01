import 'dart:convert';
import 'dart:io';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:inkdive_flutter/inkdive_flutter.dart';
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

  testWidgets('preserves system text scaling when 200% toggle is off',
      (tester) async {
    await tester.pumpWidget(MediaQuery(
        data: const MediaQueryData(textScaler: TextScaler.linear(1.75)),
        child: ReaderExample(initialData: fixture('all-blocks.blocks.json'))));
    await tester.pumpAndSettle();
    final readerContext = tester.element(find.byType(InkdiveReader));
    expect(MediaQuery.textScalerOf(readerContext).scale(16), 28);
  });

  testWidgets(
      'example controls meet tap target, label, and contrast guidelines in light and dark themes',
      (tester) async {
    final semantics = tester.ensureSemantics();
    try {
      await tester.pumpWidget(
          ReaderExample(initialData: fixture('all-blocks.blocks.json')));
      await tester.pumpAndSettle();
      for (final buttonLabel in ['Dark theme', 'Light theme']) {
        await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
        await expectLater(tester, meetsGuideline(iOSTapTargetGuideline));
        await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
        await expectLater(tester, meetsGuideline(textContrastGuideline));
        if (buttonLabel == 'Dark theme') {
          await tester.tap(find.text('Dark theme'));
          await tester.pumpAndSettle();
        }
      }
    } finally {
      semantics.dispose();
    }
  });
}

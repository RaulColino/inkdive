import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:inkdive_flutter/inkdive_flutter.dart';
import 'fixtures.dart';

Widget host(InkdiveDocument document,
        {ValueChanged<String>? onLink,
        InkdiveImageBuilder? imageBuilder,
        InkdiveUnsupportedBuilder? unsupportedBuilder,
        InkdiveLabels labels = const InkdiveLabels(),
        double scale = 1}) =>
    WidgetsApp(
        color: const Color(0xfffafafa),
        textStyle: const TextStyle(
            fontSize: 16, color: Color(0xff202020), height: 1.4),
        builder: (context, _) => MediaQuery(
            data: MediaQuery.of(context)
                .copyWith(textScaler: TextScaler.linear(scale)),
            child: FocusScope(
                autofocus: true,
                child: SingleChildScrollView(
                    child: InkdiveReader(
                        document: document,
                        onLink: onLink,
                        imageBuilder: imageBuilder,
                        unsupportedBuilder: unsupportedBuilder,
                        labels: labels)))));

void main() {
  testWidgets('wraps long link text inside narrow nested containers',
      (tester) async {
    tester.view.physicalSize = const Size(360, 480);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final label = List.filled(100, 'A long link').join(' ');
    final document = decodeBlocks([
      {
        'type': 'quote',
        'blocks': [
          {
            'type': 'list',
            'ordered': false,
            'items': [
              [
                {
                  'type': 'paragraph',
                  'text': [
                    {
                      'text': label,
                      'link': {'url': './guide'}
                    }
                  ]
                }
              ]
            ]
          }
        ]
      }
    ]);
    await tester.pumpWidget(host(document, scale: 2, onLink: (_) {}));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(tester.getRect(find.text(label)).right, lessThanOrEqualTo(360));
  });
  testWidgets(
      'renders every shared fixture with core widgets and no image fetches',
      (tester) async {
    for (final entry in manifest['producerCases']! as List<Object?>) {
      final item = entry! as Map<String, Object?>;
      final document = decodeBlocks(fixture(item['blocks']! as String));
      await tester.pumpWidget(host(document));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull, reason: item['name']! as String);
      expect(find.byType(Image), findsNothing);
    }
  });

  testWidgets('preserves image requests and puts diagrams on white',
      (tester) async {
    final requests = <InkdiveImageRequest>[];
    final document = decodeBlocks([
      {'type': 'image', 'src': 'asset:map', 'alt': 'Two paths'},
      {'type': 'diagram', 'src': './process.png', 'alt': 'A process'},
    ]);
    await tester.pumpWidget(host(document, imageBuilder: (context, image) {
      requests.add(image);
      return SizedBox(
          key: ValueKey(image.src),
          height: 80,
          child: const ColoredBox(color: Color(0xffdddddd)));
    }));
    expect(requests.map((image) => image.src), ['asset:map', './process.png']);
    expect(requests.map((image) => image.diagram), [false, true]);
    final colors = tester.widgetList<ColoredBox>(find.ancestor(
        of: find.byKey(const ValueKey('./process.png')),
        matching: find.byType(ColoredBox)));
    expect(colors.any((box) => box.color == const Color(0xffffffff)), isTrue);
    expect(tester.takeException(), isNull);
  });

  testWidgets('passes the exact target through pointer and keyboard activation',
      (tester) async {
    final targets = <String>[];
    final document = decodeBlocks([
      {
        'type': 'paragraph',
        'text': [
          {
            'text': 'Open',
            'link': {'url': 'app:guide/intro'}
          }
        ]
      }
    ]);
    await tester.pumpWidget(host(document, onLink: targets.add));
    await tester.tap(find.text('Open'));
    expect(targets, ['app:guide/intro']);
    await tester.sendKeyEvent(LogicalKeyboardKey.tab);
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    expect(targets, ['app:guide/intro', 'app:guide/intro']);
    expect(tester.takeException(), isNull);
  });

  testWidgets('exposes native headings, descriptions, check states and links',
      (tester) async {
    final semantics = tester.ensureSemantics();
    try {
      final document = decodeBlocks([
        {
          'type': 'heading',
          'level': 2,
          'text': [
            {'text': 'Overview'}
          ]
        },
        {'type': 'image', 'src': 'asset:map', 'alt': 'A described map'},
        {'type': 'image', 'src': 'asset:decoration', 'alt': ''},
        {
          'type': 'checklist',
          'items': [
            {
              'checked': true,
              'blocks': [
                {
                  'type': 'paragraph',
                  'text': [
                    {'text': 'Completed task'}
                  ]
                }
              ]
            }
          ]
        },
        {
          'type': 'paragraph',
          'text': [
            {
              'text': 'Open',
              'link': {'url': './guide'}
            }
          ]
        },
      ]);
      await tester.pumpWidget(host(document, onLink: (_) {}));
      expect(tester.getSemantics(find.text('Overview')),
          isSemantics(label: 'Overview', isHeader: true));
      expect(find.bySemanticsLabel('A described map'), findsOneWidget);
      expect(tester.getSemantics(find.bySemanticsLabel('A described map')),
          isSemantics(label: 'A described map', isImage: true));
      expect(
          tester.getSemantics(find.text('Open')),
          isSemantics(
              label: 'Open',
              isLink: true,
              hasTapAction: true,
              isFocusable: true));
      expect(find.bySemanticsLabel('asset:decoration'), findsNothing);
      final checked = tester
          .widgetList<Semantics>(find.byType(Semantics))
          .where((widget) => widget.properties.checked == true);
      expect(checked, hasLength(1));
      expect(checked.single.properties.readOnly, isTrue);
    } finally {
      semantics.dispose();
    }
  });

  testWidgets('switches tab panels and announces selection', (tester) async {
    final semantics = tester.ensureSemantics();
    try {
      final document = decodeBlocks([
        {
          'type': 'tabs',
          'tabs': [
            {
              'label': 'First',
              'blocks': [
                {
                  'type': 'paragraph',
                  'text': [
                    {'text': 'First body'}
                  ]
                }
              ]
            },
            {
              'label': 'Second',
              'blocks': [
                {
                  'type': 'paragraph',
                  'text': [
                    {'text': 'Second body'}
                  ]
                }
              ]
            },
          ]
        }
      ]);
      await tester.pumpWidget(host(document));
      expect(find.text('First body'), findsOneWidget);
      expect(find.text('Second body'), findsNothing);
      await tester.tap(find.text('Second'));
      await tester.pumpAndSettle();
      expect(find.text('Second body'), findsOneWidget);
      expect(find.text('First body'), findsNothing);
      expect(
          tester.getSemantics(find.text('Second')),
          isSemantics(
              label: 'Second',
              isButton: true,
              isSelected: true,
              hasTapAction: true,
              isFocusable: true));
      await tester.pumpWidget(host(document));
      expect(find.text('Second body'), findsOneWidget);
      expect(tester.takeException(), isNull);
    } finally {
      semantics.dispose();
    }
  });

  testWidgets('keeps known nested content around localized fallbacks',
      (tester) async {
    final cases = fixture(manifest['readerCases']! as String)! as List<Object?>;
    final entry = cases
        .cast<Map<String, Object?>>()
        .firstWhere((item) => item['name'] == 'unknown-nested-blocks');
    final document = decodeBlocks(entry['blocks']);
    await tester.pumpWidget(host(document,
        labels: const InkdiveLabels(
            unsupportedContent: 'Contenido no disponible')));
    expect(find.text('Contenido no disponible'), findsNWidgets(6));
    expect(find.text('Quote.'), findsOneWidget);
    expect(find.text('Tab body.'), findsOneWidget);
    await tester.pumpWidget(host(document,
        unsupportedBuilder: (context, block) => const Text('Host fallback')));
    expect(find.text('Host fallback'), findsNWidgets(6));
    expect(tester.takeException(), isNull);
  });

  testWidgets(
      'fits narrow viewports at 200 percent text with horizontal table/code scrolling',
      (tester) async {
    tester.view.physicalSize = const Size(360, 480);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final document = decodeBlocks(fixture('all-blocks.blocks.json'));
    await tester.pumpWidget(host(document, scale: 2, onLink: (_) {}));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(
        tester
            .widgetList<SingleChildScrollView>(
                find.byType(SingleChildScrollView))
            .where((view) => view.scrollDirection == Axis.horizontal)
            .length,
        greaterThanOrEqualTo(2));
    await tester.ensureVisible(find.text('Read').last);
    await tester.tap(find.text('Try').last);
    await tester.pumpAndSettle();
    expect(find.text('Try this example.'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}

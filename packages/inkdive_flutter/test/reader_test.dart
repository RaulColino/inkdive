import 'dart:ui' show CheckedState, Tristate;
import 'package:flutter/semantics.dart';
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
        InkdiveStyle style = const InkdiveStyle(),
        bool dark = false,
        double scale = 1}) =>
    WidgetsApp(
        color: dark ? const Color(0xff17191d) : const Color(0xfffafafa),
        textStyle: TextStyle(
            fontSize: 16,
            color: dark ? const Color(0xffe6e8ed) : const Color(0xff202020),
            height: 1.4),
        builder: (context, _) => MediaQuery(
            data: MediaQuery.of(context)
                .copyWith(textScaler: TextScaler.linear(scale)),
            child: ColoredBox(
                color: dark ? const Color(0xff17191d) : const Color(0xfffafafa),
                child: FocusScope(
                    autofocus: true,
                    child: SingleChildScrollView(
                        child: InkdiveReader(
                            document: document,
                            onLink: onLink,
                            imageBuilder: imageBuilder,
                            unsupportedBuilder: unsupportedBuilder,
                            style: style,
                            labels: labels))))));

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

  testWidgets('nested cards respect inner container width at 360px and 610px',
      (tester) async {
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    tester.view.devicePixelRatio = 1;
    final document = decodeBlocks([
      {
        'type': 'callout',
        'kind': 'info',
        'blocks': [
          {
            'type': 'cards',
            'cards': [
              {
                'title': 'Card A',
                'blocks': [
                  {
                    'type': 'paragraph',
                    'text': [
                      {'text': 'First card body'}
                    ]
                  }
                ]
              },
              {
                'title': 'Card B',
                'blocks': [
                  {
                    'type': 'paragraph',
                    'text': [
                      {'text': 'Second card body'}
                    ]
                  }
                ]
              }
            ]
          }
        ]
      },
      {
        'type': 'tabs',
        'tabs': [
          {
            'label': 'Cards tab',
            'blocks': [
              {
                'type': 'cards',
                'cards': [
                  {
                    'title': 'Tab Card 1',
                    'blocks': [
                      {
                        'type': 'paragraph',
                        'text': [
                          {'text': 'Tab card one'}
                        ]
                      }
                    ]
                  },
                  {
                    'title': 'Tab Card 2',
                    'blocks': [
                      {
                        'type': 'paragraph',
                        'text': [
                          {'text': 'Tab card two'}
                        ]
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    ]);

    for (final width in [360.0, 610.0]) {
      tester.view.physicalSize = Size(width, 900);
      await tester.pumpWidget(host(document));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull, reason: 'width=$width');
      final cardARect = tester.getRect(find.text('Card A'));
      final cardBRect = tester.getRect(find.text('Card B'));
      expect(cardARect.right, lessThanOrEqualTo(width));
      expect(cardBRect.right, lessThanOrEqualTo(width));
      // Inner panel width is width - 30 (< 600 at both 360 and 610), so cards stack vertically.
      expect(cardBRect.top, greaterThan(cardARect.bottom));
      final tab1Rect = tester.getRect(find.text('Tab Card 1'));
      final tab2Rect = tester.getRect(find.text('Tab Card 2'));
      expect(tab1Rect.right, lessThanOrEqualTo(width));
      expect(tab2Rect.right, lessThanOrEqualTo(width));
      expect(tab2Rect.top, greaterThan(tab1Rect.bottom));
    }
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

  testWidgets(
      'diagram fallback avoids white background in dark mode and keeps accessible labels',
      (tester) async {
    final semantics = tester.ensureSemantics();
    try {
      final document = decodeBlocks([
        {'type': 'diagram', 'src': './process.png', 'alt': ''},
      ]);
      await tester.pumpWidget(host(document, dark: true));
      await tester.pumpAndSettle();
      final whiteBoxes = tester.widgetList<ColoredBox>(find.ancestor(
          of: find.text('Image unavailable'),
          matching: find.byType(ColoredBox)));
      expect(
          whiteBoxes.any((box) => box.color == const Color(0xffffffff)), false);
      expect(
          find.bySemanticsLabel('Diagram. Image unavailable'), findsOneWidget);
      await expectLater(tester, meetsGuideline(textContrastGuideline));
    } finally {
      semantics.dispose();
    }
  });

  testWidgets(
      'passes the exact target through pointer and Enter only (Space does not activate links)',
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
    await tester.sendKeyEvent(LogicalKeyboardKey.space);
    await tester.pump();
    expect(targets, ['app:guide/intro']);
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    expect(targets, ['app:guide/intro', 'app:guide/intro']);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
      'exposes semantic roles, heading levels, isolated checklists, headers, and callout labels',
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
        {
          'type': 'heading',
          'level': 3,
          'text': [
            {'text': 'See '},
            {
              'text': 'docs',
              'link': {'url': './docs'}
            }
          ]
        },
        {'type': 'image', 'src': 'asset:map', 'alt': 'A described map'},
        {'type': 'image', 'src': 'asset:decoration', 'alt': ''},
        {
          'type': 'list',
          'ordered': false,
          'items': [
            [
              {
                'type': 'paragraph',
                'text': [
                  {'text': 'Bullet item'}
                ]
              }
            ]
          ]
        },
        {
          'type': 'checklist',
          'items': [
            {
              'checked': true,
              'blocks': [
                {
                  'type': 'paragraph',
                  'text': [
                    {'text': 'Completed '},
                    {
                      'text': 'details',
                      'link': {'url': './details'}
                    }
                  ]
                }
              ]
            }
          ]
        },
        {
          'type': 'callout',
          'kind': 'warn',
          'title': 'Heads up',
          'blocks': [
            {
              'type': 'paragraph',
              'text': [
                {'text': 'Careful.'}
              ]
            }
          ]
        },
        {
          'type': 'table',
          'align': ['left', 'right'],
          'header': [
            [
              {'text': 'Name'}
            ],
            [
              {'text': 'Value'}
            ]
          ],
          'rows': [
            [
              [
                {'text': 'Alpha'}
              ],
              [
                {'text': '42'}
              ]
            ]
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
      await tester.pumpAndSettle();

      final overviewNode = tester.getSemantics(find.text('Overview'));
      expect(overviewNode, isSemantics(label: 'Overview', isHeader: true));
      expect(overviewNode.getSemanticsData().headingLevel, 2);

      // Link inside heading keeps its own link node without merging headingLevel/header onto itself.
      final headingLink = tester.getSemantics(find.text('docs'));
      expect(headingLink.getSemanticsData().flagsCollection.isLink, true);
      expect(headingLink.getSemanticsData().flagsCollection.isHeader, false);

      // Bullet marker is excluded from semantics.
      expect(find.bySemanticsLabel('•'), findsNothing);

      // Checklist item exposes checked/readOnly without merging onto child link.
      final detailsLink = tester.getSemantics(find.text('details'));
      expect(detailsLink.getSemanticsData().flagsCollection.isLink, true);
      expect(detailsLink.getSemanticsData().flagsCollection.isChecked,
          CheckedState.none);
      final checked = tester
          .widgetList<Semantics>(find.byType(Semantics))
          .where((widget) => widget.properties.checked == true);
      expect(checked, hasLength(1));
      expect(checked.single.properties.readOnly, isTrue);

      // Callout displays non-color kind label.
      expect(find.text('Warning'), findsOneWidget);
      expect(find.text('Heads up'), findsOneWidget);

      // Table headers expose columnHeader role.
      final headerSemantics = tester
          .widgetList<Semantics>(find.byType(Semantics))
          .where((w) => w.properties.role == SemanticsRole.columnHeader);
      expect(headerSemantics, hasLength(2));

      // Image & link semantics (no imageBuilder in this test, so fallback mentions unavailability).
      expect(find.bySemanticsLabel('A described map. Image unavailable'),
          findsOneWidget);
      expect(
          tester.getSemantics(
              find.bySemanticsLabel('A described map. Image unavailable')),
          isSemantics(
              label: 'A described map. Image unavailable', isImage: true));
      expect(find.bySemanticsLabel('asset:decoration'), findsNothing);
      final openNode = tester.getSemantics(find.text('Open'));
      expect(
          openNode,
          isSemantics(
              label: 'Open',
              isLink: true,
              hasTapAction: true,
              isFocusable: true));
      expect(openNode.getSemanticsData().linkUrl, Uri.parse('./guide'));
      expect(tester.takeException(), isNull);
    } finally {
      semantics.dispose();
    }
  });

  testWidgets('switches tab panels via pointer and arrow keys', (tester) async {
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
      final secondNode = tester.getSemantics(find.text('Second'));
      expect(secondNode.role, SemanticsRole.tab);
      expect(secondNode.getSemanticsData().flagsCollection.isSelected,
          Tristate.isTrue);

      // Keyboard navigation with ArrowLeft / End / Home.
      await tester.sendKeyEvent(LogicalKeyboardKey.tab);
      await tester.pump();
      await tester.sendKeyEvent(LogicalKeyboardKey.home);
      await tester.pumpAndSettle();
      expect(find.text('First body'), findsOneWidget);
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowRight);
      await tester.pumpAndSettle();
      expect(find.text('Second body'), findsOneWidget);
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowLeft);
      await tester.pumpAndSettle();
      expect(find.text('First body'), findsOneWidget);
      await tester.sendKeyEvent(LogicalKeyboardKey.end);
      await tester.pumpAndSettle();
      expect(find.text('Second body'), findsOneWidget);
      expect(tester.takeException(), isNull);
    } finally {
      semantics.dispose();
    }
  });

  testWidgets('scrolls overflowing code and table blocks with arrow keys',
      (tester) async {
    tester.view.physicalSize = const Size(320, 600);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final longCode =
        List.filled(20, 'const longIdentifierName = 123;').join(' ');
    final document = decodeBlocks([
      {'type': 'code', 'language': 'ts', 'text': longCode},
      {
        'type': 'table',
        'align': ['left', 'left', 'left', 'left'],
        'header': [
          [
            {'text': 'Column One'}
          ],
          [
            {'text': 'Column Two'}
          ],
          [
            {'text': 'Column Three'}
          ],
          [
            {'text': 'Column Four'}
          ]
        ],
        'rows': [
          [
            [
              {'text': 'Value Alpha 123456'}
            ],
            [
              {'text': 'Value Beta 123456'}
            ],
            [
              {'text': 'Value Gamma 123456'}
            ],
            [
              {'text': 'Value Delta 123456'}
            ]
          ]
        ]
      }
    ]);
    await tester.pumpWidget(host(document));
    await tester.pumpAndSettle();

    final scrollables = tester
        .widgetList<SingleChildScrollView>(find.byType(SingleChildScrollView))
        .where((w) => w.scrollDirection == Axis.horizontal)
        .toList();
    expect(scrollables, hasLength(2));

    // Focus code block horizontal scroller and press ArrowRight.
    await tester.sendKeyEvent(LogicalKeyboardKey.tab);
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowRight);
    await tester.pump();
    expect(scrollables[0].controller!.offset, greaterThan(0));

    // Focus table block horizontal scroller and press ArrowRight.
    await tester.sendKeyEvent(LogicalKeyboardKey.tab);
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowRight);
    await tester.pump();
    expect(scrollables[1].controller!.offset, greaterThan(0));
    expect(tester.takeException(), isNull);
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

  testWidgets(
      'meets tap target, label, and contrast guidelines in light and dark modes',
      (tester) async {
    final semantics = tester.ensureSemantics();
    try {
      final document = decodeBlocks([
        {
          'type': 'callout',
          'kind': 'info',
          'title': 'Tip',
          'blocks': [
            {
              'type': 'paragraph',
              'text': [
                {'text': 'Body text inside callout.'}
              ]
            }
          ]
        },
        {
          'type': 'cards',
          'cards': [
            {
              'title': 'Guide',
              'link': {'url': './guide'},
              'blocks': [
                {
                  'type': 'paragraph',
                  'text': [
                    {'text': 'Open the guide.'}
                  ]
                }
              ]
            }
          ]
        },
        {
          'type': 'tabs',
          'tabs': [
            {
              'label': 'A',
              'blocks': [
                {
                  'type': 'paragraph',
                  'text': [
                    {'text': 'Tab A content'}
                  ]
                }
              ]
            },
            {
              'label': 'B',
              'blocks': [
                {
                  'type': 'paragraph',
                  'text': [
                    {'text': 'Tab B content'}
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
              'text': 'Standalone link',
              'link': {'url': './more'}
            }
          ]
        }
      ]);

      for (final dark in [false, true]) {
        await tester.pumpWidget(host(document, dark: dark, onLink: (_) {}));
        await tester.pumpAndSettle();
        await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
        await expectLater(tester, meetsGuideline(iOSTapTargetGuideline));
        await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
        await expectLater(tester, meetsGuideline(textContrastGuideline));
      }
    } finally {
      semantics.dispose();
    }
  });
}

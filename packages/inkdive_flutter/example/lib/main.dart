import 'dart:async';
import 'dart:convert';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:inkdive_flutter/inkdive_flutter.dart';

void main() => runApp(const ReaderExample());

class ReaderExample extends StatefulWidget {
  const ReaderExample({super.key, this.initialData});
  final Object? initialData;
  @override
  State<ReaderExample> createState() => _ReaderExampleState();
}

class _ReaderExampleState extends State<ReaderExample> {
  Object? source;
  InkdiveDocument? document;
  bool dark = false, largeText = false, futureContent = false;
  String? target;
  bool failed = false;

  @override
  void initState() {
    super.initState();
    if (widget.initialData != null) {
      source = widget.initialData;
      document = decodeBlocks(source);
    } else {
      unawaited(load());
    }
  }

  Future<void> load() async {
    try {
      final data =
          jsonDecode(await rootBundle.loadString('assets/document.json'));
      if (!mounted) return;
      setState(() {
        source = data;
        document = decodeBlocks(data);
        failed = false;
      });
    } on Object {
      if (mounted) setState(() => failed = true);
    }
  }

  void toggleFuture() {
    final data = source;
    if (data is! List<Object?>) return;
    setState(() {
      futureContent = !futureContent;
      final values = [...data];
      if (futureContent)
        values.insert(values.length > 1 ? 1 : 0,
            {'type': 'example.future', 'value': 'Newer content'});
      document = decodeBlocks(values);
    });
  }

  @override
  Widget build(BuildContext context) {
    final background = dark ? const Color(0xff17191d) : const Color(0xfffafafa);
    final foreground = dark ? const Color(0xffe6e8ed) : const Color(0xff252a33);
    final link = dark ? const Color(0xff9bbcff) : const Color(0xff315edb);
    return WidgetsApp(
        color: background,
        debugShowCheckedModeBanner: false,
        textStyle: TextStyle(
            fontFamily: 'sans-serif',
            fontSize: 17,
            height: 1.5,
            color: foreground),
        builder: (context, _) => FocusScope(
            autofocus: true,
            child: MediaQuery(
                data: MediaQuery.of(context)
                    .copyWith(textScaler: TextScaler.linear(largeText ? 2 : 1)),
                child: ColoredBox(
                    color: background,
                    child: SafeArea(
                        child: SingleChildScrollView(
                            child: Center(
                                child: ConstrainedBox(
                                    constraints:
                                        const BoxConstraints(maxWidth: 820),
                                    child: Padding(
                                        padding: const EdgeInsets.all(24),
                                        child: Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.stretch,
                                            children: [
                                              const Text('Inkdive reader',
                                                  style: TextStyle(
                                                      fontSize: 30,
                                                      fontWeight:
                                                          FontWeight.w700)),
                                              const Padding(
                                                  padding: EdgeInsets.only(
                                                      top: 6, bottom: 20),
                                                  child: Text(
                                                      'Portable content, native widgets.')),
                                              Wrap(
                                                  spacing: 10,
                                                  runSpacing: 10,
                                                  children: [
                                                    DemoButton(
                                                        label: dark
                                                            ? 'Light theme'
                                                            : 'Dark theme',
                                                        onPressed: () =>
                                                            setState(() =>
                                                                dark = !dark)),
                                                    DemoButton(
                                                        label: largeText
                                                            ? 'Text: 200%'
                                                            : 'Text: 100%',
                                                        onPressed: () =>
                                                            setState(() =>
                                                                largeText =
                                                                    !largeText)),
                                                    DemoButton(
                                                        label: futureContent
                                                            ? 'Hide newer content'
                                                            : 'Show newer content',
                                                        onPressed:
                                                            toggleFuture),
                                                  ]),
                                              Padding(
                                                  padding: const EdgeInsets
                                                      .symmetric(vertical: 20),
                                                  child: Semantics(
                                                      liveRegion: true,
                                                      child: Text(
                                                          target == null
                                                              ? 'Choose a link to see its target here.'
                                                              : 'Link target: $target',
                                                          style:
                                                              const TextStyle(
                                                                  fontSize:
                                                                      14)))),
                                              if (failed)
                                                const Text(
                                                    'The example content could not be loaded.')
                                              else if (document == null)
                                                const Text('Loading content…')
                                              else
                                                InkdiveReader(
                                                    document: document!,
                                                    style: InkdiveStyle(
                                                        linkColor: link),
                                                    onLink: (value) => setState(
                                                        () => target = value),
                                                    imageBuilder: (context,
                                                            image) =>
                                                        SizedBox(
                                                            height: image
                                                                    .diagram
                                                                ? 150
                                                                : 190,
                                                            child: CustomPaint(
                                                                painter: ExampleImagePainter(
                                                                    diagram: image
                                                                        .diagram)))),
                                              const SizedBox(height: 32),
                                            ]))))))))));
  }
}

class DemoButton extends StatefulWidget {
  const DemoButton({super.key, required this.label, required this.onPressed});
  final String label;
  final VoidCallback onPressed;
  @override
  State<DemoButton> createState() => _DemoButtonState();
}

class _DemoButtonState extends State<DemoButton> {
  bool focused = false;
  @override
  Widget build(BuildContext context) => Semantics(
      button: true,
      onTap: widget.onPressed,
      child: FocusableActionDetector(
          shortcuts: const {
            SingleActivator(LogicalKeyboardKey.enter): ActivateIntent(),
            SingleActivator(LogicalKeyboardKey.space): ActivateIntent()
          },
          actions: {
            ActivateIntent: CallbackAction<ActivateIntent>(onInvoke: (_) {
              widget.onPressed();
              return null;
            })
          },
          onShowFocusHighlight: (value) => setState(() => focused = value),
          child: GestureDetector(
              onTap: widget.onPressed,
              excludeFromSemantics: true,
              child: MouseRegion(
                  cursor: SystemMouseCursors.click,
                  child: DecoratedBox(
                      decoration: BoxDecoration(
                          border: Border.all(
                              color: focused
                                  ? const Color(0xff557fd0)
                                  : const Color(0xff888888),
                              width: focused ? 2 : 1),
                          borderRadius: BorderRadius.circular(7)),
                      child: Padding(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 14, vertical: 9),
                          child: Text(widget.label)))))));
}

/// Local illustration supplied by the example host: no asset service or network.
class ExampleImagePainter extends CustomPainter {
  const ExampleImagePainter({required this.diagram});
  final bool diagram;
  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(
        Offset.zero & size, Paint()..color = const Color(0xffedf2fa));
    if (diagram) {
      final first = Rect.fromLTWH(size.width * .1, size.height * .35,
          size.width * .3, size.height * .3);
      final second = Rect.fromLTWH(size.width * .6, size.height * .35,
          size.width * .3, size.height * .3);
      final paint = Paint()..color = const Color(0xff315edb);
      canvas.drawRRect(
          RRect.fromRectAndRadius(first, const Radius.circular(10)), paint);
      canvas.drawRRect(
          RRect.fromRectAndRadius(second, const Radius.circular(10)), paint);
      paint
        ..strokeWidth = 3
        ..style = PaintingStyle.stroke;
      canvas.drawLine(first.centerRight, second.centerLeft, paint);
      canvas.drawLine(
          second.centerLeft, second.centerLeft + const Offset(-10, -7), paint);
      canvas.drawLine(
          second.centerLeft, second.centerLeft + const Offset(-10, 7), paint);
    } else {
      final paint = Paint()
        ..color = const Color(0xff557fd0)
        ..strokeWidth = 7
        ..strokeCap = StrokeCap.round;
      canvas.drawLine(Offset(size.width * .12, size.height * .8),
          Offset(size.width * .88, size.height * .2), paint);
      paint.color = const Color(0xff388966);
      canvas.drawLine(Offset(size.width * .12, size.height * .2),
          Offset(size.width * .88, size.height * .8), paint);
      canvas.drawCircle(Offset(size.width * .5, size.height * .5), 14,
          Paint()..color = const Color(0xff252a33));
    }
  }

  @override
  bool shouldRepaint(ExampleImagePainter oldDelegate) =>
      oldDelegate.diagram != diagram;
}

import 'dart:math' as math;
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'model.dart';

typedef InkdiveImageBuilder = Widget Function(
    BuildContext context, InkdiveImageRequest image);
typedef InkdiveUnsupportedBuilder = Widget Function(
    BuildContext context, UnsupportedBlock block);

final class InkdiveImageRequest {
  const InkdiveImageRequest(
      {required this.src, required this.alt, required this.diagram});
  final String src;
  final String? alt;
  final bool diagram;
}

final class InkdiveLabels {
  const InkdiveLabels(
      {this.unsupportedContent = 'This part cannot be displayed.',
      this.imageUnavailable = 'Image unavailable',
      this.diagram = 'Diagram'});
  final String unsupportedContent, imageUnavailable, diagram;
}

/// Optional styling over the host's DefaultTextStyle. No Material or Cupertino
/// theme is required. Image loading and navigation remain host operations.
final class InkdiveStyle {
  const InkdiveStyle(
      {this.textStyle,
      this.linkColor = const Color(0xff315edb),
      this.borderColor = const Color(0x55808080),
      this.panelColor = const Color(0x0f808080),
      this.blockSpacing = 16,
      this.codeStyle,
      this.selectionColor = const Color(0x663158db)});
  final TextStyle? textStyle, codeStyle;
  final Color linkColor, borderColor, panelColor, selectionColor;
  final double blockSpacing;
}

class InkdiveReader extends StatelessWidget {
  const InkdiveReader(
      {super.key,
      required this.document,
      this.imageBuilder,
      this.onLink,
      this.unsupportedBuilder,
      this.style = const InkdiveStyle(),
      this.labels = const InkdiveLabels()});
  final InkdiveDocument document;
  final InkdiveImageBuilder? imageBuilder;
  final ValueChanged<String>? onLink;
  final InkdiveUnsupportedBuilder? unsupportedBuilder;
  final InkdiveStyle style;
  final InkdiveLabels labels;

  @override
  Widget build(BuildContext context) =>
      LayoutBuilder(builder: (context, constraints) {
        final width = constraints.hasBoundedWidth
            ? constraints.maxWidth
            : MediaQuery.sizeOf(context).width;
        final base = DefaultTextStyle.of(context).style.merge(style.textStyle);
        final render = _Render(style, labels, imageBuilder, onLink,
            unsupportedBuilder, base, math.max(1, width));
        return DefaultTextStyle(
            style: base,
            child:
                SizedBox(width: width, child: render.blocks(document.blocks)));
      });
}

final class _Render {
  const _Render(this.style, this.labels, this.imageBuilder, this.onLink,
      this.unsupportedBuilder, this.base, this.width);
  final InkdiveStyle style;
  final InkdiveLabels labels;
  final InkdiveImageBuilder? imageBuilder;
  final ValueChanged<String>? onLink;
  final InkdiveUnsupportedBuilder? unsupportedBuilder;
  final TextStyle base;
  final double width;

  Widget blocks(List<InkdiveBlock> values) => Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            for (var index = 0; index < values.length; index++)
              Padding(
                  key: ValueKey('${values[index].path}:$index'),
                  padding:
                      EdgeInsets.only(top: index == 0 ? 0 : style.blockSpacing),
                  child: block(values[index]))
          ]);

  Widget runs(List<TextRun> values,
          {TextStyle? textStyle,
          TextAlign align = TextAlign.start,
          double? maxWidth}) =>
      _Runs(
          values: values,
          base: base.merge(textStyle),
          style: style,
          onLink: onLink,
          align: align,
          width: maxWidth ?? width);

  Widget panel(Widget child, {Color? accent, bool quote = false}) =>
      DecoratedBox(
          decoration: BoxDecoration(
              color: quote ? null : style.panelColor,
              border: quote
                  ? BorderDirectional(
                      start: BorderSide(
                          color: accent ?? style.borderColor, width: 3))
                  : Border.all(color: accent ?? style.borderColor),
              borderRadius: quote ? null : BorderRadius.circular(8)),
          child: Padding(padding: const EdgeInsets.all(14), child: child));

  Widget block(InkdiveBlock value) => switch (value) {
        HeadingBlock() => Semantics(
            header: true,
            child: runs(value.text,
                textStyle: TextStyle(
                    fontSize: (base.fontSize ?? 16) *
                        [
                          2.0,
                          1.65,
                          1.4,
                          1.2,
                          1.1,
                          1.0
                        ][value.level.clamp(1, 6) - 1],
                    fontWeight: FontWeight.w700))),
        ParagraphBlock() => runs(value.text),
        ListBlock() => Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: [
                for (var i = 0; i < value.items.length; i++)
                  _listItem(value.ordered ? '${(value.start ?? 1) + i}.' : '•',
                      value.items[i])
              ]),
        ChecklistBlock() => Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: [
                for (final item in value.items)
                  Semantics(
                      checked: item.checked,
                      readOnly: true,
                      child: _listItem(item.checked ? '☑' : '☐', item.blocks,
                          hideMarker: true))
              ]),
        TableBlock() => _table(value),
        CodeBlock() => panel(SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Text(value.text,
                softWrap: false,
                style: base
                    .copyWith(fontFamily: 'monospace')
                    .merge(style.codeStyle)))),
        QuoteBlock() => panel(blocks(value.blocks), quote: true),
        DividerBlock() =>
          SizedBox(height: 1, child: ColoredBox(color: style.borderColor)),
        ImageBlock() => _image(value.src, value.alt, false),
        DiagramBlock() => _image(value.src, value.alt, true),
        CalloutBlock() => panel(
            Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (value.title != null)
                    Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: Text(value.title!,
                            style: base.copyWith(fontWeight: FontWeight.w700))),
                  blocks(value.blocks)
                ]),
            accent: switch (value.kind) {
              CalloutKind.info => const Color(0xff557fd0),
              CalloutKind.warn => const Color(0xffa47416),
              CalloutKind.error => const Color(0xffbc5656),
              CalloutKind.success => const Color(0xff388966)
            }),
        CardsBlock() => Wrap(
              spacing: style.blockSpacing,
              runSpacing: style.blockSpacing,
              children: [
                for (final card in value.cards)
                  SizedBox(
                      width: width >= 600
                          ? (width - style.blockSpacing) / 2
                          : width,
                      child: panel(Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            if (card.link != null)
                              _Action(
                                  link: true,
                                  onPressed: onLink == null
                                      ? null
                                      : () => onLink!(card.link!.url),
                                  child: Text(card.title,
                                      style: base.copyWith(
                                          fontWeight: FontWeight.w700,
                                          color: style.linkColor,
                                          decoration:
                                              TextDecoration.underline)))
                            else
                              Text(card.title,
                                  style: base.copyWith(
                                      fontWeight: FontWeight.w700)),
                            if (card.blocks.isNotEmpty)
                              Padding(
                                  padding: const EdgeInsets.only(top: 10),
                                  child: blocks(card.blocks))
                          ])))
              ]),
        TabsBlock() => _Tabs(block: value, render: this),
        UnsupportedBlock() => Builder(
            builder: (context) =>
                unsupportedBuilder?.call(context, value) ??
                panel(Text(labels.unsupportedContent))),
      };

  Widget _listItem(String marker, List<InkdiveBlock> children,
          {bool hideMarker = false}) =>
      Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            ConstrainedBox(
                constraints: BoxConstraints(maxWidth: math.min(88, width / 3)),
                child: Padding(
                    padding: const EdgeInsetsDirectional.only(end: 10),
                    child: ExcludeSemantics(
                        excluding: hideMarker, child: Text(marker)))),
            Expanded(child: blocks(children)),
          ]));

  Widget _image(String src, String? alt, bool diagram) =>
      Builder(builder: (context) {
        final request =
            InkdiveImageRequest(src: src, alt: alt, diagram: diagram);
        Widget image = imageBuilder?.call(context, request) ??
            panel(SizedBox(
                height: 100,
                child: Center(child: Text(labels.imageUnavailable))));
        image = ConstrainedBox(
            constraints: BoxConstraints(maxWidth: width), child: image);
        if (diagram)
          image = ColoredBox(color: const Color(0xffffffff), child: image);
        if (alt == '' && !diagram) return ExcludeSemantics(child: image);
        return Semantics(
            image: true,
            label: alt ?? labels.diagram,
            excludeSemantics: true,
            child: image);
      });

  Widget _table(TableBlock value) {
    final cellWidth = math.min(280.0, width * .8);
    Widget cell(List<TextRun> text, int column, bool header) => Padding(
        padding: const EdgeInsets.all(10),
        child: ConstrainedBox(
            constraints: BoxConstraints(maxWidth: cellWidth),
            child: runs(text,
                maxWidth: cellWidth,
                textStyle: header
                    ? const TextStyle(fontWeight: FontWeight.w700)
                    : null,
                align: switch (value.align[column]) {
                  TableAlignment.left => TextAlign.left,
                  TableAlignment.center => TextAlign.center,
                  TableAlignment.right => TextAlign.right,
                  null => TextAlign.start
                })));
    return SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Table(
            defaultColumnWidth: const IntrinsicColumnWidth(),
            border: TableBorder.all(color: style.borderColor),
            children: [
              TableRow(
                  decoration: BoxDecoration(color: style.panelColor),
                  children: [
                    for (var i = 0; i < value.header.length; i++)
                      cell(value.header[i], i, true)
                  ]),
              for (final row in value.rows)
                TableRow(children: [
                  for (var i = 0; i < row.length; i++) cell(row[i], i, false)
                ])
            ]));
  }
}

class _Runs extends StatelessWidget {
  const _Runs(
      {required this.values,
      required this.base,
      required this.style,
      required this.onLink,
      required this.align,
      required this.width});
  final List<TextRun> values;
  final TextStyle base;
  final InkdiveStyle style;
  final ValueChanged<String>? onLink;
  final TextAlign align;
  final double width;
  @override
  Widget build(BuildContext context) =>
      Text.rich(TextSpan(children: [for (final run in values) _span(run)]),
          style: base, textAlign: align, selectionColor: style.selectionColor);

  InlineSpan _span(TextRun run) {
    final textStyle = base
        .copyWith(
            fontWeight: run.bold ? FontWeight.w700 : null,
            fontStyle: run.italic ? FontStyle.italic : null,
            decoration: run.strike ? TextDecoration.lineThrough : null,
            fontFamily: run.code ? 'monospace' : null,
            backgroundColor: run.code ? style.panelColor : null)
        .merge(run.code ? style.codeStyle : null);
    if (run.link == null) return TextSpan(text: run.text, style: textStyle);
    return WidgetSpan(
        alignment: PlaceholderAlignment.baseline,
        baseline: TextBaseline.alphabetic,
        child: ConstrainedBox(
            constraints: BoxConstraints(maxWidth: width),
            child: _Action(
                link: true,
                onPressed: onLink == null ? null : () => onLink!(run.link!.url),
                child: Text(run.text,
                    style: textStyle.copyWith(
                        color: style.linkColor,
                        decoration: TextDecoration.combine([
                          TextDecoration.underline,
                          if (run.strike) TextDecoration.lineThrough
                        ]))))));
  }
}

class _Action extends StatefulWidget {
  const _Action(
      {required this.child,
      required this.onPressed,
      this.link = false,
      this.selected});
  final Widget child;
  final VoidCallback? onPressed;
  final bool link;
  final bool? selected;
  @override
  State<_Action> createState() => _ActionState();
}

class _ActionState extends State<_Action> {
  bool focused = false;
  @override
  Widget build(BuildContext context) => Semantics(
      link: widget.link,
      button: !widget.link,
      selected: widget.selected,
      onTap: widget.onPressed,
      child: FocusableActionDetector(
          enabled: widget.onPressed != null,
          shortcuts: const {
            SingleActivator(LogicalKeyboardKey.enter): ActivateIntent(),
            SingleActivator(LogicalKeyboardKey.space): ActivateIntent()
          },
          actions: {
            ActivateIntent: CallbackAction<ActivateIntent>(onInvoke: (_) {
              widget.onPressed?.call();
              return null;
            })
          },
          onShowFocusHighlight: (value) => setState(() => focused = value),
          child: GestureDetector(
              onTap: widget.onPressed,
              excludeFromSemantics: true,
              behavior: HitTestBehavior.opaque,
              child: MouseRegion(
                  cursor: widget.onPressed == null
                      ? SystemMouseCursors.basic
                      : SystemMouseCursors.click,
                  child: DecoratedBox(
                      decoration: BoxDecoration(
                          border: focused
                              ? Border.all(
                                  color: const Color(0xff557fd0), width: 2)
                              : null),
                      child: widget.child)))));
}

class _Tabs extends StatefulWidget {
  const _Tabs({required this.block, required this.render});
  final TabsBlock block;
  final _Render render;
  @override
  State<_Tabs> createState() => _TabsState();
}

class _TabsState extends State<_Tabs> {
  int selected = 0;
  @override
  void didUpdateWidget(covariant _Tabs oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!identical(oldWidget.block, widget.block)) selected = 0;
  }

  @override
  Widget build(BuildContext context) {
    final tabs = widget.block.tabs, render = widget.render;
    if (tabs.isEmpty) return const SizedBox.shrink();
    return render.panel(Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (var i = 0; i < tabs.length; i++)
              _Action(
                  selected: i == selected,
                  onPressed: () => setState(() => selected = i),
                  child: DecoratedBox(
                      decoration: BoxDecoration(
                          color: i == selected ? render.style.panelColor : null,
                          borderRadius: BorderRadius.circular(6)),
                      child: Padding(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 12, vertical: 8),
                          child: Text(tabs[i].label,
                              style: render.base.copyWith(
                                  fontWeight: i == selected
                                      ? FontWeight.w700
                                      : FontWeight.normal)))))
          ]),
          Padding(
              padding: const EdgeInsets.only(top: 14),
              child: render.blocks(tabs[selected].blocks)),
        ]));
  }
}

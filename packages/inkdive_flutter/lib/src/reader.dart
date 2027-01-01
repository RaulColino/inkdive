import 'dart:math' as math;
import 'package:flutter/semantics.dart';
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
      this.diagram = 'Diagram',
      this.calloutInfo = 'Note',
      this.calloutWarn = 'Warning',
      this.calloutError = 'Error',
      this.calloutSuccess = 'Success'});
  final String unsupportedContent,
      imageUnavailable,
      diagram,
      calloutInfo,
      calloutWarn,
      calloutError,
      calloutSuccess;
}

/// Optional styling over the host's DefaultTextStyle. No Material or Cupertino
/// theme is required. Image loading and navigation remain host operations.
final class InkdiveStyle {
  const InkdiveStyle(
      {this.textStyle,
      this.linkColor,
      this.focusColor,
      this.borderColor = const Color(0x55808080),
      this.panelColor = const Color(0x0f808080),
      this.blockSpacing = 16,
      this.codeStyle,
      this.selectionColor = const Color(0x663158db)});
  final TextStyle? textStyle, codeStyle;
  final Color? linkColor, focusColor;
  final Color borderColor, panelColor, selectionColor;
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

  _Render withWidth(double nextWidth) => _Render(style, labels, imageBuilder,
      onLink, unsupportedBuilder, base, math.max(1, nextWidth));

  bool get _darkText => (base.color?.computeLuminance() ?? 0) <= 0.5;
  Color get linkColor =>
      style.linkColor ??
      (_darkText ? const Color(0xff315edb) : const Color(0xff9bbcff));
  Color get focusColor => style.focusColor ?? linkColor;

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
          double? maxWidth,
          bool standaloneLink = false}) =>
      _Runs(
          values: values,
          base: base.merge(textStyle),
          style: style,
          linkColor: linkColor,
          focusColor: focusColor,
          onLink: onLink,
          align: align,
          width: maxWidth ?? width,
          standaloneLink: standaloneLink);

  Widget panel(Widget Function(_Render render) build,
          {Color? accent, bool quote = false}) =>
      DecoratedBox(
          decoration: BoxDecoration(
              color: quote ? null : style.panelColor,
              border: quote
                  ? BorderDirectional(
                      start: BorderSide(
                          color: accent ?? style.borderColor, width: 3))
                  : Border.all(color: accent ?? style.borderColor),
              borderRadius: quote ? null : BorderRadius.circular(8)),
          child: Padding(
              padding: const EdgeInsets.all(14),
              child: LayoutBuilder(
                  builder: (context, constraints) => build(withWidth(
                      constraints.hasBoundedWidth
                          ? constraints.maxWidth
                          : width)))));

  Widget block(InkdiveBlock value) => switch (value) {
        HeadingBlock() => () {
            final hasLink = value.text.any((run) => run.link != null);
            return Semantics(
                container: true,
                explicitChildNodes: hasLink,
                header: true,
                headingLevel: value.level.clamp(1, 6),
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
                        fontWeight: FontWeight.w700)));
          }(),
        ParagraphBlock() => runs(value.text,
            standaloneLink: value.text.length == 1 &&
                value.text.first.link != null &&
                onLink != null),
        ListBlock() => Semantics(
            role: SemanticsRole.list,
            container: true,
            explicitChildNodes: true,
            child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                mainAxisSize: MainAxisSize.min,
                children: [
                  for (var i = 0; i < value.items.length; i++)
                    Semantics(
                        role: SemanticsRole.listItem,
                        container: true,
                        explicitChildNodes: true,
                        child: _listItem(
                            value.ordered ? '${(value.start ?? 1) + i}.' : '•',
                            value.items[i],
                            hideMarker: !value.ordered))
                ])),
        ChecklistBlock() => Semantics(
            role: SemanticsRole.list,
            container: true,
            explicitChildNodes: true,
            child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                mainAxisSize: MainAxisSize.min,
                children: [
                  for (final item in value.items)
                    Semantics(
                        role: SemanticsRole.listItem,
                        container: true,
                        explicitChildNodes: true,
                        checked: item.checked,
                        readOnly: true,
                        child: _listItem(
                            item.checked ? '☑\uFE0E' : '☐\uFE0E', item.blocks,
                            hideMarker: true))
                ])),
        TableBlock() => _table(value),
        CodeBlock() => panel((_) => _HorizontalScroll(
            focusColor: focusColor,
            child: Text(value.text,
                softWrap: false,
                style: base
                    .copyWith(fontFamily: 'monospace')
                    .merge(style.codeStyle)))),
        QuoteBlock() =>
          panel((inner) => inner.blocks(value.blocks), quote: true),
        DividerBlock() =>
          SizedBox(height: 1, child: ColoredBox(color: style.borderColor)),
        ImageBlock() => _image(value.src, value.alt, false),
        DiagramBlock() => _image(value.src, value.alt, true),
        CalloutBlock() => Semantics(
            container: true,
            explicitChildNodes: true,
            child: panel(
                (inner) => Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Semantics(
                              header: true,
                              container: true,
                              child: Padding(
                                  padding: const EdgeInsets.only(bottom: 8),
                                  child: Wrap(
                                      spacing: 8,
                                      runSpacing: 2,
                                      crossAxisAlignment:
                                          WrapCrossAlignment.center,
                                      children: [
                                        Text(
                                            switch (value.kind) {
                                              CalloutKind.info =>
                                                labels.calloutInfo,
                                              CalloutKind.warn =>
                                                labels.calloutWarn,
                                              CalloutKind.error =>
                                                labels.calloutError,
                                              CalloutKind.success =>
                                                labels.calloutSuccess
                                            },
                                            style: base.copyWith(
                                                fontWeight: FontWeight.w700)),
                                        if (value.title != null)
                                          Text(value.title!,
                                              style: base.copyWith(
                                                  fontWeight: FontWeight.w700)),
                                      ]))),
                          inner.blocks(value.blocks)
                        ]),
                accent: switch (value.kind) {
                  CalloutKind.info => const Color(0xff557fd0),
                  CalloutKind.warn => const Color(0xffa47416),
                  CalloutKind.error => const Color(0xffbc5656),
                  CalloutKind.success => const Color(0xff388966)
                })),
        CardsBlock() => Wrap(
              spacing: style.blockSpacing,
              runSpacing: style.blockSpacing,
              children: [
                for (final card in value.cards)
                  SizedBox(
                      width: width >= 600
                          ? (width - style.blockSpacing) / 2
                          : width,
                      child: panel((inner) => Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                if (card.link != null)
                                  _Action(
                                      link: true,
                                      url: card.link!.url,
                                      focusColor: focusColor,
                                      minHeight: 48,
                                      alignment:
                                          AlignmentDirectional.centerStart,
                                      onPressed: onLink == null
                                          ? null
                                          : () => onLink!(card.link!.url),
                                      child: Text(card.title,
                                          style: base.copyWith(
                                              fontWeight: FontWeight.w700,
                                              color: linkColor,
                                              decoration:
                                                  TextDecoration.underline)))
                                else
                                  Text(card.title,
                                      style: base.copyWith(
                                          fontWeight: FontWeight.w700)),
                                if (card.blocks.isNotEmpty)
                                  Padding(
                                      padding: const EdgeInsets.only(top: 10),
                                      child: inner.blocks(card.blocks))
                              ])))
              ]),
        TabsBlock() => _Tabs(block: value, render: this),
        UnsupportedBlock() => Builder(
            builder: (context) =>
                unsupportedBuilder?.call(context, value) ??
                panel((_) => Text(labels.unsupportedContent))),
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
            Expanded(
                child: LayoutBuilder(
                    builder: (context, constraints) => withWidth(
                            constraints.hasBoundedWidth
                                ? constraints.maxWidth
                                : width)
                        .blocks(children))),
          ]));

  Widget _image(String src, String? alt, bool diagram) =>
      Builder(builder: (context) {
        final request =
            InkdiveImageRequest(src: src, alt: alt, diagram: diagram);
        final description = (alt == null || alt.trim().isEmpty)
            ? (diagram ? labels.diagram : null)
            : alt;
        if (imageBuilder != null) {
          Widget image = imageBuilder!(context, request);
          image = ConstrainedBox(
              constraints: BoxConstraints(maxWidth: width), child: image);
          if (diagram) {
            image = ColoredBox(color: const Color(0xffffffff), child: image);
          }
          if (!diagram && alt == '') return ExcludeSemantics(child: image);
          return Semantics(
              image: true,
              label: description,
              excludeSemantics: true,
              child: image);
        }
        final fallback = ConstrainedBox(
            constraints: BoxConstraints(maxWidth: width),
            child: panel((_) => ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 100),
                child: Center(child: Text(labels.imageUnavailable)))));
        if (!diagram && alt == '') return ExcludeSemantics(child: fallback);
        return Semantics(
            image: true,
            label: description == null
                ? labels.imageUnavailable
                : '$description. ${labels.imageUnavailable}',
            excludeSemantics: true,
            child: fallback);
      });

  Widget _table(TableBlock value) {
    final cellWidth = math.min(280.0, width * .8);
    Widget cell(List<TextRun> text, int column, bool header) {
      final content = Padding(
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
      return header
          ? Semantics(
              role: SemanticsRole.columnHeader, container: true, child: content)
          : content;
    }

    return _HorizontalScroll(
        focusColor: focusColor,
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

class _HorizontalScroll extends StatefulWidget {
  const _HorizontalScroll({required this.child, required this.focusColor});
  final Widget child;
  final Color focusColor;
  @override
  State<_HorizontalScroll> createState() => _HorizontalScrollState();
}

class _HorizontalScrollState extends State<_HorizontalScroll> {
  final ScrollController _controller = ScrollController();
  bool _focused = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _scrollBy(double delta) {
    if (!_controller.hasClients) return;
    final position = _controller.position;
    final next = (position.pixels + delta)
        .clamp(position.minScrollExtent, position.maxScrollExtent);
    if (next != position.pixels) _controller.jumpTo(next);
  }

  @override
  Widget build(BuildContext context) => Focus(
      onFocusChange: (value) => setState(() => _focused = value),
      onKeyEvent: (node, event) {
        if (event is! KeyDownEvent && event is! KeyRepeatEvent) {
          return KeyEventResult.ignored;
        }
        if (!_controller.hasClients ||
            _controller.position.maxScrollExtent <= 0) {
          return KeyEventResult.ignored;
        }
        if (event.logicalKey == LogicalKeyboardKey.arrowRight) {
          _scrollBy(64);
          return KeyEventResult.handled;
        }
        if (event.logicalKey == LogicalKeyboardKey.arrowLeft) {
          _scrollBy(-64);
          return KeyEventResult.handled;
        }
        return KeyEventResult.ignored;
      },
      child: DecoratedBox(
          decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(4),
              border: _focused
                  ? Border.all(color: widget.focusColor, width: 2)
                  : null),
          child: RawScrollbar(
              controller: _controller,
              child: SingleChildScrollView(
                  controller: _controller,
                  scrollDirection: Axis.horizontal,
                  child: widget.child))));
}

class _Runs extends StatelessWidget {
  const _Runs(
      {required this.values,
      required this.base,
      required this.style,
      required this.linkColor,
      required this.focusColor,
      required this.onLink,
      required this.align,
      required this.width,
      this.standaloneLink = false});
  final List<TextRun> values;
  final TextStyle base;
  final InkdiveStyle style;
  final Color linkColor;
  final Color focusColor;
  final ValueChanged<String>? onLink;
  final TextAlign align;
  final double width;
  final bool standaloneLink;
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
                url: run.link!.url,
                focusColor: focusColor,
                minHeight: standaloneLink ? 48 : null,
                alignment: standaloneLink
                    ? AlignmentDirectional.centerStart
                    : Alignment.center,
                onPressed: onLink == null ? null : () => onLink!(run.link!.url),
                child: Text(run.text,
                    style: textStyle.copyWith(
                        color: linkColor,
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
      required this.focusColor,
      this.link = false,
      this.url,
      this.selected,
      this.role,
      this.inMutuallyExclusiveGroup = false,
      this.focusNode,
      this.minWidth,
      this.minHeight,
      this.alignment});
  final Widget child;
  final VoidCallback? onPressed;
  final Color focusColor;
  final bool link;
  final String? url;
  final bool? selected;
  final SemanticsRole? role;
  final bool inMutuallyExclusiveGroup;
  final FocusNode? focusNode;
  final double? minWidth;
  final double? minHeight;
  final AlignmentGeometry? alignment;
  @override
  State<_Action> createState() => _ActionState();
}

class _ActionState extends State<_Action> {
  bool focused = false;
  @override
  Widget build(BuildContext context) {
    final shortcuts = widget.link
        ? const <ShortcutActivator, Intent>{
            SingleActivator(LogicalKeyboardKey.enter): ActivateIntent(),
            SingleActivator(LogicalKeyboardKey.space):
                ScrollIntent(direction: AxisDirection.down),
          }
        : const <ShortcutActivator, Intent>{
            SingleActivator(LogicalKeyboardKey.enter): ActivateIntent(),
            SingleActivator(LogicalKeyboardKey.space): ActivateIntent(),
          };
    Widget content = DecoratedBox(
        decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(4),
            border: focused
                ? Border.all(color: widget.focusColor, width: 2)
                : null),
        child: Padding(
            padding: widget.link && widget.minHeight == null
                ? const EdgeInsets.symmetric(horizontal: 2, vertical: 1)
                : EdgeInsets.zero,
            child: widget.child));
    if (widget.minWidth != null || widget.minHeight != null) {
      content = ConstrainedBox(
          constraints: BoxConstraints(
              minWidth: widget.minWidth ?? 0, minHeight: widget.minHeight ?? 0),
          child: Align(
              alignment: widget.alignment ?? Alignment.center,
              widthFactor: 1,
              heightFactor: 1,
              child: content));
    }
    return Semantics(
        container: true,
        role: widget.role,
        link: widget.link,
        button: !widget.link && widget.role == null,
        enabled: widget.onPressed != null,
        selected: widget.selected,
        inMutuallyExclusiveGroup: widget.inMutuallyExclusiveGroup,
        linkUrl: widget.link && widget.url != null
            ? Uri.tryParse(widget.url!)
            : null,
        onTap: widget.onPressed,
        child: FocusableActionDetector(
            focusNode: widget.focusNode,
            enabled: widget.onPressed != null,
            shortcuts: shortcuts,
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
                    child: content))));
  }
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
  final List<FocusNode> _nodes = [];

  void _syncNodes(int count) {
    while (_nodes.length < count) {
      _nodes.add(FocusNode());
    }
    while (_nodes.length > count) {
      _nodes.removeLast().dispose();
    }
  }

  @override
  void initState() {
    super.initState();
    _syncNodes(widget.block.tabs.length);
  }

  @override
  void didUpdateWidget(covariant _Tabs oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!identical(oldWidget.block, widget.block)) selected = 0;
    _syncNodes(widget.block.tabs.length);
  }

  @override
  void dispose() {
    for (final node in _nodes) {
      node.dispose();
    }
    super.dispose();
  }

  void _select(int index) {
    final next = index.clamp(0, widget.block.tabs.length - 1);
    setState(() => selected = next);
    _nodes[next].requestFocus();
  }

  @override
  Widget build(BuildContext context) {
    final tabs = widget.block.tabs, render = widget.render;
    if (tabs.isEmpty) return const SizedBox.shrink();
    final isRtl = Directionality.of(context) == TextDirection.rtl;
    return render.panel((inner) => Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: [
              Focus(
                  onKeyEvent: (node, event) {
                    if (event is! KeyDownEvent) return KeyEventResult.ignored;
                    if (event.logicalKey == LogicalKeyboardKey.arrowRight) {
                      _select((selected + (isRtl ? -1 : 1) + tabs.length) %
                          tabs.length);
                      return KeyEventResult.handled;
                    }
                    if (event.logicalKey == LogicalKeyboardKey.arrowLeft) {
                      _select((selected + (isRtl ? 1 : -1) + tabs.length) %
                          tabs.length);
                      return KeyEventResult.handled;
                    }
                    if (event.logicalKey == LogicalKeyboardKey.home) {
                      _select(0);
                      return KeyEventResult.handled;
                    }
                    if (event.logicalKey == LogicalKeyboardKey.end) {
                      _select(tabs.length - 1);
                      return KeyEventResult.handled;
                    }
                    return KeyEventResult.ignored;
                  },
                  child: Semantics(
                      role: SemanticsRole.tabBar,
                      container: true,
                      explicitChildNodes: true,
                      child: Wrap(spacing: 8, runSpacing: 8, children: [
                        for (var i = 0; i < tabs.length; i++)
                          _Action(
                              role: SemanticsRole.tab,
                              selected: i == selected,
                              inMutuallyExclusiveGroup: true,
                              focusNode: _nodes[i],
                              focusColor: inner.focusColor,
                              minWidth: 48,
                              minHeight: 48,
                              onPressed: () => setState(() => selected = i),
                              child: DecoratedBox(
                                  decoration: BoxDecoration(
                                      border: Border(
                                          bottom: BorderSide(
                                              color: i == selected
                                                  ? inner.linkColor
                                                  : const Color(0x00000000),
                                              width: 2.5))),
                                  child: Padding(
                                      padding: const EdgeInsets.symmetric(
                                          horizontal: 12, vertical: 10),
                                      child: Text(tabs[i].label,
                                          style: inner.base.copyWith(
                                              fontWeight: i == selected
                                                  ? FontWeight.w700
                                                  : FontWeight.normal)))))
                      ]))),
              Padding(
                  padding: const EdgeInsets.only(top: 14),
                  child: Semantics(
                      role: SemanticsRole.tabPanel,
                      container: true,
                      child: inner.blocks(tabs[selected].blocks))),
            ]));
  }
}

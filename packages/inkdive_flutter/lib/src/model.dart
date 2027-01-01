const inkdiveBlockFormatVersion = 1;

const inkdiveBlockTypes = <String>{
  'heading',
  'paragraph',
  'list',
  'checklist',
  'table',
  'code',
  'quote',
  'divider',
  'image',
  'diagram',
  'callout',
  'cards',
  'tabs',
};

typedef JsonObject = Map<String, Object?>;

enum DecodeIssueCode { invalidBody, invalidBlock, unknownBlock, limitExceeded }

enum TableAlignment { left, center, right }

enum CalloutKind { info, warn, error, success }

/// A diagnostic location is a JSON Pointer into the input block array.
final class DecodeIssue {
  const DecodeIssue(
      {required this.code, required this.path, required this.message});
  final DecodeIssueCode code;
  final String path;
  final String message;
}

final class InkdiveDocument {
  InkdiveDocument(Iterable<InkdiveBlock> blocks,
      [Iterable<DecodeIssue> issues = const []])
      : blocks = List.unmodifiable(blocks),
        issues = List.unmodifiable(issues);
  final List<InkdiveBlock> blocks;
  final List<DecodeIssue> issues;

  /// Only complete, supported data can be serialized. Cache original wire data
  /// when unknown content must survive a round trip through an older reader.
  List<JsonObject> toJson() => blocks.map((block) => block.toJson()).toList();
}

final class InkdiveLink {
  const InkdiveLink(this.url);
  final String url;
  JsonObject toJson() => {'url': url};
}

final class TextRun {
  const TextRun(
      {required this.text,
      this.bold = false,
      this.italic = false,
      this.strike = false,
      this.code = false,
      this.link});
  final String text;
  final bool bold, italic, strike, code;
  final InkdiveLink? link;
  JsonObject toJson() => {
        'text': text,
        if (bold) 'bold': true,
        if (italic) 'italic': true,
        if (strike) 'strike': true,
        if (code) 'code': true,
        if (link != null) 'link': link!.toJson()
      };
}

List<JsonObject> _textJson(List<TextRun> text) =>
    text.map((run) => run.toJson()).toList();
List<JsonObject> _blocksJson(List<InkdiveBlock> blocks) =>
    blocks.map((block) => block.toJson()).toList();
List<List<TextRun>> _cells(Iterable<Iterable<TextRun>> cells) =>
    List.unmodifiable(cells.map(List<TextRun>.unmodifiable));

sealed class InkdiveBlock {
  const InkdiveBlock(this.path);
  final String path;
  String get type;
  JsonObject toJson();
}

final class HeadingBlock extends InkdiveBlock {
  HeadingBlock(
      {required this.level, required Iterable<TextRun> text, String path = ''})
      : text = List.unmodifiable(text),
        super(path);
  final int level;
  final List<TextRun> text;
  @override
  String get type => 'heading';
  @override
  JsonObject toJson() =>
      {'type': type, 'level': level, 'text': _textJson(text)};
}

final class ParagraphBlock extends InkdiveBlock {
  ParagraphBlock({required Iterable<TextRun> text, String path = ''})
      : text = List.unmodifiable(text),
        super(path);
  final List<TextRun> text;
  @override
  String get type => 'paragraph';
  @override
  JsonObject toJson() => {'type': type, 'text': _textJson(text)};
}

final class ListBlock extends InkdiveBlock {
  ListBlock(
      {required this.ordered,
      this.start,
      required Iterable<Iterable<InkdiveBlock>> items,
      String path = ''})
      : items = List.unmodifiable(items.map(List<InkdiveBlock>.unmodifiable)),
        super(path);
  final bool ordered;
  final int? start;
  final List<List<InkdiveBlock>> items;
  @override
  String get type => 'list';
  @override
  JsonObject toJson() => {
        'type': type,
        'ordered': ordered,
        if (start != null) 'start': start,
        'items': items.map(_blocksJson).toList()
      };
}

final class ChecklistItem {
  ChecklistItem({required this.checked, required Iterable<InkdiveBlock> blocks})
      : blocks = List.unmodifiable(blocks);
  final bool checked;
  final List<InkdiveBlock> blocks;
  JsonObject toJson() => {'checked': checked, 'blocks': _blocksJson(blocks)};
}

final class ChecklistBlock extends InkdiveBlock {
  ChecklistBlock({required Iterable<ChecklistItem> items, String path = ''})
      : items = List.unmodifiable(items),
        super(path);
  final List<ChecklistItem> items;
  @override
  String get type => 'checklist';
  @override
  JsonObject toJson() =>
      {'type': type, 'items': items.map((item) => item.toJson()).toList()};
}

final class TableBlock extends InkdiveBlock {
  TableBlock(
      {required Iterable<TableAlignment?> align,
      required Iterable<Iterable<TextRun>> header,
      required Iterable<Iterable<Iterable<TextRun>>> rows,
      String path = ''})
      : align = List.unmodifiable(align),
        header = _cells(header),
        rows = List.unmodifiable(rows.map(_cells)),
        super(path);
  final List<TableAlignment?> align;
  final List<List<TextRun>> header;
  final List<List<List<TextRun>>> rows;
  @override
  String get type => 'table';
  @override
  JsonObject toJson() => {
        'type': type,
        'align': align.map((value) => value?.name).toList(),
        'header': header.map(_textJson).toList(),
        'rows': rows.map((row) => row.map(_textJson).toList()).toList()
      };
}

final class CodeBlock extends InkdiveBlock {
  const CodeBlock({required this.text, this.language, String path = ''})
      : super(path);
  final String text;
  final String? language;
  @override
  String get type => 'code';
  @override
  JsonObject toJson() =>
      {'type': type, 'text': text, if (language != null) 'language': language};
}

final class QuoteBlock extends InkdiveBlock {
  QuoteBlock({required Iterable<InkdiveBlock> blocks, String path = ''})
      : blocks = List.unmodifiable(blocks),
        super(path);
  final List<InkdiveBlock> blocks;
  @override
  String get type => 'quote';
  @override
  JsonObject toJson() => {'type': type, 'blocks': _blocksJson(blocks)};
}

final class DividerBlock extends InkdiveBlock {
  const DividerBlock({String path = ''}) : super(path);
  @override
  String get type => 'divider';
  @override
  JsonObject toJson() => {'type': type};
}

final class ImageBlock extends InkdiveBlock {
  const ImageBlock({required this.src, required this.alt, String path = ''})
      : super(path);
  final String src, alt;
  @override
  String get type => 'image';
  @override
  JsonObject toJson() => {'type': type, 'src': src, 'alt': alt};
}

final class DiagramBlock extends InkdiveBlock {
  const DiagramBlock({required this.src, this.alt, String path = ''})
      : super(path);
  final String src;
  final String? alt;
  @override
  String get type => 'diagram';
  @override
  JsonObject toJson() =>
      {'type': type, 'src': src, if (alt != null) 'alt': alt};
}

final class CalloutBlock extends InkdiveBlock {
  CalloutBlock(
      {required this.kind,
      this.title,
      required Iterable<InkdiveBlock> blocks,
      String path = ''})
      : blocks = List.unmodifiable(blocks),
        super(path);
  final CalloutKind kind;
  final String? title;
  final List<InkdiveBlock> blocks;
  @override
  String get type => 'callout';
  @override
  JsonObject toJson() => {
        'type': type,
        'kind': kind.name,
        if (title != null) 'title': title,
        'blocks': _blocksJson(blocks)
      };
}

final class InkdiveCard {
  InkdiveCard(
      {required this.title, this.link, required Iterable<InkdiveBlock> blocks})
      : blocks = List.unmodifiable(blocks);
  final String title;
  final InkdiveLink? link;
  final List<InkdiveBlock> blocks;
  JsonObject toJson() => {
        'title': title,
        if (link != null) 'link': link!.toJson(),
        'blocks': _blocksJson(blocks)
      };
}

final class CardsBlock extends InkdiveBlock {
  CardsBlock({required Iterable<InkdiveCard> cards, String path = ''})
      : cards = List.unmodifiable(cards),
        super(path);
  final List<InkdiveCard> cards;
  @override
  String get type => 'cards';
  @override
  JsonObject toJson() =>
      {'type': type, 'cards': cards.map((card) => card.toJson()).toList()};
}

final class InkdiveTab {
  InkdiveTab({required this.label, required Iterable<InkdiveBlock> blocks})
      : blocks = List.unmodifiable(blocks);
  final String label;
  final List<InkdiveBlock> blocks;
  JsonObject toJson() => {'label': label, 'blocks': _blocksJson(blocks)};
}

final class TabsBlock extends InkdiveBlock {
  TabsBlock({required Iterable<InkdiveTab> tabs, String path = ''})
      : tabs = List.unmodifiable(tabs),
        super(path);
  final List<InkdiveTab> tabs;
  @override
  String get type => 'tabs';
  @override
  JsonObject toJson() =>
      {'type': type, 'tabs': tabs.map((tab) => tab.toJson()).toList()};
}

/// A display fallback, never a valid replacement to serialize into the source.
final class UnsupportedBlock extends InkdiveBlock {
  const UnsupportedBlock(
      {required this.issue, this.wireType, required String path})
      : super(path);
  final DecodeIssue issue;
  final String? wireType;
  @override
  String get type => wireType ?? 'unknown';
  @override
  JsonObject toJson() => throw UnsupportedError(
      'A display fallback cannot be serialized as published content.');
}

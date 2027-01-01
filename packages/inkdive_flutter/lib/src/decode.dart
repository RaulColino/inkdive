import 'dart:collection';
import 'model.dart';

/// Decode a version 1 block array. Unknown and malformed blocks become local
/// fallbacks; valid siblings and containers remain readable.
InkdiveDocument decodeBlocks(Object? value,
    {int maxDepth = 64, int maxNodes = 10000}) {
  if (maxDepth < 1 || maxDepth > 256)
    throw RangeError.range(maxDepth, 1, 256, 'maxDepth');
  if (maxNodes < 1)
    throw RangeError.value(maxNodes, 'maxNodes', 'Must be positive');
  return _Decoder(maxDepth, maxNodes).decode(value);
}

final class _Invalid implements Exception {
  const _Invalid(this.path, this.message);
  final String path, message;
}

final class _Budget implements Exception {
  const _Budget(this.path);
  final String path;
}

final class _Decoder {
  _Decoder(this.maxDepth, this.maxNodes);
  final int maxDepth, maxNodes;
  final issues = <DecodeIssue>[];
  final active = HashSet<Object>.identity();
  int count = 0;
  bool exhausted = false;

  InkdiveDocument decode(Object? value) {
    if (value is! List) {
      return InkdiveDocument([
        fallback('', DecodeIssueCode.invalidBody, 'Expected a block array.')
      ], issues);
    }
    return InkdiveDocument(blocks(value, '', 0), issues);
  }

  UnsupportedBlock fallback(String path, DecodeIssueCode code, String message,
      {String? wireType, String? location}) {
    final issue =
        DecodeIssue(code: code, path: location ?? path, message: message);
    issues.add(issue);
    return UnsupportedBlock(issue: issue, wireType: wireType, path: path);
  }

  void take(String path) {
    if (++count > maxNodes) {
      exhausted = true;
      throw _Budget(path);
    }
  }

  Map<Object?, Object?> map(Object? value, String path) {
    if (value is! Map) throw _Invalid(path, 'Expected an object.');
    return value.cast<Object?, Object?>();
  }

  List<Object?> list(Object? value, String path) {
    if (value is! List) throw _Invalid(path, 'Expected an array.');
    return value.cast<Object?>();
  }

  String string(Object? value, String path, {bool nonempty = false}) {
    if (value is! String || nonempty && value.isEmpty)
      throw _Invalid(path, 'Expected ${nonempty ? 'a nonempty' : 'a'} string.');
    return value;
  }

  bool boolean(Object? value, String path) {
    if (value is! bool) throw _Invalid(path, 'Expected a boolean.');
    return value;
  }

  int integer(Object? value, String path) {
    if (value is! num || !value.isFinite || value != value.truncateToDouble())
      throw _Invalid(path, 'Expected an integer.');
    return value.toInt();
  }

  T? optional<T>(Map<Object?, Object?> object, String key, String path,
          T Function(Object?, String) read) =>
      object.containsKey(key) ? read(object[key], '$path/$key') : null;

  InkdiveLink link(Object? value, String path) {
    take(path);
    final item = map(value, path);
    return InkdiveLink(string(item['url'], '$path/url'));
  }

  List<TextRun> text(Object? value, String path) {
    take(path);
    final items = list(value, path);
    return [
      for (var index = 0; index < items.length; index++)
        run(items[index], '$path/$index')
    ];
  }

  TextRun run(Object? value, String path) {
    take(path);
    final item = map(value, path);
    bool flag(String key) {
      if (!item.containsKey(key)) return false;
      if (item[key] != true)
        throw _Invalid(
            '$path/$key', 'Formatting flags must be true or omitted.');
      return true;
    }

    return TextRun(
        text: string(item['text'], '$path/text'),
        bold: flag('bold'),
        italic: flag('italic'),
        strike: flag('strike'),
        code: flag('code'),
        link: optional(item, 'link', path, link));
  }

  List<InkdiveBlock> blocks(List<Object?> items, String path, int depth) {
    final result = <InkdiveBlock>[];
    for (var index = 0; index < items.length && !exhausted; index++)
      result.add(block(items[index], '$path/$index', depth));
    return result;
  }

  List<InkdiveBlock> children(Object? value, String path, int depth) =>
      blocks(list(value, path), path, depth + 1);

  InkdiveBlock block(Object? value, String path, int depth) {
    String? type;
    Object? current;
    try {
      take(path);
      if (depth > maxDepth)
        return fallback(path, DecodeIssueCode.limitExceeded,
            'Block nesting exceeds maxDepth.');
      final item = map(value, path);
      type = string(item['type'], '$path/type');
      if (active.contains(value))
        throw _Invalid(path, 'The block tree contains a cycle.');
      current = value;
      active.add(current!);
      switch (type) {
        case 'heading':
          final level = integer(item['level'], '$path/level');
          if (level < 1 || level > 6)
            throw _Invalid('$path/level', 'Heading levels are 1 through 6.');
          return HeadingBlock(
              level: level, text: text(item['text'], '$path/text'), path: path);
        case 'paragraph':
          return ParagraphBlock(
              text: text(item['text'], '$path/text'), path: path);
        case 'list':
          final ordered = boolean(item['ordered'], '$path/ordered');
          final start = optional(item, 'start', path, integer);
          final items = list(item['items'], '$path/items');
          for (var i = 0; i < items.length; i++) {
            take('$path/items/$i');
            list(items[i], '$path/items/$i');
          }
          return ListBlock(
              ordered: ordered,
              start: start,
              items: [
                for (var i = 0; i < items.length && !exhausted; i++)
                  children(items[i], '$path/items/$i', depth)
              ],
              path: path);
        case 'checklist':
          final items = list(item['items'], '$path/items');
          final ready = <(bool, List<Object?>)>[];
          for (var i = 0; i < items.length; i++) {
            final at = '$path/items/$i';
            take(at);
            final entry = map(items[i], at);
            ready.add((
              boolean(entry['checked'], '$at/checked'),
              list(entry['blocks'], '$at/blocks')
            ));
          }
          return ChecklistBlock(items: [
            for (var i = 0; i < ready.length && !exhausted; i++)
              ChecklistItem(
                  checked: ready[i].$1,
                  blocks: children(ready[i].$2, '$path/items/$i/blocks', depth))
          ], path: path);
        case 'table':
          return table(item, path);
        case 'code':
          return CodeBlock(
              text: string(item['text'], '$path/text'),
              language: optional(item, 'language', path, string),
              path: path);
        case 'quote':
          return QuoteBlock(
              blocks: children(item['blocks'], '$path/blocks', depth),
              path: path);
        case 'divider':
          return DividerBlock(path: path);
        case 'image':
          return ImageBlock(
              src: string(item['src'], '$path/src', nonempty: true),
              alt: string(item['alt'], '$path/alt'),
              path: path);
        case 'diagram':
          return DiagramBlock(
              src: string(item['src'], '$path/src', nonempty: true),
              alt: optional(item, 'alt', path, string),
              path: path);
        case 'callout':
          final name = string(item['kind'], '$path/kind');
          final kind = switch (name) {
            'info' => CalloutKind.info,
            'warn' => CalloutKind.warn,
            'error' => CalloutKind.error,
            'success' => CalloutKind.success,
            _ => throw _Invalid('$path/kind', 'Unknown callout kind.')
          };
          final title = optional(item, 'title', path, string);
          return CalloutBlock(
              kind: kind,
              title: title,
              blocks: children(item['blocks'], '$path/blocks', depth),
              path: path);
        case 'cards':
          final items = list(item['cards'], '$path/cards');
          final ready = <(String, InkdiveLink?, List<Object?>)>[];
          for (var i = 0; i < items.length; i++) {
            final at = '$path/cards/$i';
            take(at);
            final card = map(items[i], at);
            ready.add((
              string(card['title'], '$at/title'),
              optional(card, 'link', at, link),
              list(card['blocks'], '$at/blocks')
            ));
          }
          return CardsBlock(cards: [
            for (var i = 0; i < ready.length && !exhausted; i++)
              InkdiveCard(
                  title: ready[i].$1,
                  link: ready[i].$2,
                  blocks: children(ready[i].$3, '$path/cards/$i/blocks', depth))
          ], path: path);
        case 'tabs':
          final items = list(item['tabs'], '$path/tabs');
          final ready = <(String, List<Object?>)>[];
          for (var i = 0; i < items.length; i++) {
            final at = '$path/tabs/$i';
            take(at);
            final tab = map(items[i], at);
            ready.add((
              string(tab['label'], '$at/label'),
              list(tab['blocks'], '$at/blocks')
            ));
          }
          return TabsBlock(tabs: [
            for (var i = 0; i < ready.length && !exhausted; i++)
              InkdiveTab(
                  label: ready[i].$1,
                  blocks: children(ready[i].$2, '$path/tabs/$i/blocks', depth))
          ], path: path);
        default:
          return fallback(
              path, DecodeIssueCode.unknownBlock, 'Unsupported block type.',
              wireType: type);
      }
    } on _Invalid catch (error) {
      return fallback(path, DecodeIssueCode.invalidBlock, error.message,
          wireType: type, location: error.path);
    } on _Budget catch (error) {
      return fallback(
          path, DecodeIssueCode.limitExceeded, 'Content exceeds maxNodes.',
          wireType: type, location: error.path);
    } finally {
      if (current != null) active.remove(current);
    }
  }

  TableBlock table(Map<Object?, Object?> item, String path) {
    final columns = list(item['align'], '$path/align');
    final header = list(item['header'], '$path/header');
    final rows = list(item['rows'], '$path/rows');
    if (header.isEmpty || columns.length != header.length)
      throw _Invalid(
          path, 'A table needs matching nonempty header and alignment arrays.');
    final align = <TableAlignment?>[];
    for (var i = 0; i < columns.length; i++) {
      take('$path/align/$i');
      align.add(switch (columns[i]) {
        null => null,
        'left' => TableAlignment.left,
        'center' => TableAlignment.center,
        'right' => TableAlignment.right,
        _ => throw _Invalid('$path/align/$i', 'Unknown table alignment.')
      });
    }
    for (var i = 0; i < rows.length; i++) {
      take('$path/rows/$i');
      if (list(rows[i], '$path/rows/$i').length != header.length)
        throw _Invalid(
            '$path/rows/$i', 'Every row must have the header width.');
    }
    return TableBlock(
        align: align,
        header: [
          for (var i = 0; i < header.length; i++)
            text(header[i], '$path/header/$i')
        ],
        rows: [
          for (var i = 0; i < rows.length; i++)
            [
              for (var j = 0; j < header.length; j++)
                text(list(rows[i], '$path/rows/$i')[j], '$path/rows/$i/$j')
            ]
        ],
        path: path);
  }
}

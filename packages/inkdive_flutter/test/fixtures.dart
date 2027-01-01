import 'dart:convert';
import 'dart:io';
import 'package:inkdive_flutter/blocks.dart';

final fixtureDirectory = Directory('../inkdive/contract/blocks/v1/fixtures');
Object? fixture(String name) =>
    jsonDecode(File('${fixtureDirectory.path}/$name').readAsStringSync());
final manifest = fixture('manifest.json')! as Map<String, Object?>;

Iterable<InkdiveBlock> walkBlocks(Iterable<InkdiveBlock> blocks) sync* {
  for (final block in blocks) {
    yield block;
    final children = switch (block) {
      ListBlock() => block.items.expand((item) => item),
      ChecklistBlock() => block.items.expand((item) => item.blocks),
      QuoteBlock() => block.blocks,
      CalloutBlock() => block.blocks,
      CardsBlock() => block.cards.expand((card) => card.blocks),
      TabsBlock() => block.tabs.expand((tab) => tab.blocks),
      _ => const <InkdiveBlock>[],
    };
    yield* walkBlocks(children);
  }
}

Iterable<String> readableText(Iterable<InkdiveBlock> blocks) sync* {
  for (final block in walkBlocks(blocks)) {
    switch (block) {
      case HeadingBlock():
        yield* block.text.map((run) => run.text);
      case ParagraphBlock():
        yield* block.text.map((run) => run.text);
      case CodeBlock():
        yield block.text;
      case CalloutBlock():
        if (block.title != null) yield block.title!;
      case CardsBlock():
        yield* block.cards.map((card) => card.title);
      case TabsBlock():
        yield* block.tabs.map((tab) => tab.label);
      default:
        break;
    }
  }
}

import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:inkdive_flutter/blocks.dart';
import 'fixtures.dart';

void main() {
  group('shared version 1 contract', () {
    final cases = manifest['producerCases']! as List<Object?>;
    for (final entry in cases) {
      final item = entry! as Map<String, Object?>;
      test('decodes and round trips ${item['name']} exactly', () {
        final value = fixture(item['blocks']! as String);
        final document = decodeBlocks(value);
        expect(document.issues, isEmpty);
        expect(document.toJson(), value);
      });
    }

    test('covers all native content kinds', () {
      final kinds = <String>{};
      for (final entry in cases) {
        final item = entry! as Map<String, Object?>;
        kinds.addAll(
            walkBlocks(decodeBlocks(fixture(item['blocks']! as String)).blocks)
                .map((block) => block.type));
      }
      expect(kinds, inkdiveBlockTypes);
      expect(inkdiveBlockFormatVersion, manifest['formatVersion']);
    });

    for (final entry
        in fixture(manifest['invalidBlocks']! as String)! as List<Object?>) {
      final item = entry! as Map<String, Object?>;
      test('falls back for ${item['name']}', () {
        final document = decodeBlocks(item['blocks']);
        expect(document.blocks.single, isA<UnsupportedBlock>());
        expect(document.issues.single.code, DecodeIssueCode.invalidBlock);
        expect(document.blocks.single.path, '/0');
        expect(document.toJson, throwsUnsupportedError);
      });
    }

    for (final entry
        in fixture(manifest['readerCases']! as String)! as List<Object?>) {
      final item = entry! as Map<String, Object?>;
      test('handles compatible input: ${item['name']}', () {
        final document = decodeBlocks(item['blocks']);
        final fallbacks = walkBlocks(document.blocks)
            .whereType<UnsupportedBlock>()
            .map((block) => block.path);
        expect(fallbacks.toList(), item['fallbacks']);
        for (final expected in item['readableText']! as List<Object?>)
          expect(readableText(document.blocks), contains(expected));
        if (item['fallbacks'] is List<Object?> &&
            (item['fallbacks']! as List<Object?>).isEmpty)
          expect(document.issues, isEmpty);
      });
    }
  });

  test('freezes models and does not retain mutable input references', () {
    final raw = jsonDecode(
            '[{"type":"quote","blocks":[{"type":"paragraph","text":[{"text":"Original"}]}]}]')
        as List<Object?>;
    final document = decodeBlocks(raw);
    raw.clear();
    expect(readableText(document.blocks), contains('Original'));
    expect(document.blocks.clear, throwsUnsupportedError);
    expect(() => (document.blocks.single as QuoteBlock).blocks.clear(),
        throwsUnsupportedError);
    expect(
        () => ((document.blocks.single as QuoteBlock).blocks.single
                as ParagraphBlock)
            .text
            .clear(),
        throwsUnsupportedError);
    expect(document.issues.clear, throwsUnsupportedError);
  });

  test('keeps literal text, empty descriptions, and host link targets', () {
    final document = decodeBlocks([
      {'type': 'image', 'src': 'asset:decoration', 'alt': ''},
      {
        'type': 'paragraph',
        'text': [
          {
            'text': '<safe> 日本語 🙂',
            'link': {'url': 'app:guide/intro'}
          }
        ]
      },
    ]);
    expect(document.issues, isEmpty);
    expect((document.blocks.first as ImageBlock).alt, '');
    final run = (document.blocks.last as ParagraphBlock).text.single;
    expect(run.text, '<safe> 日本語 🙂');
    expect(run.link!.url, 'app:guide/intro');
  });

  test('invalid root and field locations are controlled diagnostics', () {
    for (final value in [null, 1, 'source', <String, Object?>{}]) {
      final document = decodeBlocks(value);
      expect(document.blocks.single, isA<UnsupportedBlock>());
      expect(document.issues.single.code, DecodeIssueCode.invalidBody);
    }
    final document = decodeBlocks([
      {'type': 'heading', 'level': 7, 'text': <Object?>[]}
    ]);
    expect(document.blocks.single.path, '/0');
    expect(document.issues.single.path, '/0/level');
  });

  test('limits wide and deep documents without losing earlier siblings', () {
    final text = {
      'type': 'paragraph',
      'text': [
        {'text': 'Visible'}
      ]
    };
    final document = decodeBlocks([text, text, text], maxNodes: 3);
    expect(document.blocks.first, isA<ParagraphBlock>());
    expect(document.blocks.last, isA<UnsupportedBlock>());
    expect(document.issues.single.code, DecodeIssueCode.limitExceeded);
    Object? nested = text;
    for (var depth = 0; depth < 1000; depth++)
      nested = {
        'type': 'quote',
        'blocks': [nested]
      };
    final deep = decodeBlocks([nested]);
    expect(
        walkBlocks(deep.blocks).whereType<UnsupportedBlock>().single.issue.code,
        DecodeIssueCode.limitExceeded);
    expect(() => decodeBlocks([], maxDepth: 0), throwsRangeError);
    expect(() => decodeBlocks([], maxDepth: 257), throwsRangeError);
    expect(() => decodeBlocks([], maxNodes: 0), throwsRangeError);
  });

  test('rejects cycles and accepts shared values in different positions', () {
    final cycle = <String, Object?>{'type': 'quote'};
    cycle['blocks'] = [cycle];
    final document = decodeBlocks([cycle]);
    expect(document.blocks.single, isA<QuoteBlock>());
    expect(
        walkBlocks(document.blocks)
            .whereType<UnsupportedBlock>()
            .single
            .issue
            .code,
        DecodeIssueCode.invalidBlock);
    final shared = {'type': 'divider'};
    expect(decodeBlocks([shared, shared]).issues, isEmpty);
  });
}

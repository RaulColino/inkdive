import 'dart:io';

/// Run from packages/inkdive_flutter to refresh the standalone example asset.
void main() {
  final source =
      File('../inkdive/contract/blocks/v1/fixtures/all-blocks.blocks.json');
  final target = File('example/assets/document.json');
  target.parent.createSync(recursive: true);
  source.copySync(target.path);
}

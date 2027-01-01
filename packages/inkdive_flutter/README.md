# inkdive_flutter

A typed decoder and native Flutter reader for [Inkdive's portable block
format](../inkdive/contract/blocks/v1/README.md). It displays published content
with Flutter widgets. No WebView, MDX execution, backend, or application data
model is required.

This is the first development version. It requires Flutter 3.40 or later and
is tested with Flutter 3.50.4. The package uses Flutter's core widgets; your
app can use Material, Cupertino, or its own design system.

## Install from this repository

```yaml
dependencies:
  inkdive_flutter:
    git:
      url: https://github.com/RaulColino/inkdive.git
      path: packages/inkdive_flutter
      ref: <commit-containing-the-package>
```

The package has not been published to pub.dev. Pin an actual commit after
the package has been pushed, or use a local `path` dependency while developing.

## Decode and display

```dart
import 'package:inkdive_flutter/inkdive_flutter.dart';

final document = decodeBlocks(response['blocks']);

InkdiveReader(
  document: document,
  onLink: (target) => openInYourApp(target),
  imageBuilder: (context, image) => YourImageWidget(
    source: image.src,
  ),
)
```

Put the reader in your app's scroll view. It inherits `DefaultTextStyle`,
`Directionality`, and text scaling from `MediaQuery`. It does not create its
own page, scroll the whole document, launch links, or fetch images. Tables
and code have their own horizontal scrolling when needed.

The 13 block kinds cover headings, paragraphs, lists, checklists, tables,
code, quotations, dividers, images, diagrams, callouts, cards, and tabs.
Checklists display read-only state. Tabs start with their first panel; a new
document resets their selection. Card titles and inline links use the host's
navigation callback and support keyboard activation.

## Images and diagrams

`imageBuilder` receives an `InkdiveImageRequest` with the unchanged `src`,
description `alt`, and `diagram` flag. Supply a visual image widget; the
reader supplies its description to accessibility and puts diagram previews
on white. Empty image descriptions remain decorative. A diagram without a
description uses `labels.diagram` as its accessible fallback.

Your builder controls asset lookup, network policy, authentication, caching,
supported image formats, and load errors. Without a builder the reader shows
an image placeholder. There is no implicit network request, media registry,
route format, or upload service. A link ending in `.pdf` stays an ordinary
link and goes to `onLink` unchanged.

## Unknown and malformed content

`decodeBlocks` accepts the already-decoded JSON array. It validates known
fields and ignores extra fields. A new block type or malformed known block
becomes an `UnsupportedBlock` at that block's position. Known siblings and
well-formed containers remain readable, including nested cards and tabs.

`document.issues` contains diagnostic codes, messages, and JSON Pointer
locations. Diagnostics are for the host; the reader displays a short message
instead of raw JSON or technical paths. Customize that message or the widget:

```dart
InkdiveReader(
  document: document,
  labels: const InkdiveLabels(
    unsupportedContent: 'Contenido no disponible',
    imageUnavailable: 'Imagen no disponible',
    diagram: 'Diagrama',
  ),
  unsupportedBuilder: (context, block) => YourFallback(),
)
```

An invalid root value produces one fallback. Invalid options throw
`RangeError`. `maxDepth` defaults to 64 and can be 1 through 256; it counts
nested blocks, with top-level blocks at zero. `maxNodes` defaults to 10,000
and counts blocks, text arrays and runs, links, container entries, and table
structure. Once that budget is exhausted the decoder emits a fallback and
stops, retaining earlier safe content. Cycles are rejected. Set input byte
limits before JSON decoding and image limits in your image builder.

Models and their lists are immutable. Known content has `toJson()` for
round trips. A document containing a fallback cannot be serialized as a
complete published body: `toJson()` throws `UnsupportedError`. Keep the
original wire JSON when caching newer content that this reader cannot show.

## Styling and selection

```dart
InkdiveReader(
  document: document,
  style: InkdiveStyle(
    textStyle: yourBodyStyle,
    codeStyle: yourCodeStyle,
    linkColor: yourLinkColor,
    blockSpacing: 20,
  ),
)
```

Headings, descriptions, check states, links, and selected tabs have native
semantics. The host can wrap the reader in its preferred selection UI.
Inline links are focusable widgets inside rich text; selection across those
widget boundaries follows the host's Flutter selection behavior.

## Standalone example

The example supplies local drawings and records tapped link targets on the
page. It includes light/dark themes, 100%/200% text, and a newer-content
fallback demonstration. No application server or consumer project is needed.

```sh
cd packages/inkdive_flutter/example
flutter pub get
flutter run -d chrome
flutter build web --release --no-web-resources-cdn
```

The example uses Flutter 3.50 or later and enables web support in its own
`pubspec.yaml`; it does not change the global Flutter setting. It includes a
web scaffold. Mobile or desktop host apps can use the same package with their
own platform scaffolding.

The example asset is copied from the canonical shared fixture so its built
bundle stands alone. To refresh it, run `dart run tool/update_example.dart`
from `packages/inkdive_flutter`. A test checks that it stays in sync.

## Development

From `packages/inkdive_flutter`:

```sh
flutter pub get
flutter analyze
flutter test
dart format --output=none --set-exit-if-changed lib test tool example/lib
```

Tests load the original [shared corpus](../inkdive/contract/blocks/v1/fixtures/manifest.json)
directly. They cover exact known-content round trips, malformed input, nested
fallbacks, immutable data, budgets, cycles, pointer and keyboard actions,
semantics, narrow layouts at 200% text, and the standalone example. They are
not a full screen-reader or platform audit.

The Dart-only model and decoder entry is `package:inkdive_flutter/blocks.dart`;
it imports no Flutter UI. The widget entry is
`package:inkdive_flutter/inkdive_flutter.dart`.

## License

[MIT](LICENSE).

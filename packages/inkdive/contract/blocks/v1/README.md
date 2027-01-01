# Inkdive blocks, version 1

This contract defines portable published content for Inkdive's converter and
native readers. It belongs to Inkdive and describes the editor's supported
content, independently of any application's backend, data model, or release.
The TypeScript converter and Flutter reader will share the fixtures here.

Status: the TypeScript converter and [Flutter reader](../../../../inkdive_flutter/README.md)
implement this draft baseline and are checked against the shared corpus.
The first block-format release has not been published.

## The value on the wire

A body is a JSON **array of blocks**, in reading order. An application embeds
that array in its own API response or local file. The contract does not define
an API envelope, authentication, synchronization, storage, or a content registry.

```json
[
  { "type": "heading", "level": 2, "text": [{ "text": "First steps" }] },
  { "type": "paragraph", "text": [{ "text": "Read " }, { "text": "carefully", "bold": true }] },
  { "type": "image", "src": "./images/overview.webp", "alt": "The main steps" }
]
```

Producer types and conversion are available from the DOM-free `inkdive/blocks` entry:

```ts
import type { Block } from 'inkdive/blocks';

const blocks: Block[] = [
  { type: 'paragraph', text: [{ text: 'Start here.', link: { url: './start.mdx' } }] },
];
```

`BLOCK_FORMAT_VERSION` is `1`, independently of the npm and Dart package
versions. An application negotiates incompatible formats through its own
transport or storage namespace; arrays do not gain a version field. After
the first version 1 release, breaking changes require a separate contract
version. No application's pilot or schema defines Inkdive's compatibility.

## Text and links

`Text` is an ordered array of runs. A run has required `text: string` and
optional `bold`, `italic`, `strike`, `code`, and `link`. Formatting flags have
the value `true`; omit a flag instead of sending `false` or `null`. Several
flags can apply to one run. A reader preserves the literal text even when it
cannot draw one of its styles. Code is literal text, never HTML.

Strings are Unicode, with no HTML entity decoding or HTML interpretation.
Whitespace in runs matters. A hard line break is `\n` in a run; an ordinary
wrapped source line becomes a space when MDX is parsed. Readers must not join
runs with extra spaces, trim each run, or treat angle brackets as markup.
Run boundaries are not semantic: producers may merge adjacent equal styles.

A link is `{ "url": "./guide.mdx#setup" }`. The target is retained as written
in the parsed document. Absolute addresses, relative paths, fragments, email
links, and host-defined schemes all use the same shape. There are no content
ids, content kinds, or assumptions about a route such as `content/<id>`.

The host resolves targets and supplies navigation. A reader passes the target
unchanged to that handler; it does not fetch, launch, or execute it itself.
An application may restrict schemes or check that destinations exist before
publication. Those policies do not change the portable representation.

A standalone link to a file remains a paragraph containing a link, including
when its target ends in `.pdf`. A host can provide a download action or richer
presentation. The core does not infer a domain-specific block from the target.

## Block shapes

All fields below are required unless marked optional. `Block[]` means the same
recursive array defined here. `Text` means formatted runs, not a string.
Unknown JSON fields are ignored by readers. `null` is not a substitute for an
omitted optional field; the only explicit null in these shapes is alignment.

| `type` | Fields | Meaning |
| --- | --- | --- |
| `heading` | `level: 1..6`, `text: Text` | A heading with its semantic level |
| `paragraph` | `text: Text` | A paragraph |
| `list` | `ordered: boolean`, optional integer `start`, `items: Block[][]` | Each item holds blocks; ordered lists start at `start`, or 1 when absent |
| `checklist` | `items: { checked: boolean, blocks: Block[] }[]` | Read-only check states |
| `table` | `align: Alignment[]`, `header: Text[]`, `rows: Text[][]` | One header row and zero or more body rows; cells contain text, never blocks |
| `code` | `text: string`, optional `language: string` | Literal code; highlighting is optional |
| `quote` | `blocks: Block[]` | A quotation containing blocks |
| `divider` | none | A thematic break |
| `image` | `src: string`, `alt: string` | The source and description of an image |
| `diagram` | `src: string`, optional `alt: string` | The source of a pre-rendered PNG, shown on white in either theme |
| `callout` | `kind: info/warn/error/success`, optional `title: string`, `blocks: Block[]` | An advisory panel |
| `cards` | `cards: { title: string, optional link: Link, blocks: Block[] }[]` | Cards in source order; the host handles each link |
| `tabs` | `tabs: { label: string, blocks: Block[] }[]` | Tab panels in source order; the first is initially selected |

`Alignment` is `"left"`, `"center"`, `"right"`, or `null`. A table has at least
one column; its `align`, `header`, and each body row have the same length.
An empty cell is `[]`. Null alignment uses the reader's normal text alignment.

List numbers are JSON integers. `start` only has meaning for an ordered list;
an unordered reader ignores it. Empty block arrays and empty containers are
representable. Whether a published document may be empty is host policy.

Image and diagram sources are nonempty strings retained from the document:
an image's source or a diagram fence's `png` setting. They can be relative
paths, absolute addresses, or host-defined locators such as `asset:overview`.
There is no required upload route, id syntax, media database, or MIME registry.
The host resolves them and controls network access, authentication, caching,
supported image formats, and missing-image presentation. Readers must not
assume that every source is directly fetchable.

An image's `alt` is a string, including the empty string. Preserve it without
inventing a description. A host may require a nonempty description before
publication. A diagram may omit its description; the host supplies an
accessible fallback. File names and draw.io XML are not substitute descriptions.

Titles and labels are plain strings. Renderers keep their text literal and
expose headings, image descriptions, check states, and selected tabs through
native accessibility semantics. Layout, fonts, colors, localization, and the
wording of fallback notices belong to the host and reader implementation.

Applications may adapt these blocks to their own domain model or support
additional, namespaced block kinds in their integration. Those additions are
outside this core contract. A general Inkdive reader treats them as unknown
blocks. Version 1 has no arbitrary component execution or plugin protocol.

## From MDX to published blocks

The converter consumes the engine's parsed document, not evaluated MDX:

```ts
import { parse } from 'inkdive/engine';
import { toBlocks } from 'inkdive/blocks';

const result = toBlocks(parse(source).doc);
if (result.ok) {
  await publish(result.blocks);
} else {
  showProblems(result.problems);
}
```

`toBlocks(document, options?)` does not mutate its input. It returns either
`{ ok: true, blocks }` or `{ ok: false, problems }`. A failed result has no
`blocks` field, so unsupported content cannot accidentally become a partial
published body. `parse` reports MDX syntax errors before conversion starts;
callers handle those parser errors separately.

Each problem has a stable `code`, a JSON Pointer `path` into the input engine
document, a default English `message`, and an optional `nodeType`. The root
pointer is the empty string. For example,
`/content/1/content/0/content/2` locates an inline node inside a quotation.
Paths identify parsed nodes or fields, not source byte offsets. A host can
use them to focus the editor and translate the diagnostic.

| Code | Meaning |
| --- | --- |
| `invalid-document` | The input is not a document with type `doc` |
| `invalid-node` | A required shape, value, region, or table structure is invalid |
| `unsupported-node` | Source, a custom component, or another node has no portable form |
| `unsupported-mark` | Formatting cannot be retained in the portable output |
| `unsupported-attribute` | A component property is unknown, computed, spread, or repeated |
| `inline-image` | An image appears among paragraph text |
| `missing-diagram-picture` | A drawing has no `png` source yet |
| `limit-exceeded` | The configured depth or size budget was exceeded |

Supported visual nodes map to the shapes above. The converter never compiles
or runs imports, expressions, HTML, or project component code. It reads static
literal attributes using the engine's existing literal parser. For example,
`href={'./guide.mdx'}` works, while `href={getTarget()}` is rejected. There are
no React, editor-instance, browser, network, or application-service requirements.

Portable component properties are Callout's `type` and `title`, Card's `title`,
`href`, and `description`, Tabs' `items`, and Tab's `value`. Cards has no
properties. Unknown or repeated properties and spread attributes are refused.
Component titles, tab labels, and bodies come from the engine's normalized
regions. Source-layout and presentation details such as list spacing, image
tooltip titles, and code-fence metadata are not portable body fields.

Options are `maxDepth` (default 64, integer 1 through 256) and `maxNodes`
(default 10,000, a positive safe integer). Depth counts input nodes along
`content`, with the root at depth zero; component and inline wrappers count.
Size counts node, mark, and component-attribute occurrences, including the
document. These budgets are checked before recursive conversion. Cycles are
refused; shared nodes in different positions are allowed and count each time.
Invalid option values throw `RangeError`. Exceeding a valid budget returns a
conversion problem. Hosts still impose byte and image-size limits at input
and asset boundaries.

Paragraphs, headings, lists, checklists, tables, code, quotes, dividers,
images, draw.io diagrams, Callout, Cards/Card, and Tabs/Tab have a block form.
An image must occupy its own paragraph because version 1 text runs have no
inline-image shape. draw.io XML stays in authoring source; its `png` setting
becomes the diagram's `src`, and its `alt` setting becomes its description.
A diagram without a picture cannot become a diagram block yet.

Front matter is metadata and does not produce a body block. A host can process
it separately or reject it as an application policy. The portable body does
not acquire page ids, titles from a database, or other application fields.

A publisher rejects unsupported source rather than silently dropping it.
Syntax errors, imports, expressions, unrecognized components, footnotes, and
raw HTML must not leak into published content as source text. All detected
problems should be returned together with their source locations. Error APIs,
translated messages, and application validation are separate from this format.

The portable conversion retains image sources and link targets. Resolving
assets, requiring uploads, enforcing descriptions, checking destinations,
creating download components, and mapping routes to application ids happen
in the application's integration. None is required to use Inkdive's format.

## Compatibility and failure behavior

Readers begin with unknown JSON. TypeScript types do not validate network
input. A runtime reader must validate required fields and the relational
rules above before rendering each known block.

- A new field may be added without changing the format version. Old readers
  ignore it, including extra fields on text runs and nested objects.
- A new block type may be added. An old reader shows the host's localized
  unsupported notice at that block's position and continues with siblings.
  This applies inside lists, quotes, callouts, cards, and tabs too.
- A malformed known block also gets a fallback at its position. A well-formed
  container stays visible when one child block is unknown or malformed.
  If the container's own required shape is malformed, the container gets one
  fallback. Readers do not guess at missing fields or show raw JSON.
- Unknown formatting fields leave the text readable. A new value of a closed
  enum, such as a callout kind, is unsupported for an old reader and uses its
  fallback. Link targets always remain strings for the host to handle.
- Renaming a field, removing a required field, changing a field's type or
  meaning, or requiring a previously optional field needs a new incompatible
  format version and an explicit application migration.

Readers and publishers need documented, configurable resource limits for
input bytes, nesting, node count, and image size. Those budgets belong to
their implementations, not to this baseline's field shapes. Exceeding a
budget must produce a controlled rejection or fallback, never an unbounded
recursive render. Fetching images and following links remain host operations.

Both implementations must pass this corpus before the first block-format
release. Later compatible additions retain the existing fixtures. Breaking
changes get a separate contract directory and an explicit format version.

## Shared fixtures and checks

`fixtures/manifest.json` lists the files without relying on a language's test
discovery. Sources are UTF-8 MDX. Expected block files are plain JSON arrays
and can be loaded unchanged by TypeScript or Dart tests. All examples are
authored in Inkdive and need no consumer repository, backend, or registry.

| Corpus | Purpose |
| --- | --- |
| Producer cases | MDX paired with exact expected blocks, covering all 13 kinds, nested containers, metadata, Unicode, formatting, hard breaks, source preservation, and empty input |
| `invalid-blocks.json` | Malformed known shapes that readers must replace with a fallback |
| `reader-cases.json` | Forward-compatible inputs, JSON Pointer fallback positions, and text or link targets that must survive |
| `unsupported-source.json` | MDX that a publisher must reject, and the preserved engine nodes that explain why |
| `provenance.json` | Inkdive's authority for these independently authored examples and the parser used to check their sources |

The fixture sources use illustrative relative paths and host-defined locators.
Tests do not fetch them. Reader widget tests should supply a local image stub
and navigation handler, without assuming any production service.

Run `npm test -- packages/inkdive/src/blocks/contract.test.ts`. These checks
compile valid and invalid shapes against the public producer types, verify
fixture structure and semantics, parse the authoring sources with the real
engine, and check that image sources and link targets survive unchanged.
`convert.test.ts` compares the actual converter with every independent golden
array and covers diagnostics, static attributes, malformed input, immutability,
and resource limits. Flutter tests load the same files for exact model round
trips, local fallbacks, host-controlled targets, keyboard actions, native
semantics, and narrow layouts at 200% text. See the Flutter package for the
standalone example and its platform verification limits.

Both implementations use these files directly. The converter compares the
complete output array for every producer case. The Flutter reader verifies
fallback positions, surviving text, and exact targets
passed to the host; widget layout and native accessibility get separate tests.
Do not regenerate expected blocks from the implementation under test just
to make a failing test pass. Consumer-specific adapters and their tests live
with the consuming application.

# StatLens project format

A project contains one immutable source, import settings, an active analysis recipe, named lenses and an ordered report definition. Portable files include the original unmodified source bytes, even cells excluded by a filter. Share these files only with someone allowed to read the full dataset. The format uses no encryption. SHA-256 checksums detect accidental edits and corruption. They do not authenticate the author.

## Portable files

The extension is `.statlens`. Version 1 is a binary container with a fixed 81-byte header followed by exactly two payloads. All multi-byte integers are unsigned and little-endian.

| Offset | Bytes | Meaning |
| --- | ---: | --- |
| 0 | 8 | ASCII `STATLENS` |
| 8 | 1 | Container version, currently 1 |
| 9 | 4 | Manifest length M in bytes, 1 through 8 MiB |
| 13 | 4 | Source length S in bytes, 1 through 48 MiB |
| 17 | 64 | SHA-256 of the exact manifest bytes as lowercase hexadecimal ASCII |
| 81 | M | UTF-8 JSON manifest |
| 81 + M | S | Original source file or encoded paste |

Total length must equal 81 + M + S bytes. Additional bytes and truncation fail validation. There are no archive entries, paths to follow, URLs to fetch, or external resources to resolve. Source labels must be plain names without path separators. The importer also enforces 500,000 rows, 1,000 columns and 4 million cells.

The authoritative manifest schema is `projectSchema` in `src/model.ts`. Its `format` is 1. The manifest contains these fields.

| Field | Meaning |
| --- | --- |
| `id`, `name` | Project identity and display name |
| `source`, `hash`, `sample` | Source label, lowercase SHA-256 of the raw bytes and synthetic sample index (−1 for user data) |
| `settings` | Delimiter, encoding, header, decimal and grouping conventions, date format, trimming, missing tokens and row-padding decision |
| `recipe` | Selected view, columns, transformations, row exclusions, filters, estimator and chart preferences |
| `lenses` | Named recipe copies with stable IDs |
| `report` | Title, author, organization, paper size and ordered blocks, including the recipe for each analysis block |

Project, lens and block IDs are distinct 32-digit lowercase hexadecimal strings. Column `c1` has index 0. A variable index of −1 means unselected. Explicit exclusions use zero-based logical record indices after the optional header. Embedded newlines remain inside their record. The original column names and IDs must match the source after parsing, even if display names change. All recipes are checked against the same source, including disabled report blocks. The project stores analysis inputs. On reopen the engine rebuilds result snapshots. Project files contain no executable analysis scripts.

For histogram recipes, the optional `binEdges` array holds up to 101 unrounded boundaries. Analysis checks the stored edges against the eligible data, estimator and requested count. The engine issues a warning and regenerates mismatched edges. Derived edges do not change the reproducibility identity.

Unpacking validates the header, both checksums, manifest schema, source parse and references before returning a fresh project ID and local revision 0. The imported copy cannot overwrite its predecessor by ID. The caller decides when to save it in the library.

## Local transactions and recovery

IndexedDB database `statlens`, version 1, has four object stores keyed by project ID.

- `catalog` records display details, revision, update time, source identity and the input shape used for reference checks.
- `source` stores a single immutable byte array per project.
- `current` stores the manifest bytes and their checksum.
- `previous` retains the preceding valid manifest, if there is one.

A new save expects revision 0 and commits revision 1. Each update checks its expected revision again inside a single read/write transaction, then advances by one. An aborted write rolls back every store. If another tab has saved or deleted the project, the stale writer receives a conflict and can reopen or save a separate copy. Deletes check the revision in the same transaction as removal of all four records.

The storage API returns the previous settings with the latest revision number so a subsequent save still checks for conflicts. The project library opens recovery as a new project with a fresh ID and a “(recovered)” suffix, preserving the original entry. A damaged current manifest is never promoted to the backup. Both manifests share the immutable source. If browser storage is cleared, evicted, or the source itself is damaged, recovery requires a separate exported project file. IndexedDB is scoped to the browser profile and site origin.

## Version changes

Version 1 is the initial release. There is no legacy schema to migrate. Unsupported container or manifest versions fail before any library write. The reader leaves the input file untouched. A future migration should retain the original byte stream, transform a copy, validate it against the target schema and source, then commit in one transaction. Add a fixture for each supported transition and exercise rollback before enabling it.

Run `npm test -- src/storage.test.ts` for round trips, concurrent writes, injected save failure, checksum errors, unsupported versions, recovery, reference validation and agreement with CSV analysis output.

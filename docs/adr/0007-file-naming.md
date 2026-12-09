# 0007 — File naming

## Context

The name is inferred from the link, with an optional override. Two needs shape the format:

- tracing a file back to its source video (e.g. to re-fetch metadata);
- grouping and filtering the library by uploader, inferred from the file name.

yt-dlp does not sanitise literal `-o` text (path traversal is possible) and expands `%` sequences in it. The share is SMB (case-insensitive, Windows-reserved characters), and other clients read it. Uploader names and titles are free text and can contain " - " (space, hyphen, space).

## Decision

**Format:**

```
<uploader> - <title> [<id>].<ext>          inferred
<custom> [<id>].<ext>                      custom name
<base> (<n>) [<id>].<ext>                  collision, n ≥ 2
```

- **uploader:** the probe's `uploader`, else `channel`, else `Unknown`. That way the inferred form always has the separator. Every space-hyphen-space inside the uploader is rewritten to space-en-dash-space (`Foo - Bar` becomes `Foo – Bar`), so **the first space-hyphen-space in a name always ends the uploader**. Other hyphens (`Jay-Z`) are kept, and the title keeps all of its dashes.
- **title:** the probe's `title`, else the id.
- **id:** the probe's `id` (yt-dlp's id for the site). YouTube ids are always 11 characters from `[A-Za-z0-9_-]`, and other sites vary. It goes through the sanitiser, and `[`/`]` become `［`/`］`.
- **custom:** the form prefills the name field with the inferred base name from the preview (ADR 0008), so small edits don't mean retyping. The client sends `customName` **only if the field differs from that suggestion**; an untouched or empty field means "infer", and the job's own probe builds the name. A sent custom name replaces `<uploader> - <title>` only. ` [<id>]` is always appended, and a trailing known media extension is stripped. No dash rewriting is done, so parsing a custom name is best effort.
- **ext:** comes from the actual downloaded file (`FINAL`, ADR 0001). For YouTube that is `.mp4` (ADR 0006); other sites may produce other extensions.

**Parse rule** (for grouping the library by uploader): strip the extension, then match `^(?<base>.*?)(?: \((?<n>\d+)\))? \[(?<id>[^\[\]]+)\]$`. The uploader is `base` up to the first space-hyphen-space, if there is one.

**Sanitiser** (shared by downloads and library rename), applied in this order:

1. Replace `/ \ : * ? " < > |` with full-width look-alikes (`⧸ ⧹ ： ＊ ？ ＂ ＜ ＞ ｜`), the same characters yt-dlp uses.
2. Turn each run of whitespace (tabs and newlines included) into one space, then strip the remaining control characters.
3. Truncate to the byte budget on a code-point boundary.
4. Trim leading and trailing dots and spaces (no hidden files, no `.`/`..`).
5. Prefix Windows reserved device names (`CON`, `NUL`, …) with `_`.
6. Reject an empty result.

**Length:** at most 200 UTF-8 bytes for the base (`<uploader> - <title>` or `<custom>`). The title is truncated first. The uploader is only shortened (to 100 bytes) when it alone takes more than half the budget and the whole doesn't fit, so some title always remains. The ` (n)`, ` [<id>]` and `.<ext>` parts are never truncated. The id itself is capped at 64 bytes.

**yt-dlp never sees the name:** it writes a fixed `media.<ext>` in the job dir and the finalise move applies the name (ADR 0001), so `%` and `$` in names need no escaping.

**Collisions (downloads):** decided at finalise time (ADR 0001). If the full name exists (**case-insensitive** comparison), insert ` (2)`, ` (3)`, … before ` [<id>]`, keeping the id last. With ids in names, this mostly happens when the same video is downloaded twice.

**Collisions (library rename):** rejected with an error (ADR 0010).

## Consequences

- Every downloaded file traces back to its source via the id, even without the index or embedded tags.
- Uploader grouping from file names is reliable for inferred names. It is best effort for custom names and for files added outside the app.
- One sanitiser and one name builder/parser, both unit-tested heavily. Together with ADR 0011 they are the defence against path tricks.

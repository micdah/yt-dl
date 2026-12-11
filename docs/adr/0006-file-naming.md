# 0006 — File naming

## Context

A file's name is inferred from the link, with an optional override. Two needs shape the format:

- tracing a file back to its source video, without the index or embedded tags;
- grouping the library by uploader, read from the file name.

yt-dlp does not sanitise literal output-template text (path traversal is possible) and expands `%` sequences in it. The share is SMB (case-insensitive, Windows-reserved characters), and other clients read it. Uploader names and titles are free text and can contain " - " (space, hyphen, space).

## Decision

**Format:**

```
<uploader> - <title> [<id>].<ext>          inferred
<custom> [<id>].<ext>                      custom name
<base> (<n>) [<id>].<ext>                  collision, n ≥ 2
```

- **The video id always ends the name**, in brackets, before the extension. It is yt-dlp's id for the site. Every name, custom or not, keeps it, so every file traces back to its source and the library can tell which video a file holds.
- **The first " - " always ends the uploader.** The inferred name always has an uploader (a placeholder when the site gives none), and any " - " inside the uploader is rewritten to an en dash. Other hyphens, and every dash in the title, are kept.
- **A custom name** replaces only `<uploader> - <title>`. A trailing media extension in it is dropped, and it isn't dash-rewritten, so reading an uploader from it is best effort.
- **The extension** comes from the finished file (ADR 0001).

**One sanitiser** builds every file and folder name, for downloads and for library operations alike. Its rules:

- characters Windows or SMB reserve become the full-width look-alikes yt-dlp itself uses;
- whitespace collapses to single spaces, and control characters go;
- no leading or trailing dots or spaces, so no hidden files and no `.` or `..`;
- Windows reserved device names are escaped;
- names are bounded in UTF-8 bytes, so they fit the share. The title gives way before the uploader, and the collision, id and extension parts are never cut;
- a name that ends up empty is rejected.

**yt-dlp never sees a name.** It writes a fixed name in the job directory and finalise applies the real one (ADR 0001), so names need no template escaping.

**Collisions:** names are compared case-insensitively, as on the share. A download whose name is taken in its folder gets the ` (n)` suffix before the id, decided at finalise (ADR 0001). A library rename or move to a taken name is rejected (ADR 0009).

## Consequences

- Every downloaded file traces back to its source via the id, even without the index or embedded tags.
- The id in the name is what the library's one-copy-per-video rule reads (ADR 0009), so it covers renamed files and files added outside the app.
- Uploader grouping from file names is reliable for inferred names, and best effort for custom names and files added outside the app.
- One sanitiser and one name builder and parser, both unit-tested heavily. Together with ADR 0010 they are the defence against path tricks.

# 0015 — Library folders

## Context

A flat download directory gets hard to browse once it holds many files. People want to sort media into folders, for example one per uploader or one per topic, and other clients of the share (Plex, SMB) see the same folders. Deep trees would complicate every path check, the UI and the one-copy-per-video rule (ADR 0007), while one level covers how media is usually grouped.

## Decision

**Layout**

- A file is either directly in `/downloads` (the root, shown as "No folder") or directly in a folder there. There is exactly one level.
- A folder is a visible (no leading `.`), non-symlink directory directly in `/downloads`. Folders made outside the app count like any other.
- Anything deeper than one level is ignored: it is not listed and not acted on by itself. It moves with its folder on a rename, and it keeps the folder from being deleted.
- File naming is the same in a folder as in the root (ADR 0007), including the uploader in inferred names, so a file stays self-describing when it is moved.
- A file is identified by its folder (null for the root) and its name. File routes name the folder in a `?folder=` query parameter rather than as a path segment, because a reverse proxy that strips a path prefix (ADR 0004) may decode an encoded `/`.

**Folder names**

- Folder names go through the ADR 0007 sanitiser with a budget of 100 UTF-8 bytes, without the dash rewriting used for uploaders in file names. A playlist link's ` [<id>]` is kept whole (ADR 0016).
- A name ending in a playlist link is shown by its label alone (ADR 0016). Everything below that names a folder in the UI shows its label.
- Folder names are unique case-insensitively, as on the share. Creating or saving into a name that matches an existing folder by case only uses the existing folder's spelling. The file, the index row and the job all use that on-disk spelling, so a rescan matches them. A case-sensitive volume can hold folders that differ only by case (made outside the app); then an exact spelling wins, otherwise the first by name.
- A file or other non-folder entry holding the name blocks it: creating or moving into it is a conflict, and a download into it fails.
- Folders are sorted by name wherever they are listed: case-insensitively, with numbers compared by value, the same collation the file sort uses (ADR 0010).

**Downloads**

- A single video goes into the uploader's folder by default: the probe's `uploader`, else `channel`, sanitised as above. With neither, it goes to the root. A playlist's default is in ADR 0016.
- **Single video:** the form's Folder field shows the preview's `suggestedFolder`.
  - It resets on every URL change.
  - An edit made before the preview arrives is kept when the preview arrives.
  - An empty field means the root.
  - The client sends `folder` only when the user edited the field: to a value other than the suggestion, or at all while no suggestion has arrived. Otherwise the job's own probe picks the uploader's folder, which also covers pressing Download before the preview arrives.
  - A name that is only dots is flagged on the field and blocks the download, here and in the playlist picker.
- **Playlist:** one Folder field for the batch, prefilled with the folder linked to the playlist, else a new folder named after the playlist (ADR 0016).
  - Each row's edit button opens a folder field above its name field, so a single video can go elsewhere. A reset puts the row back in the batch folder.
  - Every job of the batch is sent with its folder, since the preview already decided it.
- Retry keeps a chosen folder. A folder left to the server is picked again by the retried job's probe.
- A folder that doesn't exist yet is created when the download is finalised. A job saves into the folder name it was given, recreating that folder if it was renamed or deleted while the job waited.
- One copy per video (ADR 0007) covers the root and every folder. A video already in another folder is not downloaded again, and the skipped job reports the folder of the existing file.

**Library operations** (all through the path-safety helpers, ADR 0011, and the serial mutation queue, ADR 0010)

- **Create folder:** a conflict when any entry has that name (case-insensitive).
- **Rename folder:**
  - A conflict when another entry has that name (case-insensitive). Folders are never merged.
  - A case-only rename goes through a hidden temporary name, as file renames do (ADR 0010).
  - The index rows and thumbnails of the files inside move with the folder, so nothing is probed again.
- **Delete folder:** only when the directory is completely empty on disk. Hidden or non-media files block it, and the error says which kind of content is in the way. Empty folders are never deleted automatically.
- **Move file:**
  - Moves one file to another folder or to the root.
  - A missing target folder is created.
  - A conflict when the target already holds that name (case-insensitive).
  - The index row and thumbnail move with the file, so its details are kept.
- Rename and download collisions are judged within the file's own folder.
- Every folder change bumps `libraryRev` (ADR 0003).

**Library UI**

- A folder column on the left lists "All folders" and "No folder", then a divider, then every folder with its file count, empty folders included.
- Each folder row has a menu with Rename and Delete, plus the playlist-link actions of ADR 0016. Delete is disabled, with the reason shown, while the folder isn't empty. New folder sits in the column header.
- The selected folder is kept in the URL hash, so reload, Back and links keep it:
  - `#/library` is every file;
  - `#/library/no-folder` is the root;
  - `#/library/folder/<name>` is one folder.

  A selected folder that no longer exists falls back to every file. A finished or skipped job's "Show in Library" link opens its folder.
- The column can be hidden and resized. Each browser remembers whether it is hidden and how wide it is, and a toolbar button naming the current folder brings it back. Below the app's 48em breakpoint the column is a drawer, opened from that button.
- In "All folders", each card shows its folder on its thumbnail. The player title and job card titles are prefixed with `Folder /`.
- Moving works on one file ("Move to folder…" in its menu) or on several selected files. Its folder field works like the download form's: a new name creates the folder, and an empty field means no folder.
- **Selecting several files:** files can be selected one at a time, as a range, or as every file shown, and then moved or deleted together. The selection only ever holds files that are shown: Select all respects the folder and the search, switching folders clears it, and files that disappear leave it.
  - Moving or deleting several files calls the per-file routes one file at a time, so each file is judged on its own, as a single move or delete is. A file that fails doesn't stop the rest. When the files came from the selection, the ones that failed stay selected; the move or delete dialog lists each with the server's reason.
- **Drag and drop:** on wide screens where a mouse or trackpad is available, a file or the selection can be dragged onto a folder in the column, or onto "No folder", to move it there. This includes touch-first devices with a trackpad, like an iPad with a keyboard. A drag started by a finger is cancelled, because a long-press selects. Devices without a mouse or trackpad, and the folder drawer, have no dragging.

## Consequences

- Existing files stay in the root and show under "No folder". Existing index rows keep working, because a root file's path is its name.
- Jobs stored before folders existed keep saving to the root.
- Folder counts come from the files the library shows, so a folder holding only hidden or non-media files counts 0 but can't be deleted, and the UI explains why.
- Nested content made outside the app is invisible to the app.
- One copy per video applies across all folders, so a video can't be downloaded into a second folder. The existing file can be moved there instead.
- A move or delete of several files is not atomic: some files can succeed while others fail, and each file bumps `libraryRev` on its own (ADR 0003).

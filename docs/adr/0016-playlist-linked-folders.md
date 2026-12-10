# 0016 — Playlist-linked folders

## Context

A playlist download is a one-off: its picked videos become independent jobs (ADR 0008), and nothing ties their folder back to the playlist. Playlists grow, and people want what was added since without picking through the whole list again. The library keeps no state beyond the share and a cache of it (ADR 0010), and file names already carry the video id so a file traces back to its source (ADR 0007). A folder can carry its playlist the same way.

## Decision

**Naming**

- A folder is linked to a playlist when its name ends with ` [<playlistId>]`. The rest of the name is its **label**, and the UI shows only the label: in the folder column, folder fields, card pills, job titles, dialogs and notifications. Routes, the API and the URL hash keep using the full name on disk.
- Only YouTube playlist ids count as links: `PL…`, `OL…`, `UU…` or `FL…` followed by at least 10 of `[A-Za-z0-9_-]`. A name like `Photos [2024]` is an ordinary folder. Mixes (`RD…`) and per-account lists (`WL`, `LL`) are left out: they are generated per viewer or need sign-in.
- The folder sanitiser (ADR 0015) keeps ` [<id>]` whole and truncates the label to fit the 100-byte budget.
- A playlist is linked to one folder at most. Creating or renaming a folder to a name whose playlist is already linked to another folder is a conflict. A download into such a name isn't refused, since a job only names its folder: the download form never offers it, and folders made outside the app can still repeat a link. Where several folders carry one playlist, the first by name counts.
- Labels may repeat: `Mix` and `Mix [PL…]` are different folders. Uniqueness stays on the on-disk name (ADR 0015).

**Downloading a playlist**

- The probe reports whether a playlist is `linkable`: a YouTube page and a linkable id.
- The batch folder defaults to the folder already linked to the playlist. Otherwise it defaults to a new folder named after the playlist title, linked when the playlist is linkable. Channel tabs and other sites get a plain folder named after the title. This replaces the uploader's folder as a playlist's default (ADR 0015).
- In the download form's folder field, for a playlist:
  - a typed name that is a new folder gets the link, unless the playlist is already linked to another folder;
  - picking or typing an existing folder adds no link and changes no link;
  - typed text matches an on-disk name first (exactly, then by case), then the label of the folder linked to this playlist.
- Elsewhere (single videos, Move), typed text matches an on-disk name, then the label of the first folder by name with that label. A name picked from the list always means that folder, so folders with the same label stay apart.

**Check for new videos**

- `POST /api/folders/:folder/check` probes `https://www.youtube.com/playlist?list=<id>` and queues, as one batch into that folder labelled with the playlist title, every entry that is:
  - available (ADR 0008);
  - not in the library, in any folder (ADR 0007); and
  - without an unfinished job, matched by URL or video id.
- At most one batch (`MAX_BATCH_JOBS`) is queued. The response counts the videos left for a later check (`remaining`) and those still downloading (`pending`). A check already running for the folder is joined, not repeated.
- It is offered from the folder's menu, from the toolbar while the folder is selected, and from the empty state of an empty linked folder. Its outcome shows as a notification.

**Link, unlink, rename**

- Rename edits the label; the link is kept.
- Unlink renames the folder to its label. It is unavailable, with the reason shown, when another entry already has that name. The notification offers Undo, which renames it back.
- Link to playlist… takes a playlist link, probes it, and renames the folder to `<label> [<id>]`. It refuses videos, links that aren't linkable, and playlists already linked to another folder.
- Moving files into or out of a linked folder, by dialog or by dragging, works as for any folder.

## Consequences

- No download history is kept. A video deleted from a linked folder comes back on the next check. One moved to another folder is skipped, since it is still in the library. To keep a video out for good, move it elsewhere instead of deleting it.
- Videos removed from the playlist stay in the folder.
- Jobs keep the folder name they were queued with (ADR 0015). Renaming, unlinking or linking a folder while its downloads are queued makes them recreate the old name, link included, when they finish.
- Only the playlist id is stored, so the library can't show the playlist's title or when it was last checked. Checks return the title, and the queued jobs carry it.
- The link survives everything that keeps the folder name, including a rescan, a restore from backup and other SMB clients. A client that renames the folder decides whether the link stays.
- Checking queues downloads without showing the picker. Large playlists come in batches of 1000.

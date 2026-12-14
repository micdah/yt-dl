# 0013 — Playlist-linked folders

## Context

A playlist download is a one-off: its picked videos become independent jobs (ADR 0007), and nothing ties their folder back to the playlist. Playlists grow, and people want what was added since, without picking through the whole list again. The library keeps no state beyond the share and a cache of it (ADR 0009), and file names already carry the video id so a file traces back to its source (ADR 0006). A folder can carry its playlist the same way.

## Decision

**The link lives in the folder name**

- A folder is linked to a playlist when its name ends with ` [<playlistId>]`. The rest of the name is its **label**. The UI shows only the label; routes, the API and URLs use the full name on disk.
- Only regular, shareable YouTube playlist ids count as links, so a name like `Photos [2024]` is an ordinary folder. Mixes and per-account lists (Watch later, Liked) are left out: they are generated per viewer or need sign-in.
- The folder sanitiser keeps the suffix whole and shortens the label to fit (ADR 0009).
- **A playlist is linked to at most one folder.** Creating or renaming a folder to a name whose playlist is already linked elsewhere is a conflict. A download isn't refused for this, since a job only names its folder, and the form never offers such a name. Where folders made outside the app repeat a link, the first by name counts.
- Labels may repeat: `Mix` and `Mix [PL…]` are different folders. Uniqueness stays on the on-disk name (ADR 0009).

**Downloading a playlist**

- A playlist is linkable when it is a YouTube playlist with a linkable id.
- Its batch folder defaults to the folder already linked to it, else to a new folder named after the playlist, linked when the playlist is linkable. This replaces the uploader's folder as a playlist's default (ADR 0009).
- A new folder chosen for a linkable playlist gets the link, unless the playlist is linked elsewhere. Choosing an existing folder never adds or changes a link.

**Check for new videos**

- Checking a linked folder probes its playlist and lists the new entries: those that are available (ADR 0007), not in the library in any folder (ADR 0009), and without an unfinished job. It also counts the rest. A check already running for the folder is joined, not repeated.
- **A check queues nothing.** The new videos are shown in the picker's rows, ticked, with the same per-video folder and name choices (ADR 0007), and are queued only when the user downloads them.
- A download queues at most one batch per playlist, into the linked folder unless a video picks another, labelled with the playlist's title. The rest wait for a later check.
- Every linked folder can be checked at once. The checks run a few at a time, and nothing is queued until all have finished. A video new in several playlists is ticked in one folder only, the first by name.
- A check is a preview probe: it takes no job slot (ADR 0007).

**Link, unlink, rename**

- Renaming a linked folder edits its label and keeps the link.
- Unlinking renames the folder to its label, and isn't possible while another entry has that name. It can be undone.
- Linking probes a playlist link and renames the folder to `<label> [<id>]`. It refuses videos, playlists that can't be linked and playlists linked elsewhere.
- Moving files into or out of a linked folder works as for any folder.

## Consequences

- No download history is kept. A video deleted from a linked folder comes back on the next check. One moved to another folder is skipped, since it is still in the library. To keep a video out for good, move it elsewhere instead of deleting it.
- Videos removed from the playlist stay in the folder.
- Jobs keep the folder name they were queued with (ADR 0009). Renaming, unlinking or linking a folder while its downloads are queued makes them recreate the old name, link included, when they finish.
- Only the playlist id is stored, so the library can't show the playlist's title or when it was last checked. Checks return the title, and the queued jobs carry it.
- The link survives everything that keeps the folder name, including a rescan, a restore from backup and other SMB clients. A client that renames the folder decides whether the link stays.
- Large playlists come in over several checks, one batch at a time.
- What a check lists can go stale before it is downloaded. A video queued twice in the meantime ends as `skipped` (ADR 0008).

# 0009 — Library

## Context

The Library browses what is actually in `/downloads`, including files added, renamed or deleted outside the app (Plex, other SMB clients, the server itself). inotify can't see changes made on the SMB server, while a rescan of 1,000 files on the share takes about 140 ms (`docs/research/library.md`). The UI has no push channel (ADR 0003).

A flat directory gets hard to browse once it holds many files, so media is sorted into folders, for example one per uploader or per topic, which other clients of the share see too. Deep trees would complicate every path check, the UI and the one-copy rule, while one level covers how media is usually grouped.

## Decision

**Source of truth**

- The filesystem is the source of truth. The SQLite index in `/config` is a cache of it and of what is derived from the files.
- There is no file watcher and no periodic rescan. The library rescans on start and whenever it is listed, reconciling the index with the disk: new files are added, changed files lose their derived data, and missing files are pruned with their thumbnails.

**Layout**

- A file is either directly in `/downloads` (the root) or directly in a folder there. There is exactly one level.
- A folder is a visible, non-symlink directory directly in `/downloads`. Folders made outside the app count like any other.
- The library holds regular files with a media extension, including whatever yt-dlp can produce on other sites (ADR 0001). Hidden entries, which include the work-in-progress directory, and symlinks are ignored. Anything deeper than one level isn't listed or acted on by itself; it moves with its folder on a rename and keeps the folder from being deleted.
- A file is identified by its folder and its name.

**Invariants**

- **One copy per video.** The library holds at most one file per video id, across the root and every folder. A file holds a video when its name carries that id (ADR 0006), whatever else its name says, so renamed files and files added outside the app count. Ids are compared case-sensitively. The check always reads the disk, not the index. The preview reports the existing file, a job checks after its probe and again at finalise, and a video already in the library ends as `skipped` (ADR 0008).
- **Names are unique case-insensitively** within a folder, and folder names across the root, as on the share. When a name matches an existing folder by case only, the existing spelling is used, so the file, the index and the job agree and a rescan matches them. On a case-sensitive volume holding folders that differ only by case, an exact spelling wins, otherwise the first by name.
- Folder names go through the file-name sanitiser (ADR 0006) with their own, smaller byte budget and without the uploader dash rewriting. A playlist link's suffix is kept whole (ADR 0013). A job's folder that names a folder on disk exactly is kept as it is, so a folder made outside the app isn't split in two by sanitising its name.
- A file or other non-folder entry holding a folder's name blocks it.
- Folders are never merged and never deleted automatically. A folder is deleted only when it is completely empty on disk.

**Serial mutation queue**

- Every operation that changes the library's files, folders or index runs through one in-process queue, one at a time, so none works from stale state: rescans, file renames, moves and deletes, folder create, rename and delete, and job finalise (ADR 0001).
- Every mutation that changes something bumps the library revision (ADR 0003). A rescan that finds nothing new leaves it alone, so polling clients don't refetch in a loop. Listing the library joins a pending rescan only if it started after the latest mutation.

**Derived data**

- **Media details** come from ffprobe, once per file version (path, size, mtime), in the background and with bounded concurrency. Files downloaded by the app get their source URL and duration from the job's probe at once. A failure is recorded and not retried until the file changes. While probes run, the revision is bumped at a limited rate, so details appear without a reload. A schema change that alters what is stored probes every file again.
- **Thumbnails** are generated lazily, on first request, from the embedded cover when there is one and otherwise from a frame of the video. They are cached by file version in `/config`, written atomically, and a failure shows a placeholder until the file changes. Concurrent requests for one file share one generation.
- **The created date** is the file's birth time, which on the share is the real SMB creation time, falling back to the modification time.

**Downloads into folders**

- A single video goes into its uploader's folder by default, or the root when the site names no uploader. A playlist's default is its linked folder (ADR 0013). The user can choose any folder, or the root, per job.
- A job's folder is fixed when it is queued. A choice the user didn't make is filled in by the job's own probe, and picked again on Retry. A missing folder is created at finalise, including one renamed or deleted while the job waited.
- File names in a folder follow the same format as in the root (ADR 0006), uploader included, so a file stays self-describing when moved.

**Operations** (all through the path-safety checks of ADR 0010)

- **Rename file:** only the part before the id suffix and the extension is editable; names without an id suffix are edited freely. Rejected when another entry in the folder has the name.
- **Case-only renames** of files and folders must work on the case-insensitive share, where a direct rename silently does nothing. The result is verified on disk, and a rename the share didn't apply is undone and rejected.
- **Move file** to another folder or the root, creating a missing target folder. Rejected when the target has the name.
- **Create, rename and delete folder:** a name taken by any entry is a conflict. A folder holding anything at all, hidden or not, can't be deleted, and the error says what is in the way.
- **Delete file** after confirmation.
- Renames and moves carry the index rows and thumbnails along, so nothing is probed again.
- **Play and download** go through a dedicated media route with Range support that validates before streaming. Generic static serving is never used for `/downloads`.
- Sorting, search and the folder selection are client-side.

## Consequences

- External changes appear the next time the Library is opened or refreshed. That is accepted (ADR 0003).
- A large existing directory fills in thumbnails and media details progressively, and while probing runs the revision changes every few seconds, so polling clients refetch the list (and the server rescans) that often.
- Downloading a video that is already in the library never makes a second copy, in any folder. To get it into another folder, move the existing file. To download it again, delete it first.
- Folder counts come from the files the library shows, so a folder holding only hidden or non-media files counts 0 but can't be deleted, and the UI says why.
- Nested content made outside the app is invisible to the app.
- Rename protection treats any trailing bracketed tag as the id suffix, so a tag such as ` [1080p]` on a file added outside the app is protected too. That is accepted.
- Moving or deleting several files is a sequence of single-file operations. It isn't atomic: some files can succeed while others fail, each judged and reported on its own.

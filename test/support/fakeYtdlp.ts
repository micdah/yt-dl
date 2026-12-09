import { fileURLToPath } from 'node:url'

/** Path of the executable fake yt-dlp used by server tests (see the script's header). */
export const FAKE_YTDLP = fileURLToPath(new URL('../fakes/yt-dlp.mjs', import.meta.url))

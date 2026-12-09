// Logs fs.watch events for a directory for N seconds, then prints stat info.
// Usage: node watch-test.mjs <dir> <seconds>
import { watch, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const [dir, seconds = "20"] = process.argv.slice(2);
const t0 = Date.now();
const watcher = watch(dir, { recursive: true }, (event, name) => {
  console.log(`[+${Date.now() - t0}ms] ${event} ${name}`);
});
watcher.on("error", (e) => console.log("watch error:", e.message));

setTimeout(() => {
  watcher.close();
  for (const name of readdirSync(dir)) {
    const st = statSync(join(dir, name));
    console.log(`stat ${name}: birthtime=${st.birthtime.toISOString()} mtime=${st.mtime.toISOString()} ctime=${st.ctime.toISOString()} uid=${st.uid} gid=${st.gid} mode=${st.mode.toString(8)}`);
  }
}, Number(seconds) * 1000);

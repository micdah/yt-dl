// Spawns yt-dlp like the app would, cancels after N seconds, reports leftovers.
// Usage: node cancel-test.mjs <url> <seconds> <downloadsDir> <signal>
import { spawn, execSync } from "node:child_process";
import { readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

const [url, seconds = "8", downloads = "/downloads", signal = "SIGTERM"] = process.argv.slice(2);
const jobTemp = join(downloads, ".incomplete", "cancel-job");

function listTree(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      const st = statSync(p);
      out.push(`${st.isDirectory() ? "d" : "f"} ${st.size}\t${p}`);
      if (st.isDirectory()) walk(p);
    }
  };
  walk(dir);
  return out;
}

const child = spawn(
  "yt-dlp",
  [
    "--js-runtimes", "node", "--newline", "--no-colors", "--progress",
    "--progress-template", "download:PROGRESS %(progress._percent)s",
    "--limit-rate", "300K",
    "-f", "bv*[height<=720]+ba/b", "--merge-output-format", "mp4",
    "-P", `home:${downloads}`, "-P", `temp:${jobTemp}`,
    "-o", "%(title)s [%(id)s].%(ext)s",
    "--", url,
  ],
  { detached: true, stdio: ["ignore", "pipe", "pipe"] },
);

let last = "";
child.stdout.on("data", (b) => { last = b.toString().trim().split("\n").at(-1); });
child.stderr.on("data", (b) => process.stderr.write(`[stderr] ${b}`));

setTimeout(() => {
  console.log("last progress before cancel:", last);
  console.log("processes before kill:\n" + execSync("ps -eo pid,pgid,comm").toString());
  console.log("tree before kill:\n" + listTree(downloads).join("\n"));
  process.kill(-child.pid, signal);
}, Number(seconds) * 1000);

child.on("exit", (code, sig) => {
  console.log(`exit code=${code} signal=${sig}`);
  setTimeout(() => {
    console.log("processes after exit:\n" + execSync("ps -eo pid,pgid,comm").toString());
    console.log("tree after exit:\n" + listTree(downloads).join("\n"));
    rmSync(jobTemp, { recursive: true, force: true });
    console.log("tree after rm job temp:\n" + listTree(downloads).join("\n"));
  }, 500);
});

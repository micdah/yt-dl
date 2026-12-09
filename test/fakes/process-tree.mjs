#!/usr/bin/env node
// Forks a child (like the PyInstaller yt-dlp binary) and writes both pids to the file in argv[2].
// With "stubborn" as argv[3], both ignore SIGTERM, so only SIGKILL stops them.
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const [pidFile, mode] = process.argv.slice(2)
if (mode === 'stubborn') process.on('SIGTERM', () => {})

const childScript =
  mode === 'stubborn'
    ? "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"
    : 'setInterval(() => {}, 1000)'
const child = spawn(process.execPath, ['-e', childScript], { stdio: 'ignore' })
writeFileSync(pidFile, JSON.stringify({ parent: process.pid, child: child.pid }))
setInterval(() => {}, 1000)

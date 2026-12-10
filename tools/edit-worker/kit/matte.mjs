// node kit/matte.mjs <job> [fromSecond toSecond ...]
// Lifts the person off the background: writes mask/fNNNNN.png for the finished video's frames (all of them, or only the given
// stretches of the finished video's seconds).  Only needed when the picture puts something behind the person or sets the person
// on another background.  macOS only (Apple Vision).
import { readFileSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { kit, jobDir, FPS, frameName } from './paths.mjs'

const job = jobDir(), bin = join(kit, 'bin', 'seg'), run = promisify(execFile)
if (!existsSync(bin)) { mkdirSync(join(kit, 'bin'), { recursive: true }); execFileSync('swiftc', ['-O', join(kit, 'seg.swift'), '-o', bin], { stdio: 'inherit' }) }
const total = JSON.parse(readFileSync(join(job, 'clips.json'), 'utf8')).frames
const nums = process.argv.slice(3).map(Number), ranges = []
if (nums.length) for (let i = 0; i + 1 < nums.length; i += 2) ranges.push([Math.max(1, Math.floor(nums[i] * FPS) + 1), Math.min(total, Math.ceil(nums[i + 1] * FPS) + 1)]); else ranges.push([1, total])
mkdirSync(join(job, 'mask'), { recursive: true })
const lanes = Number(process.env.EDIT_LANES || 3), work = []
for (const [a, b] of ranges) { const step = Math.ceil((b - a + 1) / lanes); for (let s = a; s <= b; s += step) work.push([s, Math.min(b, s + step - 1)]) }
const started = Date.now(); let next = 0
await Promise.all(Array.from({ length: lanes }, async () => { while (next < work.length) { const [a, b] = work[next++]; if (!existsSync(join(job, 'mask', frameName(b) + '.png')) || !existsSync(join(job, 'mask', frameName(a) + '.png'))) await run(bin, [join(job, 'src'), join(job, 'mask'), String(a), String(b)]) } }))
console.log('matte done', ranges.map(r => r.join('-')).join(' '), ((Date.now() - started) / 1000).toFixed(0) + 's')

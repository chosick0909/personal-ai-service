// node kit/cut.mjs <job> [plan]
// Reads spans.json: the stretches of the original to keep, in the original's seconds -
//   [[a, b], ...]   or   { "spans": [[a, b], ...], "pre": 0.14, "post": 0.2, "join": 0.35, "tail": 0.25, "fade": 0.3, "fit": "cover", "clean": true }
// pre/post = breath kept before and after each stretch; stretches closer than join become one clip; tail = extra after the last one; fade = how long the sound fades at the very end.
// fit: "cover" fills 1080x1920 (crops the sides of a wide picture), "contain" keeps the whole picture on black.
// clean: light noise reduction + normal loudness.  "plan" only prints the clips.
// Writes clips.json { frames, clips: [{ a, b, at, n }] }, src/fNNNNN.jpg (1080x1920, numbered along the finished video) and audio.m4a.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { ffmpeg, jobDir, FPS, W, H } from './paths.mjs'

const job = jobDir(), src = join(job, 'source.mp4')
const given = JSON.parse(readFileSync(join(job, 'spans.json'), 'utf8')), opt = Array.isArray(given) ? { spans: given } : given
const info = JSON.parse(readFileSync(join(job, 'asr', 'info.json'), 'utf8'))
const PRE = opt.pre ?? 0.14, POST = opt.post ?? 0.2, JOIN = opt.join ?? 0.35, TAIL = opt.tail ?? 0.25, FADE = opt.fade ?? 0.3
const f = x => Math.round(x * FPS)
const raw = []
for (const [a, b] of [...opt.spans].sort((x, y) => x[0] - y[0])) {
  const s = Math.max(0, a - PRE), e = Math.min(info.seconds, b + POST)
  if (raw.length && s - raw.at(-1)[1] < JOIN) raw.at(-1)[1] = Math.max(raw.at(-1)[1], e); else raw.push([s, e])
}
raw.at(-1)[1] = Math.min(info.seconds, raw.at(-1)[1] + TAIL)
let at = 0
const clips = raw.map(([a, b]) => { const c = { a: f(a) / FPS, b: f(b) / FPS, at: at / FPS, n: f(b) - f(a) }; at += c.n; return c })
writeFileSync(join(job, 'clips.json'), JSON.stringify({ frames: at, clips }, null, 1))
console.log('clips', clips.length, 'frames', at, (at / FPS).toFixed(2) + 's of', info.seconds.toFixed(1) + 's')
console.log(clips.map((c, i) => `${i}: ${c.a.toFixed(2)}-${c.b.toFixed(2)} -> ${c.at.toFixed(2)}`).join('\n'))
if (process.argv[3] === 'plan') process.exit(0)

rmSync(join(job, 'src'), { recursive: true, force: true }); rmSync(join(job, 'mask'), { recursive: true, force: true })
mkdirSync(join(job, 'src'), { recursive: true })
const sel = clips.map(c => `between(t,${(c.a - 0.004).toFixed(4)},${(c.b - 0.004 - 1e-4).toFixed(4)})`).join('+')
const shape = opt.fit === 'contain' ? `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:black` : `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`
execFileSync(ffmpeg, ['-nostdin', '-y', '-v', 'error', '-i', src, '-vf', `fps=${FPS},select='${sel}',setpts=N/${FPS}/TB,${shape},setsar=1`, '-r', String(FPS), '-q:v', '2', join(job, 'src', 'f%05d.jpg')], { stdio: 'inherit' })
if (info.sound) {
  const parts = clips.map((c, i) => { const last = i === clips.length - 1, d = c.b - c.a, fo = last ? Math.max(0.015, FADE) : 0.015
    return `[0:a]atrim=${c.a.toFixed(4)}:${c.b.toFixed(4)},asetpts=PTS-STARTPTS,afade=t=in:d=0.015,afade=t=out:st=${Math.max(0, d - fo).toFixed(4)}:d=${fo}[a${i}]` })
  const clean = opt.clean === false ? '' : 'highpass=f=70,afftdn=nr=8:nf=-45,loudnorm=I=-16:TP=-1.5:LRA=11,'
  execFileSync(ffmpeg, ['-nostdin', '-y', '-v', 'error', '-i', src, '-filter_complex', parts.join(';') + ';' + clips.map((_, i) => `[a${i}]`).join('') + `concat=n=${clips.length}:v=0:a=1,aformat=sample_fmts=fltp:channel_layouts=stereo,${clean}aresample=48000[o]`,
    '-map', '[o]', '-ac', '2', '-c:a', 'aac', '-b:a', '192k', join(job, 'audio.m4a')], { stdio: 'inherit' })
}
console.log('cut done')

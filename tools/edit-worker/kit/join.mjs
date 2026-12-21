// join.mjs <job> <part1> <part2> ...: several clips a student handed over together become one source.mp4, in the order
// given, so the rest of the kit edits them as one video.  Every clip takes the first clip's picture size (fitted inside,
// the rest filled black), 30 frames a second and one sound track; a clip without sound gets silence for its length.
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { renameSync, writeFileSync } from 'node:fs'
import { ffmpeg, ffprobe, FPS, jobDir } from './paths.mjs'

const dir = jobDir(), parts = process.argv.slice(3).map(p => join(dir, p))
if (parts.length < 2) { console.error('two clips or more'); process.exit(2) }
const probe = file => JSON.parse(execFileSync(ffprobe, ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file], { encoding: 'utf8' }))
// The size as the clip is seen: a phone video stored sideways with a rotation is turned upright on decoding.
const shape = p => {
  const v = p.streams.find(s => s.codec_type === 'video')
  if (!v) throw new Error('a clip has no picture')
  const turn = Math.abs(Number(v.tags?.rotate || v.side_data_list?.find(d => d.rotation !== undefined)?.rotation || 0)) % 180 === 90
  return turn ? { w: v.height, h: v.width } : { w: v.width, h: v.height }
}
const info = parts.map(file => { const p = probe(file); return { file, ...shape(p), sound: p.streams.some(s => s.codec_type === 'audio'), seconds: Number(p.format.duration) || 0 } })
const even = n => Math.max(2, Math.round(n / 2) * 2)
const W = even(info[0].w), H = even(info[0].h)
const inputs = info.flatMap(c => ['-i', c.file])
const chains = info.map((c, i) => `[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${FPS},format=yuv420p[v${i}];`
  + (c.sound ? `[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}];` : `anullsrc=r=48000:cl=stereo,atrim=0:${c.seconds.toFixed(3)}[a${i}];`)).join('')
const filter = `${chains}${info.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${info.length}:v=1:a=1[v][a]`
const out = join(dir, 'source.joining.mp4')
execFileSync(ffmpeg, ['-y', '-v', 'error', ...inputs, '-filter_complex', filter, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out], { stdio: 'inherit' })
renameSync(out, join(dir, 'source.mp4'))
// Where one clip ends and the next begins, in seconds of the joined video, for the editor (GUIDE.md: joins.json).
let at = 0
writeFileSync(join(dir, 'joins.json'), JSON.stringify({ clips: info.map((c, i) => { const a = at; at += c.seconds; return { n: i + 1, a: Math.round(a * 100) / 100, b: Math.round(at * 100) / 100 } }) }, null, 1))
console.log(JSON.stringify({ clips: info.length, width: W, height: H, seconds: Math.round(info.reduce((t, c) => t + c.seconds, 0) * 10) / 10 }))

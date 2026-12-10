// node kit/refer.mjs <job>
// Gets the reference videos (reference/*.mp4 - edits the requester wants this one to look like) ready to be studied:
// for each, its length and size, the moments the picture is cut (how fast it is edited), and sheets of the whole video.
// The opening seconds get a denser sheet, because that is where a title and the first words show their look and motion.
import { readdirSync, existsSync, writeFileSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { ffmpeg, ffprobe, kit, jobDir } from './paths.mjs'

const job = jobDir(), dir = join(job, 'reference')
const list = existsSync(dir) ? readdirSync(dir).filter(f => /\.(mp4|mov|m4v|webm)$/i.test(f)).sort() : []
if (!list.length) { console.log('no reference videos'); process.exit(0) }
const notes = []
list.forEach((file, n) => {
  const path = join(dir, file), p = JSON.parse(execFileSync(ffprobe, ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', path], { encoding: 'utf8' }))
  const v = p.streams.find(s => s.codec_type === 'video'), seconds = Number(p.format.duration)
  const log = spawnSync(ffmpeg, ['-nostdin', '-hide_banner', '-i', path, '-vf', 'scale=270:-2,scdet=threshold=12', '-an', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 26 }).stderr
  const cuts = [...log.matchAll(/lavfi\.scd\.time:\s*([\d.]+)/g)].map(m => +Number(m[1]).toFixed(2))
  const step = seconds > 90 ? 2 : 1
  execFileSync(process.execPath, [join(kit, 'sheet.mjs'), job, `reference/${file}`, `ref${n + 1}-open`, '6', 'every', '0.25', 'from', '0', 'to', String(Math.min(6, seconds))], { stdio: 'inherit' })
  execFileSync(process.execPath, [join(kit, 'sheet.mjs'), job, `reference/${file}`, `ref${n + 1}-all`, '6', 'every', String(step)], { stdio: 'inherit' })
  notes.push({ file: `reference/${file}`, seconds: +seconds.toFixed(1), width: v.width, height: v.height, pictureCuts: cuts.length, secondsPerCut: cuts.length ? +(seconds / (cuts.length + 1)).toFixed(1) : null, cutTimes: cuts })
})
writeFileSync(join(dir, 'notes.json'), JSON.stringify(notes, null, 1))
console.log(JSON.stringify(notes.map(({ cutTimes, ...rest }) => rest)))

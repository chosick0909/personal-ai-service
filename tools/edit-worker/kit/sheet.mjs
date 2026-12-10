// Pictures side by side, each stamped with its second, to look at with the Read tool.
// node kit/sheet.mjs <job> made <name> <cols> t1 t2 ...       the finished video as scene.html draws it now
// node kit/sheet.mjs <job> made <name> <cols> every <step>    ... one picture every <step> seconds, start to end
// node kit/sheet.mjs <job> original <name> <cols> ...         the untouched original (source.mp4)
// node kit/sheet.mjs <job> final <name> <cols> ...            out/final.mp4, what was really written
// node kit/sheet.mjs <job> reference/x.mp4 <name> <cols> ...  any other video in the job folder (a reference)
// Add "from <a> to <b>" after "every <step>" to cover only that stretch.  Sheets land in chk/<name>.jpg (or -1, -2 ... when long).
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { ffmpeg, ffmpegText, ffprobe, fonts, kit, jobDir, FPS } from './paths.mjs'

const job = jobDir(), [from, name, colsArg, ...rest] = process.argv.slice(3), cols = Number(colsArg) || 4
const video = from === 'made' ? null : join(job, from === 'original' ? 'source.mp4' : from === 'final' ? 'out/final.mp4' : from)
const length = video ? Number(execFileSync(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', video], { encoding: 'utf8' })) : JSON.parse(readFileSync(join(job, 'clips.json'), 'utf8')).frames / FPS
let times = rest.map(Number).filter(Number.isFinite).map(t => +Math.min(Math.max(0, t), length - 0.07).toFixed(2))
if (rest[0] === 'every') { const step = Number(rest[1]) || 2, a = rest[2] === 'from' ? Number(rest[3]) : 0, b = rest[4] === 'to' ? Math.min(length, Number(rest[5])) : length
  times = []; for (let t = a; t < b - 0.05; t += step) times.push(+t.toFixed(2)); if (b === length) times.push(+(length - 0.07).toFixed(2)) }
mkdirSync(join(job, 'chk'), { recursive: true }); mkdirSync(join(job, 'shots'), { recursive: true })
const tag = from.replace(/[^\w]+/g, '_').slice(-12)
let files
if (!video) { execFileSync(process.execPath, [join(kit, 'render.mjs'), job, 'shots', ...times.map(String)], { stdio: 'inherit' }); files = times.map(t => join(job, 'shots', `t${t.toFixed(2).padStart(6, '0')}.jpg`)) }
else files = times.map(t => { const f = join(job, 'shots', `${tag}-${t.toFixed(2).padStart(6, '0')}.jpg`); execFileSync(ffmpeg, ['-nostdin', '-y', '-v', 'error', '-ss', String(t), '-i', video, '-frames:v', '1', '-q:v', '4', f]); return f })
const w = cols >= 5 ? 216 : 270, h = w * 16 / 9, per = cols * 4, tool = ffmpegText || ffmpeg
for (let p = 0; p * per < files.length; p++) {
  const part = files.slice(p * per, (p + 1) * per), stamp = times.slice(p * per, (p + 1) * per), args = ['-nostdin', '-y', '-v', 'error']
  part.forEach(f => args.push('-i', f))
  const label = k => ffmpegText ? `,drawbox=x=0:y=0:w=78:h=26:color=black@0.75:t=fill,drawtext=fontfile=${join(fonts, 'Pretendard-Bold.ttf')}:text='${stamp[k].toFixed(1)}':x=6:y=4:fontsize=18:fontcolor=white` : ''
  const scaled = part.map((_, k) => `[${k}:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2${label(k)}[s${k}]`).join(';')
  const layout = part.map((_, k) => `${(k % cols) * w}_${Math.floor(k / cols) * h}`).join('|')
  const out = join(job, 'chk', files.length > per ? `${name}-${p + 1}.jpg` : `${name}.jpg`)
  execFileSync(tool, [...args, '-filter_complex', part.length > 1 ? `${scaled};${part.map((_, k) => `[s${k}]`).join('')}xstack=inputs=${part.length}:layout=${layout}:fill=black[o]` : scaled.replace(/\[s0\]$/, '[o]'), '-map', '[o]', '-frames:v', '1', '-q:v', '3', out])
  console.log(out, `${stamp[0]}s ~ ${stamp.at(-1)}s`, ffmpegText ? '' : '(no stamps: ' + stamp.join(' ') + ')')
}

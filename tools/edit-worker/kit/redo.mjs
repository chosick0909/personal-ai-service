// What happens after a change made by hand - no editor's judgement needed, only drawing again.
// node kit/redo.mjs <job>            edit.json / spans.json were changed: cut again if the kept stretches changed, draw again (only the
//                                    touched seconds when nothing but subtitle lines changed), write the cover, record a version
// node kit/redo.mjs <job> keep       record the present state as a new version (after the editor has finished or revised)
// node kit/redo.mjs <job> back <n>   make version n the present state again (nothing is drawn; that version's file comes back)
// node kit/redo.mjs <job> list       the versions
// A version = versions/<n>/ with final.mp4, cover.jpg, caption.txt, reply.txt, edit.json, spans.json, scene.html and note.json.
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, readdirSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { kit, jobDir, FPS } from './paths.mjs'

const job = jobDir(), [mode, arg] = process.argv.slice(3)
const read = (name, fallback = null) => existsSync(join(job, name)) ? JSON.parse(readFileSync(join(job, name), 'utf8')) : fallback
const node = (script, ...args) => execFileSync(process.execPath, [join(kit, script), job, ...args.map(String)], { stdio: 'inherit' })
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
// The cut is the same when the kept stretches (to a hundredth of a second) and the cutting options are, however the file is written.
const cutKey = v => { const o = Array.isArray(v) ? { spans: v } : v || {}; return JSON.stringify(Object.keys(o).sort().map(k => [k, k === 'spans' ? o.spans.map(p => p.map(x => Math.round(x * 100) / 100)) : o[k]])) }
const versions = () => existsSync(join(job, 'versions')) ? readdirSync(join(job, 'versions')).filter(n => /^\d+$/.test(n)).map(Number).sort((a, b) => a - b) : []
const STATE = ['edit.json', 'spans.json', 'scene.html'], OUT = ['final.mp4', 'cover.jpg', 'caption.txt', 'reply.txt']
const clips = () => read('clips.json')
const T = s => { const list = clips().clips; for (const c of list) if (s >= c.a - 0.02 && s <= c.b + 0.02) return c.at + (s - c.a); let best = list[0]; for (const c of list) if (c.a <= s) best = c; return best.at + Math.min(Math.max(0, s - best.a), best.b - best.a) }

function keep(why) {
  const n = (versions().at(-1) || 0) + 1, dir = join(job, 'versions', String(n))
  mkdirSync(dir, { recursive: true })
  for (const f of STATE) if (existsSync(join(job, f))) copyFileSync(join(job, f), join(dir, f))
  for (const f of OUT) if (existsSync(join(job, 'out', f))) copyFileSync(join(job, 'out', f), join(dir, f))
  writeFileSync(join(dir, 'note.json'), JSON.stringify({ n, why, at: new Date().toISOString() }))
  writeFileSync(join(job, 'out', 'rendered.json'), JSON.stringify({ edit: read('edit.json'), spans: read('spans.json') }))
  console.log('version', n, why)
}

if (mode === 'list') { console.log(JSON.stringify(versions().map(n => read(`versions/${n}/note.json`)))); process.exit(0) }
if (mode === 'keep') { cover(); keep(arg || 'edited'); process.exit(0) }
if (mode === 'back') {
  const n = Number(arg), dir = join(job, 'versions', String(n)); if (!existsSync(dir)) { console.error('no such version'); process.exit(2) }
  const cutChanged = cutKey(read('spans.json')) !== cutKey(JSON.parse(readFileSync(join(dir, 'spans.json'), 'utf8')))
  for (const f of STATE) if (existsSync(join(dir, f))) copyFileSync(join(dir, f), join(job, f))
  for (const f of OUT) if (existsSync(join(dir, f))) copyFileSync(join(dir, f), join(job, 'out', f))
  // The frames on disk now belong to another state: the next change by hand must draw everything again (and cut again if the cut differs).
  rmSync(join(job, 'out', 'frames'), { recursive: true, force: true })
  if (cutChanged) node('cut.mjs')
  writeFileSync(join(job, 'out', 'rendered.json'), JSON.stringify({ edit: read('edit.json'), spans: read('spans.json'), matte: !cutChanged }))
  console.log('back to version', n); process.exit(0)
}

const edit = read('edit.json'), spans = read('spans.json'), was = read('out/rendered.json', {})
const started = Date.now()
function matte() {                                                    // edit.json "matte": true (every frame) or [[a, b], ...] in the original's seconds
  if (!edit.matte) return
  if (edit.matte === true) node('matte.mjs'); else node('matte.mjs', ...edit.matte.flatMap(([a, b]) => [T(a), T(b)]))
}
function cover() { const e = read('edit.json'); if (e?.cover == null || !existsSync(join(job, 'clips.json'))) return
  const at = +T(e.cover).toFixed(2); node('render.mjs', 'shots', at); copyFileSync(join(job, 'shots', `t${at.toFixed(2).padStart(6, '0')}.jpg`), join(job, 'out', 'cover.jpg')) }

let how
if (cutKey(spans) !== cutKey(was.spans) || !existsSync(join(job, 'src'))) { node('cut.mjs'); matte(); node('render.mjs', 'all'); how = 'cut again, all drawn' }
else {
  if (was.matte === false || (edit.matte && !existsSync(join(job, 'mask')))) matte()
  const { cues: now = [], ...rest } = edit, { cues: old = [], ...restWas } = was.edit || {}
  const total = clips().frames, frames = existsSync(join(job, 'out', 'frames')) && readdirSync(join(job, 'out', 'frames')).length === total
  if (same({ ...rest, cover: 0 }, { ...restWas, cover: 0 }) && frames) {
    // Only subtitle lines changed: draw again the seconds a changed line touches - and its neighbours', since a line ends where the next begins.
    const key = c => `${c.s}|${c.e}|${c.text}`, a = new Set(old.map(key)), b = new Set(now.map(key))
    const all = [...old, ...now].sort((x, y) => x.s - y.s), ranges = []
    all.forEach((c, i) => { if (a.has(key(c)) && b.has(key(c))) return
      const from = T((all[i - 1] || c).s) - 0.2, to = T(Math.max(c.e ?? c.s + 1.5, (all[i + 1] || c).s)) + 0.8
      const r = [Math.max(0, Math.floor(from * FPS)), Math.min(total, Math.ceil(to * FPS))]
      if (ranges.length && r[0] <= ranges.at(-1)[1]) ranges.at(-1)[1] = Math.max(ranges.at(-1)[1], r[1]); else ranges.push(r) })
    for (const [x, y] of ranges) node('render.mjs', 'range', x, y)
    if (ranges.length) node('render.mjs', 'mux')
    how = ranges.length ? `lines only: ${ranges.reduce((n, [x, y]) => n + y - x, 0)} of ${total} frames drawn` : 'nothing to draw'
  } else { node('render.mjs', 'all'); how = 'all drawn' }
}
cover(); keep('by hand')
console.log('redo', how, ((Date.now() - started) / 1000).toFixed(0) + 's')

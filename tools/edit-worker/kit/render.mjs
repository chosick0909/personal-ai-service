// node kit/render.mjs <job> shots t1 t2 ...   -> shots/tSSS.SS.jpg, the finished video at those seconds (for looking)
// node kit/render.mjs <job> audit             -> prints whatever scene.html's window.audit() returns
// node kit/render.mjs <job> all [name.mp4]    -> draws every frame in parallel lanes and joins them with the sound: out/final.mp4
// node kit/render.mjs <job> range a b | mux [name.mp4]   (the two halves of "all")
// scene.html must set window.ready (a promise) and window.draw(frameIndex) (returns a promise that settles when the frame is painted).
import { createServer } from 'node:http'
import { readFile, mkdir, rm } from 'node:fs/promises'
import { readFileSync, existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ffmpeg, fonts, chromium, jobDir, FPS, W, H } from './paths.mjs'

const job = jobDir(), [mode, ...rest] = process.argv.slice(3)
const total = JSON.parse(readFileSync(join(job, 'clips.json'), 'utf8')).frames
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.otf': 'font/otf', '.ttf': 'font/ttf', '.json': 'application/json' }
const wait = (cmd, args) => new Promise((resolve, reject) => { const child = spawn(cmd, args, { stdio: 'inherit' }); child.on('exit', code => code ? reject(new Error(`${cmd} ${code}`)) : resolve()) })
const mux = async name => {
  const out = join(job, 'out', name || 'final.mp4'), sound = existsSync(join(job, 'audio.m4a'))
  await wait(ffmpeg, ['-nostdin', '-y', '-v', 'error', '-framerate', String(FPS), '-i', join(job, 'out', 'frames', 'o%05d.jpg'), ...(sound ? ['-i', join(job, 'audio.m4a')] : []), '-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-maxrate', '6M', '-bufsize', '12M',
    '-pix_fmt', 'yuv420p', ...(sound ? ['-c:a', 'copy', '-shortest'] : []), '-movflags', '+faststart', out])
  console.log('made', out)
}
if (mode === 'mux') { await mux(rest[0]); process.exit(0) }
if (mode === 'all') {
  await rm(join(job, 'out', 'frames'), { recursive: true, force: true })
  const lanes = Number(process.env.EDIT_LANES || 3), step = Math.ceil(total / lanes), me = fileURLToPath(import.meta.url), started = Date.now()
  await Promise.all(Array.from({ length: lanes }, (_, k) => k * step < total ? wait(process.execPath, [me, job, 'range', String(k * step), String(Math.min(total, (k + 1) * step))]) : null))
  await mux(rest[0]); console.log('render', ((Date.now() - started) / 1000).toFixed(0) + 's for', (total / FPS).toFixed(1) + 's of video'); process.exit(0)
}

const server = createServer(async (req, res) => {
  const path = decodeURIComponent(req.url.split('?')[0])
  const file = path.startsWith('/fonts/') ? join(fonts, path.slice(7).replace(/[^\w.-]/g, '')) : join(job, path.replace(/\.\./g, ''))
  try { const body = await readFile(file); res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' }); res.end(body) }
  catch { res.writeHead(404); res.end() }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const browser = await chromium().launch()
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })
let broken = 0
page.on('pageerror', e => { broken++; console.error('page error:', e.message) })
page.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) console.error('console:', m.text()) })
await page.goto(`http://127.0.0.1:${server.address().port}/scene.html`)
await page.evaluate(() => Promise.all([window.ready, document.fonts.ready]))

if (mode === 'audit') console.log(JSON.stringify(await page.evaluate(() => window.audit ? window.audit() : 'scene.html has no window.audit')))
else if (mode === 'shots') {
  await mkdir(join(job, 'shots'), { recursive: true })
  for (const at of rest.map(Number)) {
    await page.evaluate(i => window.draw(i), Math.min(total - 1, Math.max(0, Math.round(at * FPS))))
    await page.screenshot({ path: join(job, 'shots', `t${at.toFixed(2).padStart(6, '0')}.jpg`), type: 'jpeg', quality: 72 })
  }
} else if (mode === 'range') {
  const from = Number(rest[0] || 0), to = Math.min(total, Number(rest[1] || total)), dir = join(job, 'out', 'frames')
  await mkdir(dir, { recursive: true })
  for (let i = from; i < to; i++) {
    await page.evaluate(n => window.draw(n), i)
    await page.screenshot({ path: join(dir, `o${String(i + 1).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 93 })
  }
} else console.error('shots | audit | all | range | mux ?')
await browser.close(); server.close()
if (broken) process.exit(1)

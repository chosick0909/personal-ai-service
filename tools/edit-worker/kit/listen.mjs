// node kit/listen.mjs <job> [noiseDb=-40] [minSilence=0.32]
// Hears the original: finds the stretches of sound between silences and writes down each one on its own, so a line
// said twice stays two lines.  Writes asr/info.json, asr/segs.json and asr/lines.txt (start-end, then the words).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync, spawnSync, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { ffmpeg, ffprobe, whisper, whisperModel, jobDir } from './paths.mjs'

const job = jobDir(), src = join(job, 'source.mp4'), asr = join(job, 'asr'), run = promisify(execFile)
const DTW = process.env.EDIT_WHISPER_DTW ?? 'large.v3.turbo'      // the alignment preset that matches the model; empty turns it off
mkdirSync(join(asr, 'segs'), { recursive: true })
const probe = JSON.parse(execFileSync(ffprobe, ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', src], { encoding: 'utf8' }))
const v = probe.streams.find(s => s.codec_type === 'video'), turn = Math.abs(Number(v.side_data_list?.find(d => d.rotation !== undefined)?.rotation || 0)) % 180 === 90
const [fn, fd] = String(v.avg_frame_rate || '30/1').split('/').map(Number)
const info = { seconds: Number(probe.format.duration), width: turn ? v.height : v.width, height: turn ? v.width : v.height, fps: +(fn / (fd || 1)).toFixed(2), sound: probe.streams.some(s => s.codec_type === 'audio') }
writeFileSync(join(asr, 'info.json'), JSON.stringify(info))
console.log('original', JSON.stringify(info))
if (!info.sound) { writeFileSync(join(asr, 'segs.json'), '[]'); console.log('no sound'); process.exit(0) }

const wav = join(asr, 'full.wav')
if (!existsSync(wav)) execFileSync(ffmpeg, ['-nostdin', '-y', '-v', 'error', '-i', src, '-vn', '-ar', '16000', '-ac', '1', wav])
const noise = process.argv[3] || '-40', minSil = Number(process.argv[4] || 0.32)
const log = spawnSync(ffmpeg, ['-nostdin', '-hide_banner', '-i', wav, '-af', `silencedetect=noise=${noise}dB:d=${minSil}`, '-f', 'null', '-'], { encoding: 'utf8' }).stderr
const sil = []; let open = null
for (const line of log.split('\n')) {
  const s = line.match(/silence_start: ([\d.]+)/), e = line.match(/silence_end: ([\d.]+)/)
  if (s) open = Number(s[1]); if (e && open !== null) { sil.push([open, Number(e[1])]); open = null }
}
if (open !== null) sil.push([open, info.seconds])
const speech = []; let at = 0
for (const [a, b] of sil) { if (a - at > 0.12) speech.push([+at.toFixed(2), +a.toFixed(2)]); at = b }
if (info.seconds - at > 0.12) speech.push([+at.toFixed(2), +info.seconds.toFixed(2)])
console.log('sound stretches', speech.length, 'total', speech.reduce((n, [a, b]) => n + b - a, 0).toFixed(1) + 's of', info.seconds.toFixed(1) + 's')

// How loud the sound is, every 20 ms.  The alignment says where a word ends, not where it starts, so a word after a short
// breath would be given a start before the breath; its start is moved to where the sound comes back.
const loud = (() => {
  const buf = readFileSync(wav), at = buf.indexOf('data', 12, 'latin1'), pcm = new Int16Array(buf.buffer, buf.byteOffset + at + 8, Math.floor((buf.length - at - 8) / 2)), N = 320
  const db = new Float32Array(Math.floor(pcm.length / N))
  for (let k = 0; k < db.length; k++) { let sum = 0; for (let i = k * N; i < (k + 1) * N; i++) sum += pcm[i] * pcm[i]; db[k] = 10 * Math.log10(sum / N + 1) }
  const sorted = [...db].sort((x, y) => x - y), floor = sorted[Math.floor(sorted.length * 0.1)], top = sorted[Math.floor(sorted.length * 0.95)]
  return { db, quiet: Math.max(floor + 6, top - 26) }
})()
// A breath (a tenth of a second or more of quiet) inside a word's time: either the word comes after it (what is before is
// the tail of the word before) or the word is before it (the alignment ended the word late).  The start is moved past the
// breath only when the sound after it is the longer part - otherwise the word is taken to be what was said before it.
const soundFrom = (from, to) => {
  const first = Math.round(from / 0.02), last = Math.round((to - 0.06) / 0.02), end = Math.round(to / 0.02)
  for (let k = first, run = 0; k <= last; k++) {
    if (loud.db[k] < loud.quiet) { run++; continue }
    if (run >= 5) { const before = k - run - first, after = end - k; return after >= before ? +(k * 0.02).toFixed(2) : from }
    run = 0
  }
  return from
}
const out = new Array(speech.length)
const one = async i => {
  const [a, b] = speech[i]; if (b - a < 0.25) { out[i] = { i, a, b, text: '(짧은 소리)', words: [] }; return }
  const s = Math.max(0, a - 0.15), d = b - a + 0.3, base = join(asr, 'segs', `s${String(i).padStart(3, '0')}-${Math.round(a * 100)}`)
  if (!existsSync(base + '.json')) {
    await run(ffmpeg, ['-nostdin', '-y', '-v', 'error', '-ss', String(s), '-t', String(d), '-i', wav, '-ar', '16000', '-ac', '1', base + '.wav'])
    await run(whisper, ['-m', whisperModel, '-l', process.env.EDIT_LANGUAGE || 'ko', '-ojf', '-of', base, '-np', ...(DTW ? ['-dtw', DTW, '-nfa'] : []), base + '.wav'])
  }
  const j = JSON.parse(readFileSync(base + '.json', 'utf8')), words = []
  // Word times: the plain token times drift by up to a second inside a long stretch, so the alignment pass (-dtw) is used when it
  // answered.  It gives where each token ends; a word starts where the token before it ended (the first one, where the sound starts).
  let ended = a
  for (const seg of j.transcription) for (const tk of seg.tokens || []) {
    if (tk.text.startsWith('[_')) continue
    const aligned = tk.t_dtw > 0, to = +(aligned ? Math.min(b + 0.15, s + tk.t_dtw / 100) : s + tk.offsets.to / 1000).toFixed(2)
    const from = +(aligned ? Math.max(a, Math.min(ended, to)) : s + tk.offsets.from / 1000).toFixed(2)
    if (tk.text.startsWith(' ') || !words.length) words.push({ w: tk.text.trim(), s: from, e: to }); else { words.at(-1).w += tk.text; words.at(-1).e = to }
    ended = to
  }
  if (DTW) for (const w of words) w.s = soundFrom(w.s, w.e)
  out[i] = { i, a, b, text: j.transcription.map(t => t.text.trim()).join(' '), words: words.filter(w => w.w) }
}
let next = 0
await Promise.all(Array.from({ length: Number(process.env.EDIT_LANES || 3) }, async () => { while (next < speech.length) await one(next++) }))
writeFileSync(join(asr, 'segs.json'), JSON.stringify(out, null, 1))
const lines = out.map(o => `${o.i}\t${o.a.toFixed(2)}-${o.b.toFixed(2)}\t${o.text}`).join('\n')
// The same with every word's start, for timing things to a word: asr/words.txt
writeFileSync(join(asr, 'words.txt'), out.map(o => `${o.i}\t` + o.words.map(w => `${w.w}@${w.s.toFixed(2)}`).join(' ')).join('\n') + '\n')
writeFileSync(join(asr, 'lines.txt'), lines + '\n')
console.log(lines)

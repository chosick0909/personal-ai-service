import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loudness, speech, readScan, faceBox, cleanScan } from '../../shared/face-scan.mjs'
import { subtitleY, captionLayout, SUBTITLE_PRESETS } from '../../shared/subtitle-layout.mjs'
import { subtitleAss } from '../src/creator-tools/subtitle-render.js'
import { validateManifest, publicManifest } from '../src/creator-tools/domain.js'

// A recording made up for the test: the speaker talks to the camera for `talk` seconds, then reads the script in
// silence for `read` seconds, over and over. Sound: loud while talking, a faint hiss otherwise.
function recording({ talk = 4, read = 2, rounds = 4, readAloud = false, turned = false } = {}) {
  const rate = 8000, duration = rounds * (talk + read), pcm = new Float32Array(duration * rate)
  const reading = t => t % (talk + read) >= talk
  for (let i = 0; i < pcm.length; i++) pcm[i] = (!reading(i / rate) || readAloud ? 0.2 : 0.0005) * Math.sin(i * 0.9)
  const samples = []
  for (let t = 0.05; t < duration; t += 0.2) {
    const away = reading(t) || turned
    // The head sways a little all the time; looking at the script drops it 9° and turns it 10°.
    samples.push({ t, face: true, top: 0.2, bottom: 0.5, down: away ? 0.3 : 0.01, side: -0.08, blink: 0.05, pitch: 9 + Math.sin(t * 3) * 2 + (away ? 9 : 0), yaw: 7 + Math.cos(t * 2) * 2 - (away ? 10 : 0) })
  }
  return { samples, level: loudness(pcm, rate), duration }
}

test('speech is found from the recording\'s own loud and quiet', () => {
  const { level } = recording()
  const found = speech(level)
  assert.equal(found.clear, true)
  assert.equal(found.ranges.length, 4)
  assert.ok(Math.abs(found.ranges[1].start - 6) < 0.05 && Math.abs(found.ranges[1].end - 10) < 0.05)
  // Noise all the way through: nothing can be told apart, so nothing is claimed.
  assert.equal(speech({ hop: 0.02, db: Array.from({ length: 500 }, (_, i) => -30 + (i % 5)) }).clear, false)
})

test('the silent looks at the script are found, and never reach into the words', () => {
  const rec = recording()
  const { face, away } = readScan(rec)
  assert.deepEqual(face, { top: 0.2, bottom: 0.5 })
  assert.equal(away.length, 4)
  const talk = speech(rec.level).ranges
  for (const r of away) {
    assert.ok(r.end - r.start >= 1.5, 'most of each 2 s look is taken')
    assert.ok(!talk.some(w => w.start < r.end && w.end > r.start), 'no word is cut')
  }
  // Room is left before the next word starts.
  assert.ok(talk[1].start - away[0].end >= 0.1)
})

test('a noise with no word in it is not speech', () => {
  const rec = recording()
  // A knock in the middle of the first look at the script (4 s ~ 6 s).
  const rate = 8000, pcm = new Float32Array(rec.duration * rate)
  for (let i = 0; i < pcm.length; i++) { const t = i / rate; pcm[i] = (t % 6 < 4 || (t > 4.9 && t < 5.1) ? 0.2 : 0.0005) * Math.sin(i * 0.9) }
  rec.level = loudness(pcm, rate)
  const words = [0, 6, 12, 18].map(start => ({ word: '말', start, end: start + 4 }))
  // Without a transcript the knock splits the look in two short pieces; with one, the whole look goes.
  assert.equal(readScan(rec).away.filter(r => r.start < 6).length, 2)
  const first = readScan({ ...rec, words }).away.filter(r => r.start < 6)
  assert.equal(first.length, 1)
  assert.ok(first[0].end - first[0].start >= 1.5)
})

test('reading aloud is speech: it stays', () => {
  assert.deepEqual(readScan(recording({ readAloud: true })).away, [])
})

test('someone who never looks at the camera has no "away"', () => {
  assert.deepEqual(readScan(recording({ turned: true })).away, [])
})

test('a pause that keeps looking at the camera stays', () => {
  const rec = recording()
  for (const s of rec.samples) Object.assign(s, { down: 0.01, pitch: 9, yaw: 7 })
  assert.deepEqual(readScan(rec).away, [])
})

test('a long silence that keeps looking at the camera is a "quiet", apart from the looks away', () => {
  const rec = recording()
  // The second silence (10 s ~ 12 s) is spent looking at the camera.
  for (const s of rec.samples) if (s.t >= 10 && s.t < 12) Object.assign(s, { down: 0.01, pitch: 9, yaw: 7 })
  const { camera, away, quiet } = readScan(rec)
  assert.equal(camera, true)
  assert.equal(away.length, 3)
  assert.equal(quiet.length, 1)
  assert.ok(quiet[0].start >= 10.1 && quiet[0].end <= 11.9 && quiet[0].end - quiet[0].start >= 1.5)
  // Nothing is counted twice.
  for (const q of quiet) assert.ok(!away.some(a => a.start < q.end && a.end > q.start))
})

test('closed eyes alone are not a look away', () => {
  const rec = recording()
  for (const s of rec.samples) Object.assign(s, { down: 0.7, blink: 0.8, pitch: 9, yaw: 7 })
  assert.deepEqual(readScan(rec).away, [])
})

test('no face, no reading', () => {
  const rec = recording()
  for (const s of rec.samples) s.face = false
  const read = readScan(rec)
  assert.deepEqual([read.face, read.camera, read.away], [null, false, []])
  // The long silences are still found by the sound alone (a video with no face in it).
  assert.equal(read.quiet.length, 4)
  assert.equal(faceBox([]), null)
})

test('a subtitle starts off the face', () => {
  const face = { top: 0.16, bottom: 0.49 }
  // Under the chin already: the style's own height is kept.
  assert.equal(subtitleY({ preset: 'outline' }, face), SUBTITLE_PRESETS.outline.y)
  // The box style's own height (0.34) is on the face: it goes below the chin, clear of it.
  const y = subtitleY({ preset: 'box' }, face)
  const half = SUBTITLE_PRESETS.box.size * (9 / 16) * 1.25
  assert.ok(y - half >= face.bottom, `box subtitle at ${y} is under the chin`)
  // A face low in the picture: every style clears it, above or below.
  for (const preset of Object.keys(SUBTITLE_PRESETS)) for (const size of ['small', 'normal', 'large']) {
    const low = { top: 0.4, bottom: 0.8 }, at = subtitleY({ preset, size }, low), h = SUBTITLE_PRESETS[preset].size * ({ small: 0.8, normal: 1, large: 1.2 })[size] * (9 / 16) * 1.25
    assert.ok(at + h <= low.top || at - h >= low.bottom, `${preset}/${size} at ${at} is off the face`)
    assert.ok(at - h >= 0 && at + h <= 1, `${preset}/${size} stays in the picture`)
  }
  // The student's own height always wins, and no face means the style's own.
  assert.equal(subtitleY({ preset: 'box', y: 0.3 }, face), 0.3)
  assert.equal(subtitleY({ preset: 'box' }, null), 0.34)
})

test('size and height reach the preview layout and the finished video alike', () => {
  const face = { top: 0.16, bottom: 0.49 }
  const normal = captionLayout('안녕하세요', 1080, { preset: 'outline' }), large = captionLayout('안녕하세요', 1080, { preset: 'outline', size: 'large' })
  assert.ok(Math.abs(large.fontSize / normal.fontSize - 1.2) < 1e-6)
  assert.equal(captionLayout('안녕하세요', 1080, 'outline').fontSize, normal.fontSize)
  const ass = subtitleAss([{ start: 0, end: 1, text: '안녕하세요' }], 1080, 1920, { preset: 'box', y: 0.7 }, face)
  assert.match(ass, /\\pos\(540,1344\)/)
  const auto = subtitleAss([{ start: 0, end: 1, text: '안녕하세요' }], 1080, 1920, { preset: 'box' }, face)
  const placed = Number(/\\pos\(540,(\d+)\)/.exec(auto)[1]) / 1920
  assert.ok(placed > face.bottom, 'the finished video keeps the box subtitle under the chin too')
  // A name alone still works (older callers).
  assert.match(subtitleAss([{ start: 0, end: 1, text: '안녕' }], 1080, 1920, 'outline'), /\\pos\(540,1152\)/)
})

test('a saved edit keeps the scan and the subtitle changes, and refuses bad ones', () => {
  const original = { cuts: [], words: [], subtitles: [{ id: 'cue-0', start: 0, end: 2, text: '안녕' }], subtitleStyle: { preset: 'outline', burnIn: true } }
  const input = { cuts: [], subtitles: [{ start: 0, end: 2, text: '안녕' }], subtitleStyle: { preset: 'box', burnIn: true, size: 'large', y: 0.71234 },
    scan: { face: { top: 0.2, bottom: 0.5 }, away: [{ start: 3, end: 5 }, { start: 4, end: 6 }, { start: 8, end: 8.1 }, { start: 9, end: 99 }], extra: 'x' } }
  const saved = validateManifest(input, original, 10)
  assert.deepEqual(saved.subtitleStyle, { preset: 'box', burnIn: true, size: 'large', y: 0.712 })
  assert.deepEqual(saved.scan, { face: { top: 0.2, bottom: 0.5 }, camera: false, away: [{ start: 3, end: 5 }, { start: 9, end: 10 }], quiet: [] })
  assert.deepEqual(publicManifest(saved).scan, saved.scan)
  // An older tab that knows nothing of scans or heights leaves the saved scan alone and clears nothing else.
  const older = validateManifest({ cuts: [], subtitles: input.subtitles, subtitleStyle: { preset: 'outline', burnIn: true } }, saved, 10)
  assert.deepEqual(older.scan, saved.scan)
  assert.deepEqual(older.subtitleStyle, { preset: 'outline', burnIn: true })
  // normal size and an automatic height are simply absent.
  assert.deepEqual(validateManifest({ ...input, subtitleStyle: { preset: 'box', burnIn: false, size: 'normal', y: null } }, original, 10).subtitleStyle, { preset: 'box', burnIn: false })
  for (const bad of [{ size: 'huge' }, { y: 0.99 }, { y: 'top' }, { y: -1 }]) assert.throws(() => validateManifest({ ...input, subtitleStyle: { preset: 'box', burnIn: true, ...bad } }, original, 10))
  assert.equal(cleanScan(null, 10), undefined)
  assert.deepEqual(cleanScan({ face: { top: 0.9, bottom: 0.1 }, away: 'x', camera: true, quiet: [{ start: 1, end: 3 }] }, 10), { face: null, camera: true, away: [], quiet: [{ start: 1, end: 3 }] })
})

test('a 편집 틀 keeps its subtitle off the face, takes the student\'s height, and says where it drew', async () => {
  const { createCanvas } = await import('@napi-rs/canvas')
  const { setupCanvas } = await import('../src/creator-tools/frame-render.js')
  const { drawFrame, frameById, readyPlan } = await import('../../shared/infotext/index.mjs')
  setupCanvas()
  const canvas = createCanvas(270, 480), ctx = canvas.getContext('2d'), frame = frameById('a-neon-title') || (await import('../../shared/infotext/index.mjs')).FRAMES[0]
  const plan = extra => readyPlan({ subs: [{ s: 0, e: 5, t: '안녕하세요 여러분' }], ...extra }, 5, frame)
  const draw = (extra, face) => drawFrame(ctx, 270, 480, { frame, plan: plan(extra), t: 1, duration: 5, face }).subY
  const own = draw({}, null)
  assert.ok(Number.isFinite(own), 'the frame reports its subtitle height')
  // A face lying across that height pushes the subtitle under the chin.
  const face = { top: own - 0.2, bottom: own + 0.1 }
  assert.ok(draw({}, face) > face.bottom)
  // The student's own height wins over both.
  assert.equal(draw({ subY: 0.3 }, face), 0.3)
})

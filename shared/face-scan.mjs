// Reading a talking video: where the speaker's face is, and the moments they look away from the camera without
// speaking (reading the script between sentences). The page gathers the readings in the student's own browser
// (frontend/src/studio/lib/faceScan.js); this file only decides, so the server tests can check it.

const sorted = values => [...values].sort((a, b) => a - b)
const quantile = (values, p) => { const s = sorted(values); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0 }
const median = values => quantile(values, 0.5)
const round = v => Math.round(v * 1000) / 1000
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

// How loud each short stretch of the sound is (dB). pcm: one channel of samples between -1 and 1.
export function loudness(pcm, sampleRate, hop = 0.02) {
  const size = Math.max(1, Math.round(sampleRate * hop)), db = []
  for (let i = 0; i + size <= pcm.length; i += size) {
    let energy = 0
    for (let j = i; j < i + size; j++) energy += pcm[j] * pcm[j]
    db.push(10 * Math.log10(energy / size + 1e-10))
  }
  return { hop: size / sampleRate, db }
}

// When someone is speaking: the stretches louder than a level set between this recording's own quiet and its own
// speech. clear is false when the two cannot be told apart (music or noise all the way through).
export function speech(level) {
  const { hop, db } = level || {}
  if (!db?.length) return { clear: false, ranges: [] }
  const low = quantile(db, 0.1), high = quantile(db, 0.95)
  if (high - low < 15) return { clear: false, ranges: [] }
  const limit = low + 0.45 * (high - low)
  const runs = []
  db.forEach((value, i) => {
    if (value <= limit) return
    const start = i * hop, last = runs.at(-1)
    // The short dips inside a word (a closed consonant, a breath between syllables) are still speech.
    if (last && start - last.end < 0.25) last.end = start + hop
    else runs.push({ start, end: start + hop })
  })
  // A click or a knock is not a word.
  return { clear: true, ranges: runs.filter(r => r.end - r.start >= 0.08) }
}

// The speaker's forehead and chin as shares of the picture's height, wide enough to hold the face through its usual
// movement; null when too few of the pictures show a face.
export function faceBox(samples) {
  const seen = samples.filter(s => s.face)
  if (seen.length < 3 || seen.length < samples.length * 0.3) return null
  return { top: round(clamp(quantile(seen.map(s => s.top), 0.1), 0, 1)), bottom: round(clamp(quantile(seen.map(s => s.bottom), 0.9), 0, 1)) }
}

// samples: [{ t, face, top, bottom, down, side, blink, pitch, yaw }] in time order (see faceScan.js).
// level: loudness() of the same video.
//   face: { top, bottom } — the speaker's forehead and chin as shares of the picture's height, or null (no steady face)
//   camera: true when the speaker talks to the camera (so looking away means something)
//   away: [{ start, end }] — quiet moments spent looking away from where they look while speaking
//   quiet: [{ start, end }] — the other long silences (1.2 s or more by the sound itself), whatever the eyes do
// words: the transcript's timed words, when there is one. A loud stretch with no word in it (a hand through the
// hair, a cup put down) is not speech.
export function readScan({ samples = [], level = null, words = [], duration = 0 }) {
  const heard = speech(level)
  const said = words.filter(w => Number.isFinite(w?.start) && Number.isFinite(w?.end))
  const talk = { clear: heard.clear, ranges: said.length ? heard.ranges.filter(r => said.some(w => w.start < r.end && w.end > r.start)) : heard.ranges }
  const length = duration || samples.at(-1)?.t || 0
  const gaps = []
  let cursor = 0
  if (talk.clear) for (const r of [...talk.ranges, { start: length, end: length }]) { if (r.start - cursor >= 0.5) gaps.push({ start: cursor, end: r.start }); cursor = Math.max(cursor, r.end) }
  // A long silence keeps a breath on each side, as the server's own silence cuts do; what a look away already takes is left out.
  const silences = gaps.filter(g => g.end - g.start >= 1.2).map(g => ({ start: g.start + (g.start > 0 ? 0.15 : 0), end: g.end - (g.end < length ? 0.15 : 0) }))
  const quietBeside = away => silences.flatMap(q => {
    let pieces = [q]
    for (const a of away) pieces = pieces.flatMap(x => a.end <= x.start || a.start >= x.end ? [x] : [{ start: x.start, end: a.start }, { start: a.end, end: x.end }])
    return pieces.filter(x => x.end - x.start >= 0.3).map(x => ({ start: round(x.start), end: round(x.end) }))
  })
  const result = (face, camera, away) => ({ face, camera, away, quiet: quietBeside(away) })

  const seen = samples.filter(s => s.face)
  if (seen.length < 10 || seen.length < samples.length * 0.3) return result(null, false, [])
  const speaking = t => talk.ranges.some(r => t >= r.start - 0.05 && t <= r.end + 0.05)
  const spoken = samples.filter(s => speaking(s.t)), base = spoken.filter(s => s.face)
  const face = faceBox(base.length >= 15 ? base : seen)
  // Looking away is measured against the speaker's own habit, so it needs enough speech with the face in the picture.
  if (!talk.clear || base.length < 15 || base.length < spoken.length * 0.5) return result(face, false, [])

  const home = { pitch: median(base.map(s => s.pitch)), yaw: median(base.map(s => s.yaw)), down: median(base.map(s => s.down)), side: median(base.map(s => s.side)) }
  const turn = s => Math.hypot(s.pitch - home.pitch, s.yaw - home.yaw)
  // The head counts as turned away past twice its usual sway while speaking (never less than 6°, never more than 12°).
  const limit = clamp(2 * median(base.map(turn)), 6, 12)
  // Closed eyes read as "looking down", so the eyes are only trusted while open.
  const off = s => turn(s) > limit || (s.blink < 0.4 && (s.down - home.down > 0.2 || Math.abs(s.side - home.side) > 0.25))
  // Someone who looks elsewhere through most of their speech is not talking to the camera at all: nothing to find.
  if (base.filter(off).length > base.length * 0.4) return result(face, false, [])

  const step = median(samples.slice(1).map((s, i) => s.t - samples[i].t)) || 0.2
  const away = []
  for (const gap of gaps) {
    const inside = samples.filter(s => s.t >= gap.start && s.t <= gap.end)
    let run = null
    const runs = []
    for (const s of inside) {
      // A picture with no face found (the head turned too far) belongs to the look-away it falls in.
      const out = s.face ? off(s) : Boolean(run && s.t - run.end <= step * 1.5)
      if (!out) continue
      // Two looks away with a glance back in between, all in one silence, are one stretch of reading.
      if (run && s.t - run.end < 0.9) run.end = s.t
      else { run = { start: s.t, end: s.t }; runs.push(run) }
    }
    for (const r of runs) {
      // Never into the words on either side; a little room stays before the next word starts.
      const start = Math.max(r.start - step / 2, gap.start + (gap.start > 0 ? 0.1 : 0)), end = Math.min(r.end + step / 2, gap.end - (gap.end < length ? 0.12 : 0))
      if (end - start >= 0.5) away.push({ start: round(start), end: round(end) })
    }
  }
  return result(face, true, away)
}

// What a saved edit may carry of a scan (the page sends it; the server keeps only this shape).
export function cleanScan(raw, duration) {
  if (!raw || typeof raw !== 'object') return undefined
  const share = v => Number.isFinite(v) && v >= 0 && v <= 1
  const face = raw.face && share(raw.face.top) && share(raw.face.bottom) && raw.face.bottom - raw.face.top >= 0.02 ? { top: round(raw.face.top), bottom: round(raw.face.bottom) } : null
  const ranges = list => {
    let last = 0
    return (Array.isArray(list) ? list : []).slice(0, 300)
      .filter(r => r && Number.isFinite(r.start) && Number.isFinite(r.end))
      .map(r => ({ start: round(Math.max(0, r.start)), end: round(Math.min(duration, r.end)) }))
      .sort((a, b) => a.start - b.start)
      .filter(r => { const ok = r.start >= last && r.end - r.start >= 0.3; if (ok) last = r.end; return ok })
  }
  return { face, camera: raw.camera === true, away: ranges(raw.away), quiet: ranges(raw.quiet) }
}

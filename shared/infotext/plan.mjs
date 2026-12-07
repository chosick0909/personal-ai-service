// What a frame needs besides its drawing code: the subtitles cut to its rhythm, and its other words (title, first
// screen, cards, closing) placed on the finished video. Everything is kept in the original video's time, like the
// editor's subtitles, and moved onto the finished video through the clips only when it is drawn.
import { Core } from './core.mjs'
import { captionWords, wordBoundaries } from '../subtitle-layout.mjs'

// Marks in a subtitle: [ ] { } < > emphasis and | line break; ' // ' starts a small note under the line; ' ++ '
// starts the tail, the words said right after a big emphasised word, which a frame that has one draws small beside it.
const NOTE = ' // ', TAIL = ' ++ '
// The words said: the tail is speech too, the note is not.
export const plainText = text => Core.plain(String(text ?? '').split(NOTE)[0].split(TAIL).join(' ')).replace(/\s+/g, ' ').trim()
export const splitNote = text => {
  const [body, ...rest] = String(text ?? '').split(NOTE), note = rest.join(NOTE).trim()
  const [t, ...after] = body.split(TAIL), tail = after.join(' ').trim()
  return { t: t.trim(), ...(tail ? { tail } : {}), ...(note ? { note } : {}) }
}
export const withNote = (t, note, tail = '') => `${t}${tail ? `${TAIL}${tail}` : ''}${note ? `${NOTE}${note}` : ''}`
const same = (a, b) => plainText(a).replace(/\s/g, '') === plainText(b).replace(/\s/g, '')
const round = v => Math.round(v * 100) / 100

// ---------- clips: original time ↔ finished time ----------
export function timeline(clips) {
  let offset = 0
  return (clips || []).map(c => { const row = { start: c.start, end: c.end, offset }; offset += c.end - c.start; return row })
}
export const lengthOf = rows => rows.length ? rows.at(-1).offset + rows.at(-1).end - rows.at(-1).start : 0
// A moment that was cut away lands where the video picks up again after it.
export function toOutput(rows, t) {
  for (const r of rows) if (t >= r.start && t < r.end) return r.offset + t - r.start
  let next = null
  for (const r of rows) if (r.start >= t && (!next || r.start < next.start)) next = r
  return next ? next.offset : lengthOf(rows)
}
// end: the moment closes a span, so on a join between two clips it belongs to the clip before.
export function toSource(rows, t, { end = false } = {}) {
  if (!rows.length) return 0
  const r = rows.find(r => end ? t <= r.offset + r.end - r.start : t < r.offset + r.end - r.start) || rows.at(-1)
  return Math.min(r.end, Math.max(r.start, r.start + t - r.offset))
}

// ---------- subtitles cut to a frame's rhythm ----------
// Each frame says how many characters and words one subtitle holds (frame.chunk). The spoken subtitles are joined back
// into sentences and cut again to that size, on the word times the transcript gave. Subtitles in a part that was cut
// away stay as they are. Emphasis marks from an earlier frame are dropped: they were written for other line breaks.
export function rechunk(cues, timedWords, clips, chunk) {
  const rows = timeline(clips)
  const clipOf = cue => { const mid = (cue.start + cue.end) / 2; return rows.findIndex(r => mid >= r.start && mid < r.end) }
  const out = []
  let seg = null
  const flush = () => {
    if (!seg) return
    for (const c of Core.chunk([seg.g], chunk)) out.push({ start: c.s, end: c.e, text: c.t })
    seg = null
  }
  for (const cue of [...cues].sort((a, b) => a.start - b.start)) {
    const clip = clipOf(cue), text = plainText(cue.text)
    if (clip < 0 || !text) { flush(); out.push({ start: cue.start, end: cue.end, text: cue.text }); continue }
    const tokens = captionWords(text), at = new Map(wordBoundaries({ ...cue, text }, timedWords).map(b => [b.after, b.at]))
    const full = tokens.join('').length || 1
    let seen = 0, last = cue.start
    const words = tokens.map((w, i) => {
      const s = i === 0 ? cue.start : Math.max(last, at.get(i) ?? cue.start + (cue.end - cue.start) * seen / full)
      seen += w.length; last = s
      return { w, s }
    })
    words.forEach((w, i) => { w.e = words[i + 1]?.s ?? cue.end })
    const joins = seg && seg.clip === clip && cue.start - seg.g.end <= 0.35 && !/[.?!…]$/.test(seg.g.text)
    if (!joins) flush()
    if (!seg) seg = { clip, g: { start: cue.start, end: cue.end, text, words } }
    else { seg.g.end = cue.end; seg.g.text += ` ${text}`; seg.g.words.push(...words) }
  }
  flush()
  return tidy(out)
}
// In order, never overlapping, each with an id of its own.
function tidy(list) {
  const sorted = list.filter(c => c.text && c.end > c.start).sort((a, b) => a.start - b.start)
  const out = []
  sorted.forEach((c, i) => {
    const start = round(Math.max(c.start, out.at(-1)?.end ?? 0)), next = sorted[i + 1]
    const end = round(next ? Math.min(c.end, Math.max(next.start, start + 0.1)) : c.end)
    if (end - start >= 0.08) out.push({ id: `cue-${out.length}`, start, end, text: c.text })
  })
  return out
}

// ---------- the frame's other words ----------
const SLUG = /^[A-Za-z0-9-]{1,24}$/
const COLOR = /^#[0-9a-fA-F]{3,8}$/
const str = max => v => typeof v === 'string' && v.trim() ? v.normalize('NFC').replace(/[\r\n]+/g, ' ').trim().slice(0, max) : undefined
const slug = v => typeof v === 'string' && SLUG.test(v) ? v : undefined
const time = duration => v => Number.isFinite(v) && v >= 0 ? round(Math.min(v, duration)) : undefined
const ratio = v => Number.isFinite(v) && v >= 0 && v <= 1 ? v : undefined
const flag = v => typeof v === 'boolean' ? v : undefined
const pick = (raw, spec) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const o = {}
  for (const [k, read] of Object.entries(spec)) { const v = read(raw[k]); if (v !== undefined) o[k] = v }
  return Object.keys(o).length ? o : null
}
// What a plan may hold, whoever wrote it (훅ai or the student): known keys only, short strings, times inside the video.
// Times are the original video's. Anything else is dropped rather than refused, so an older page never blocks a save.
export function cleanDecor(raw, duration) {
  const t = time(duration), out = {}
  const box = v => pick(v, { x: ratio, y: ratio, w: ratio, h: ratio }) ?? undefined
  const title = pick(raw?.title, { top: str(60), main: str(80), tag: str(30), s: t, e: t, s2: t, e2: t })
  if (title && (title.main || title.top)) out.title = title
  const hook = pick(raw?.hook, { text: str(80), sub: str(80), kind: slug, user: str(40), s: t, e: t, y: ratio })
  if (hook?.text) out.hook = hook
  const sections = (Array.isArray(raw?.sections) ? raw.sections : []).slice(0, 30).map(x => pick(x, { s: t, e: t, t: str(60) })).filter(x => x?.t && x.e > x.s)
  if (sections.length) out.sections = sections
  const cards = (Array.isArray(raw?.cards) ? raw.cards : []).slice(0, 40)
    .map(x => pick(x, { s: t, e: t, kind: slug, layout: slug, big: str(24), text: str(80), need: str(100), big2: str(24), need2: str(100), left: str(100), right: str(100),
      label: str(30), status: str(30), theme: slug, blur: flag, count: flag, box }))
    .filter(x => x && x.e > x.s && (x.big || x.text || x.need || x.left || x.right)).sort((a, b) => a.s - b.s)
  if (cards.length) out.cards = cards
  const cta = pick(raw?.cta, { kind: v => ['follow', 'comment', 'end'].includes(v) ? v : undefined, keyword: str(24), handle: str(40), text: str(100), sub: str(80),
    bg: v => typeof v === 'string' && COLOR.test(v) ? v : undefined, s: t, y: ratio })
  if (cta?.kind) out.cta = cta
  const mode = slug(raw?.mode), theme = slug(raw?.theme), subY = ratio(raw?.subY), caption = typeof raw?.caption === 'string' ? raw.caption.normalize('NFC').trim().slice(0, 2200) : ''
  if (mode) out.mode = mode
  if (theme) out.theme = theme
  if (subY !== undefined && subY >= 0.05 && subY <= 0.95) out.subY = subY
  if (caption) out.caption = caption
  const labels = (Array.isArray(raw?.labels) ? raw.labels : []).slice(0, 2).map(str(24)).filter(Boolean)
  if (labels.length) out.labels = labels
  return out
}

const drawn = card => Boolean(card.big || card.text || card.left || card.right)
// Where 훅ai thought a screenshot or photo would help ({s, e, need}, original time): shown to the student as a list.
export const pictureNotes = decor => (decor?.cards || []).filter(c => c.need && !drawn(c)).map(({ s, e, need }) => ({ s, e, need }))

// The plan as a frame reads it: every time on the finished video. cues: the subtitles already moved there
// ({start, end, text}); decor: the frame's other words in original time. A piece whose whole span was cut away is dropped.
export function planOnVideo(decor, cues, clips) {
  const rows = timeline(clips), total = lengthOf(rows)
  const span = (x, keys = [['s', 'e']]) => {
    const o = { ...x }
    for (const [s, e] of keys) {
      if (Number.isFinite(x[s])) o[s] = round(toOutput(rows, x[s]))
      if (Number.isFinite(x[e])) o[e] = round(toOutput(rows, x[e]))
      if (Number.isFinite(o[s]) && Number.isFinite(o[e]) && o[e] - o[s] < 0.05) { delete o[s]; delete o[e]; if (s === 's') return null }
    }
    return o
  }
  const d = decor || {}, plan = { ...d }
  for (const k of ['title', 'hook']) { if (!d[k]) continue; const o = span(d[k], [['s', 'e'], ['s2', 'e2']]); if (o) plan[k] = o; else delete plan[k] }
  if (d.sections) plan.sections = d.sections.map(x => span(x)).filter(Boolean)
  // A card that waits for a picture the student has not given has nothing to show: it stays in the plan as a note
  // to them (pictureNotes) and is left off the video.
  if (d.cards) plan.cards = d.cards.filter(drawn).map(x => span(x)).filter(Boolean)
  if (d.cta) {
    const s = Number.isFinite(d.cta.s) ? round(toOutput(rows, d.cta.s)) : undefined
    // A closing whose moment was cut off the end has nowhere to show.
    if (s !== undefined && s >= total - 0.05) delete plan.cta; else plan.cta = { ...d.cta, ...(s !== undefined ? { s } : {}) }
  }
  plan.subs = (cues || []).map(c => ({ s: round(c.start), e: round(c.end), ...splitNote(c.text) }))
  return plan
}

// ---------- 훅ai's writing, checked ----------
// lines: the kept subtitles as 훅ai saw them ({i, id, s, e, t} on the finished video). written: what came back.
// Emphasis is taken only where the words are still the student's own; times move back to the original video.
export function applyWriting({ cues, lines, written, clips, duration }) {
  const rows = timeline(clips), byIndex = new Map(lines.map(l => [l.i, l]))
  const marked = new Map()
  for (const m of Array.isArray(written?.marks) ? written.marks : []) {
    const line = byIndex.get(m?.i)
    if (!line || typeof m.t !== 'string') continue
    const keep = same(m.t, line.t)
    const note = typeof m.note === 'string' ? m.note.replace(/\s+/g, ' ').trim().slice(0, 40) : ''
    if (keep || note) marked.set(line.id, withNote(keep ? m.t.replace(/\s+/g, ' ').trim() : line.t, note))
  }
  const subtitles = cues.map(c => marked.has(c.id) ? { ...c, text: marked.get(c.id) } : c)
  const back = (x, keys) => { if (!x || typeof x !== 'object') return x; const o = { ...x }; for (const [k, end] of keys) if (Number.isFinite(o[k]) && o[k] > 0) o[k] = toSource(rows, o[k], { end }); else delete o[k]; return o }
  const some = x => x && Object.values(x).some(v => typeof v === 'string' && v.trim())
  const w = written || {}
  const title = some(w.title) ? back(w.title, [['e', true], ['s2', false], ['e2', true]]) : null
  if (title) title.s = Number.isFinite(w.title.s) ? toSource(rows, Math.max(0, w.title.s)) : 0
  const hook = w.hook?.text?.trim() ? back(w.hook, [['e', true]]) : null
  if (hook) hook.s = Number.isFinite(w.hook.s) ? toSource(rows, Math.max(0, w.hook.s)) : 0
  const spans = list => (Array.isArray(list) ? list : []).filter(x => Number.isFinite(x?.s) && Number.isFinite(x?.e) && x.e > x.s)
    .map(x => ({ ...x, s: toSource(rows, Math.max(0, x.s)), e: toSource(rows, x.e, { end: true }) }))
  const cta = ['follow', 'comment', 'end'].includes(w.cta?.kind) ? { ...w.cta, s: toSource(rows, Math.min(Math.max(0, Number(w.cta.s) || 0), Math.max(0, lengthOf(rows) - 0.5))) } : null
  const decor = cleanDecor({ ...(title ? { title } : {}), ...(hook ? { hook } : {}), sections: spans(w.sections), cards: spans(w.cards), ...(cta ? { cta } : {}),
    mode: w.extras?.mode, theme: w.extras?.theme, labels: w.extras?.labels, caption: w.caption }, duration)
  return { subtitles, decor }
}

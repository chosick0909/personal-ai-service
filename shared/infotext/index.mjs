// 편집 틀 (infotext frames): 110 ways to put the title, subtitles, emphasis, cards and closing on a talking video.
// The drawing code comes from the infotext studio kits (see tools/infotext/build.mjs); this file is the one door to it
// for the page preview and the server render, so both draw the same picture.
import { Core } from './core.mjs'
import { R } from './tools.mjs'
import { STYLES, GEN_GROUPS } from './styles.mjs'
import { env } from './env.mjs'

export { Core, env }
export const FRAMES = STYLES
export const frameById = id => STYLES.find(s => s.id === id) || null
// The 16 hand-drawn frames (A~P) are the first tab; the 92 value-only frames come grouped by field.
export const groupOf = frame => GEN_GROUPS[frame.group] ? frame.group : 'base'
export const GROUPS = [['base', '기본'], ...Object.entries(GEN_GROUPS)].filter(([id]) => STYLES.some(s => groupOf(s) === id))
// 뷰티01 '하단 얇은 흰 자막' / A '형광 2단 제목'
export const frameLabel = frame => String(frame.handle || '').replace(/^·\s*/, '')

export * from './plan.mjs'

// ---------- which closing a frame can show ----------
// The frames were drawn for accounts that each end one way (most ask for a comment with a keyword), and several write
// the kit's stand-in words when a piece is missing. Nothing in a frame says which closings it draws, so it is asked:
// the frame draws a closing on a scratch canvas and the words it writes are read back.
const MARK = { keyword: 'QKW', handle: 'qhd', text: 'QTX', sub: 'QSB' }
const KINDS = ['follow', 'comment', 'end']
function wordsDrawn(frame, cta) {
  const canvas = env.canvas(); canvas.width = 270; canvas.height = 480
  const real = canvas.getContext('2d'), words = new Set()
  const ctx = new Proxy(real, {
    get(target, key) {
      const value = target[key]
      if (key === 'fillText') return (text, ...rest) => { words.add(String(text)); return value.call(target, text, ...rest) }
      return typeof value === 'function' ? value.bind(target) : value
    },
    set(target, key, value) { target[key] = value; return true },
  })
  try { drawFrame(ctx, 270, 480, { frame, plan: { subs: [], ...(cta ? { cta: { ...cta, s: 6 } } : {}) }, t: 9.5, duration: 12 }) } catch { /* a frame that cannot draw it shows nothing */ }
  return words
}
const closings = new Map()
function closingWords(frame, cta) {
  const key = `${frame.id}|${cta ? JSON.stringify([cta.kind, cta.keyword || '', cta.handle || '', cta.text || '', cta.sub || '']) : ''}`
  if (!closings.has(key)) {
    const all = wordsDrawn(frame, cta)
    closings.set(key, cta ? [...all].filter(w => !closingWords(frame, null).includes(w)) : [...all])
  }
  return closings.get(key)
}
const has = (words, mark) => words.some(w => w.toLowerCase().includes(mark.toLowerCase()))
// The closings this frame draws: a frame that draws the same thing whatever the kind draws one closing only, the
// one whose piece it shows (a keyword: a comment; an account name: a follow).
const kindsOf = new Map()
export function closingKinds(frame) {
  if (!kindsOf.has(frame.id)) {
    const drawn = Object.fromEntries(KINDS.map(kind => [kind, closingWords(frame, { kind, keyword: MARK.keyword, handle: MARK.handle })]))
    const full = Object.fromEntries(KINDS.map(kind => [kind, closingWords(frame, { kind, ...MARK })]))
    kindsOf.set(frame.id, KINDS.filter(kind => {
      if (!full[kind].length) return false
      const same = KINDS.filter(k => k !== kind && drawn[k].join('|') === drawn[kind].join('|'))
      if (!same.length) return true
      const group = [kind, ...same]
      if (has(drawn[kind], MARK.keyword)) return kind === 'comment' || !group.includes('comment')
      if (has(drawn[kind], MARK.handle)) return kind === 'follow' || !group.includes('follow')
      return true
    }))
  }
  return kindsOf.get(frame.id)
}
// Whether this closing shows on this frame, and if not, what it lacks: 'kind' (the frame does not draw that closing),
// 'keyword' or 'handle' (the frame would write a stand-in word where that piece goes).
export function closingOn(frame, cta) {
  if (!cta?.kind) return { shown: false, lacks: null }
  if (!closingKinds(frame).includes(cta.kind)) return { shown: false, lacks: 'kind' }
  if (cta.kind === 'comment' && !cta.keyword) return { shown: false, lacks: 'keyword' }
  const mine = closingWords(frame, cta)
  for (const piece of ['keyword', 'handle']) {
    if (cta[piece]) continue
    const filled = closingWords(frame, { ...cta, [piece]: MARK[piece] })
    if (has(filled, MARK[piece]) && mine.some(w => !filled.includes(w))) return { shown: false, lacks: piece }
  }
  return { shown: true, lacks: null }
}

// The plan as the frames read it: times in seconds of the finished video, a closing with no start begins 4 s before the
// end. With the frame given, a closing that frame cannot show is left out.
export function readyPlan(plan, duration, frame = null) {
  const p = JSON.parse(JSON.stringify(plan || {}))
  if (!Array.isArray(p.subs)) p.subs = []
  if (frame && p.cta && !closingOn(frame, p.cta).shown) delete p.cta
  if (p.cta && p.cta.kind && !Number.isFinite(p.cta.s)) p.cta.s = Math.max(0, (duration || 30) - 4)
  for (const k of ['title', 'hook', 'cta']) if (p[k]) for (const f of ['s', 'e']) if (p[k][f] === '' || p[k][f] === null) delete p[k][f]
  return p
}

// One picture of the finished video at t. video: something drawImage accepts that also says videoWidth/videoHeight
// (a <video>, or a canvas holding the frame); null draws the kit's grey stand-in.
// Returns what the frame did that the page needs to know: subY, the height it put the subtitle at (absent when the
// frame draws no subtitle at t, or places it without asking).
export function drawFrame(ctx, W, H, { frame, plan, t, duration, video = null, faceY = 0.4, face = null, safe = false }) {
  ctx.save()
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H)
  const seen = {}
  const c = { ctx, W, H, t, dur: duration, p: plan, R, video, faceY, face, seen }
  try { frame.draw(c) } finally { if (safe) R.safe(c); ctx.restore() }
  return seen
}
// The kit decides the subtitle's height in one place (R.subY); the answer is noted here so the page can show it.
const kitSubY = R.subY
R.subY = (c, d) => { const y = kitSubY(c, d); if (c.seen) c.seen.subY = y; return y }

// What a hand may change in a video edited on the Mac (pages/EditDesk.jsx): the colour's code, the emphasis marks in a
// subtitle line, where a line is split, and which sentences of the original stay.
export const round = v => Math.round(v * 100) / 100

// ----- colour: hue / saturation / brightness <-> #RRGGBB -----
export function hsvToHex(h, s, v) {
  const f = n => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)) }
  return '#' + [f(5), f(3), f(1)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('').toUpperCase()
}
export function hexToHsv(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return null
  const [r, g, b] = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255), max = Math.max(r, g, b), d = max - Math.min(r, g, b)
  const h = d === 0 ? 0 : max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4)
  return { h: (h + 360) % 360, s: max === 0 ? 0 : d / max, v: max }
}

// ----- emphasis: [낱말] in a subtitle line -----
// Which letters are inside brackets, so one word can be switched without disturbing the rest.
export function wordsOf(line) {
  // depth: how many brackets a letter is inside ([[낱말]] is a stronger mark than [낱말]); glue: the depth of the space before
  // a word, so words marked together ([절대 하지]) stay one mark and words marked apart ([절대] [하지]) stay apart.
  const out = []; let depth = 0, word = null, glue = 0
  for (const ch of String(line || '')) {
    if (ch === '[') { depth++; continue }
    if (ch === ']') { depth = Math.max(0, depth - 1); continue }
    if (/\s/.test(ch)) { if (word) glue = depth; word = null; continue }
    if (!word) { word = { text: '', marks: [], glue }; out.push(word); glue = 0 }
    word.text += ch; word.marks.push(depth)
  }
  return out.map(w => ({ ...w, strong: w.marks.some(Boolean) }))
}
export function lineOf(words) {
  const flat = []
  words.forEach((w, i) => { if (i) flat.push([' ', Math.min(w.glue || 0, words[i - 1].marks.at(-1) || 0, w.marks[0] || 0)]); [...w.text].forEach((ch, k) => flat.push([ch, w.marks[k] || 0])) })
  let s = '', open = 0
  for (const [ch, d] of flat) { s += d > open ? '['.repeat(d - open) : ']'.repeat(open - d); open = d; s += ch }
  return s + ']'.repeat(open)
}
export const flipWord = (line, i) => lineOf(wordsOf(line).map((w, k) => k === i ? { ...w, glue: 0, marks: w.marks.map(() => w.strong ? 0 : 1) } : k === i + 1 ? { ...w, glue: 0 } : w))
export function splitLine(cue, k, id) {
  const words = wordsOf(cue.text), left = words.slice(0, k), right = words.slice(k)
  if (!left.length || !right.length) return [cue]
  const count = list => list.reduce((n, w) => n + w.text.length, 0), mid = round(cue.s + (cue.e - cue.s) * count(left) / count(words))
  return [{ ...cue, e: mid, text: lineOf(left) }, { id, s: mid, e: cue.e, text: lineOf(right) }]
}
// Kept stretches of the original with one sentence taken out or put back.
export const without = (spans, a, b) => spans.flatMap(([s, e]) => e <= a || s >= b ? [[s, e]] : [[s, Math.min(e, a)], [Math.max(s, b), e]].filter(([x, y]) => y - x >= 0.1)).map(([s, e]) => [round(s), round(e)])
export const withBack = (spans, a, b) => { const out = []; for (const [s, e] of [...spans, [a, b]].sort((x, y) => x[0] - y[0])) { if (out.length && s <= out.at(-1)[1] + 0.01) out.at(-1)[1] = Math.max(out.at(-1)[1], e); else out.push([s, e]) } return out.map(([s, e]) => [round(s), round(e)]) }
export const keptShare = (spans, a, b) => spans.reduce((n, [s, e]) => n + Math.max(0, Math.min(e, b) - Math.max(s, a)), 0) / Math.max(0.01, b - a)

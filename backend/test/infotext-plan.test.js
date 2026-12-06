import test from 'node:test'
import assert from 'node:assert/strict'
import { FRAMES, GROUPS, groupOf, frameById, rechunk, planOnVideo, applyWriting, cleanDecor, timeline, toOutput, toSource, plainText, pictureNotes } from '../../shared/infotext/index.mjs'

test('편집 틀: 108 frames in 9 tabs, each with a drawing function and a subtitle size', () => {
  assert.equal(FRAMES.length, 108)
  assert.deepEqual(GROUPS.map(([id]) => [id, FRAMES.filter(f => groupOf(f) === id).length]), [['base', 16], ['beauty', 24], ['skin', 12], ['hair', 16], ['living', 15], ['couple', 14], ['aimkt', 5], ['fashion', 4], ['edit', 2]])
  assert.equal(new Set(FRAMES.map(f => f.id)).size, 108)
  for (const f of FRAMES) assert.ok(typeof f.draw === 'function' && f.chunk?.maxChars > 0, f.id)
  assert.equal(frameById('beauty01').name, '뷰티01')
})

const words = [['안녕하세요', 0, 0.8], ['오늘은', 0.9, 1.3], ['인스타를', 1.3, 1.9], ['시작하는', 1.9, 2.5], ['법을', 2.5, 2.9], ['알려드릴게요.', 2.9, 3.8], ['첫', 5, 5.2], ['번째는', 5.2, 5.7], ['주제예요.', 5.7, 6.5]].map(([word, start, end]) => ({ word, start, end }))
const cues = [{ id: 'cue-0', start: 0, end: 1.9, text: '안녕하세요 오늘은 인스타를' }, { id: 'cue-1', start: 1.9, end: 3.8, text: '시작하는 법을 알려드릴게요.' }, { id: 'cue-2', start: 5, end: 6.5, text: '첫 번째는 주제예요.' }]
const whole = [{ id: 'c', start: 0, end: 7 }]

test('a frame cuts the subtitles to its own size on the word times, and never changes what was said', () => {
  const small = rechunk(cues, words, whole, { maxChars: 6, maxWords: 2 })
  assert.equal(small.map(c => plainText(c.text)).join(' ').replace(/[.\s]/g, ''), cues.map(c => c.text).join('').replace(/[.\s]/g, ''))
  assert.ok(small.length > cues.length)
  assert.ok(small.every((c, i) => c.end > c.start && (!i || c.start >= small[i - 1].end)), 'in order, no overlap')
  assert.equal(small.find(c => c.text.startsWith('인스타를')).start, 1.3, 'starts on the word, not on a guess')
  assert.ok(small.some(c => c.text === '첫 번째는'), "'첫 번째' is never split")
  const large = rechunk(cues, words, whole, { maxChars: 16, maxWords: 5 })
  assert.ok(large.length < small.length)
  assert.ok(large.some(c => c.start < 1.9 && c.end > 1.9), 'two short subtitles of one sentence join')
  // A sentence that was cut away keeps its subtitle untouched, marks included.
  const cut = rechunk([{ ...cues[0], text: '안녕하세요 [오늘은] 인스타를' }, cues[2]], words, [{ id: 'c', start: 4, end: 7 }], { maxChars: 6, maxWords: 2 })
  assert.equal(cut[0].text, '안녕하세요 [오늘은] 인스타를')
})

test('times follow the clips: original ↔ finished, and what was cut away is dropped', () => {
  const clips = [{ start: 0, end: 2 }, { start: 5, end: 7 }], rows = timeline(clips)
  assert.equal(toOutput(rows, 1), 1); assert.equal(toOutput(rows, 5.5), 2.5); assert.equal(toOutput(rows, 3), 2); assert.equal(toOutput(rows, 9), 4)
  assert.equal(toSource(rows, 2.5), 5.5); assert.equal(toSource(rows, 2), 5); assert.equal(toSource(rows, 2, { end: true }), 2)
  const plan = planOnVideo({ title: { main: '제목', s: 0, e: 6 }, cards: [{ s: 2.5, e: 4, big: '3배' }, { s: 5.5, e: 6.5, text: '화면' }], cta: { kind: 'follow', s: 6 }, caption: '캡션' },
    [{ start: 0, end: 1, text: '안녕 [하세요] // 보조' }], clips)
  assert.deepEqual(plan.title, { main: '제목', s: 0, e: 3 })
  assert.deepEqual(plan.cards, [{ s: 2.5, e: 3.5, text: '화면' }])
  assert.deepEqual(plan.cta, { kind: 'follow', s: 3 })
  assert.deepEqual(plan.subs, [{ s: 0, e: 1, t: '안녕 [하세요]', note: '보조' }])
  assert.equal(planOnVideo({ cta: { kind: 'follow', s: 8 } }, [], clips).cta, undefined)
})

test("훅ai's writing is kept only where the words are still the student's; unknown keys and bad values are dropped", () => {
  const clips = [{ start: 0, end: 2 }, { start: 5, end: 7 }]
  const mine = [{ id: 'cue-0', start: 0, end: 1.9, text: '안녕하세요 오늘은' }, { id: 'cue-1', start: 5, end: 6.5, text: '첫 번째는 주제예요' }]
  const lines = [{ i: 0, id: 'cue-0', s: 0, e: 1.9, t: '안녕하세요 오늘은' }, { i: 1, id: 'cue-1', s: 2, e: 3.5, t: '첫 번째는 주제예요' }]
  const { subtitles, decor } = applyWriting({ cues: mine, lines, clips, duration: 7, written: {
    marks: [{ i: 0, t: '안녕하세요 [오늘은]', note: '' }, { i: 1, t: '첫 번째는 대박 주제예요', note: '(진짜)' }, { i: 9, t: '없는 줄', note: '' }],
    title: { top: '', main: '인스타 [시작]', tag: '', s: 0, e: 2.5 }, hook: { text: '', sub: '', kind: '', s: 0, e: 0 }, sections: [],
    cards: [{ s: 2.2, e: 3.2, kind: '', layout: 'split', big: '', text: '', need: '프로필 화면', left: '', right: '', label: '', status: '', theme: '' }, { s: 1, e: 1, kind: '', layout: '', big: 'x', text: '', need: '' }],
    cta: { kind: 'comment', keyword: '가이드', handle: '', text: '', sub: '', s: 3.2 }, extras: { mode: '', labels: [], theme: '' }, caption: '캡션 글' } })
  assert.equal(subtitles[0].text, '안녕하세요 [오늘은]')
  assert.equal(subtitles[1].text, '첫 번째는 주제예요 // (진짜)', 'changed words are refused, the note stays')
  assert.deepEqual(decor.title, { main: '인스타 [시작]', s: 0, e: 5.5 })
  assert.equal(decor.hook, undefined)
  assert.deepEqual(decor.cards, [{ s: 5.2, e: 6.2, layout: 'split', need: '프로필 화면' }])
  assert.deepEqual(decor.cta, { kind: 'comment', keyword: '가이드', s: 6.2 })
  assert.equal(decor.caption, '캡션 글')
  assert.deepEqual(cleanDecor({ title: { main: 'a', evil: 1, s: -3 }, cta: { kind: 'hack' }, subY: 4, cards: 'x', hook: { sub: '글자 없는 훅' } }, 10), { title: { main: 'a' } })
})

test('a card that waits for a picture is a note to the student, not a box on the video', () => {
  const decor = cleanDecor({ cards: [{ s: 1, e: 2, big: '8개월', text: '월 1억까지' }, { s: 3, e: 4, need: '정산 화면 캡처' }, { s: 5, e: 6, need: '비교 사진', left: '전', right: '후' }] }, 10)
  const plan = planOnVideo(decor, [], [{ id: 'a', start: 0, end: 10 }])
  assert.deepEqual(plan.cards.map(c => c.big || c.left), ['8개월', '전'])
  assert.deepEqual(pictureNotes(decor), [{ s: 3, e: 4, need: '정산 화면 캡처' }])
})

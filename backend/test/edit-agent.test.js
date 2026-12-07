import test from 'node:test'
import assert from 'node:assert/strict'
import { openEdit, settleWords, removeRanges, restoreRanges, spoken, writePlan, markSubs, planNow, planWarnings, snapshot, converse, manifestFrom, agentPrompt, TOOLS } from '../src/creator-tools/studio/edit-agent.js'
import { plainText } from '../../shared/infotext/index.mjs'

// A 20-second video: a first take (0~4 s), the same sentence said again (5~9 s), then the rest.
const said = [['안녕하세요', 0.5], ['오늘은', 1.3], ['클로드', 2.0], ['이야기예요', 2.8], ['안녕하세요', 5.2], ['오늘은', 6.0], ['클로드', 6.7], ['이야기를', 7.4], ['할게요', 8.2],
  ['무려', 10.0], ['13가지나', 10.6], ['있어요', 11.5], ['댓글에', 14.0], ['가이드', 14.8], ['남겨주세요', 15.6]]
const words = said.map(([word, start], i) => ({ word, start, end: Math.min(start + 0.6, (said[i + 1]?.[1] ?? 20) - 0.05) }))
const manifest = () => ({ words, cuts: [], subtitles: [{ id: 'cue-0', start: 0.5, end: 3.4, text: '안녕하세요 오늘은 클로드 이야기예요' }, { id: 'cue-1', start: 5.2, end: 8.8, text: '안녕하세요 오늘은 클로드 이야기를 할게요' },
  { id: 'cue-2', start: 10, end: 12.1, text: '무려 13가지나 있어요' }, { id: 'cue-3', start: 14, end: 16.2, text: '댓글에 가이드 남겨주세요' }], subtitleStyle: { preset: 'outline', burnIn: true } })

test('a part taken out moves everything after it earlier, and comes back where it was', () => {
  const edit = openEdit(manifest(), 20)
  assert.equal(removeRanges(edit, [{ start: 0, end: 5 }]), true)
  assert.deepEqual(edit.clips.map(c => [c.start, c.end]), [[5, 20]])
  assert.equal(spoken(edit)[0].w, '안녕하세요')
  assert.equal(spoken(edit)[0].s, 0.2)
  assert.equal(removeRanges(edit, [{ start: 0, end: 20 }]), false, 'the whole video cannot go')
  restoreRanges(edit, [{ start: 0, end: 5 }])
  assert.deepEqual(edit.clips.map(c => [c.start, c.end]), [[0, 20]])
})

test('a plan written on the finished video is kept on the original and read back the same', () => {
  const edit = openEdit(manifest(), 20)
  removeRanges(edit, [{ start: 0, end: 5 }])
  const result = writePlan(edit, { frame: 'a-neon-title', title: { top: '크리에이터는 꼭 알아야 할', main: '클로드 기능', e: 3.8 },
    subs: [{ s: 0.2, e: 1.0, t: '안녕하세요' }, { s: 1.0, e: 2.4, t: '오늘은 [클로드]' }, { s: 2.4, e: 3.8, t: '이야기를 할게요' }, { s: 5.0, e: 7.1, t: '무려 {13가지나}', tail: '있어요' },
      { s: 9.0, e: 11.2, t: '댓글에 [가이드] 남겨주세요', note: '(무료)' }], cta: { kind: 'comment', keyword: '가이드', s: 9.8 } })
  assert.equal(result.ok, true)
  assert.equal(edit.frame, 'a-neon-title')
  // The first take's subtitle is still there for when the part is put back; the rest are the new ones, on the original's time.
  assert.equal(plainText(edit.subtitles[0].text), '안녕하세요 오늘은 클로드 이야기예요')
  assert.equal(edit.subtitles[1].start, 5.2)
  assert.equal(edit.decor.title.s, 5)
  assert.equal(edit.decor.title.e, 8.8)
  assert.equal(edit.decor.cta.s, 14.8)
  const plan = planNow(edit)
  assert.deepEqual(plan.subs.map(s => s.t), ['안녕하세요', '오늘은 [클로드]', '이야기를 할게요', '무려 {13가지나}', '댓글에 [가이드] 남겨주세요'])
  assert.equal(plan.subs[3].tail, '있어요')
  assert.equal(plan.subs[4].note, '(무료)')
  assert.equal(plan.title.e, 3.8)
  assert.equal(plan.cta.s, 9.8)
  assert.ok(!planWarnings(edit).some(w => w.includes('대본과 다르다')), 'the words shown are the words said')
  // Only the keys given change.
  writePlan(edit, { title: { top: '딱 하루만에 끝내는', main: '클로드 세팅', e: 3.8 }, cta: null })
  assert.equal(edit.decor.title.main, '클로드 세팅')
  assert.equal(edit.decor.cta, undefined)
  assert.equal(planNow(edit).subs.length, 5)
  markSubs(edit, [{ i: 0, t: '[안녕하세요]' }])
  assert.equal(planNow(edit).subs[0].t, '[안녕하세요]')
  const saved = manifestFrom(edit, manifest(), 20)
  assert.equal(saved.infotext.frame, 'a-neon-title')
  assert.equal(saved.clips.length, 1)
})

test('a word the transcript starts inside a silence is where the silence ends', () => {
  // The scan heard nothing from 4.0 to 5.5; the transcript has the next word starting at 4.4 and the one before running to 4.2.
  const out = settleWords([{ w: '이야기예요', s: 2.8, e: 4.2 }, { w: '근데', s: 4.4, e: 5.7 }, { w: '제가', s: 5.7, e: 6.1 }], [{ start: 4.0, end: 5.5 }])
  assert.deepEqual(out.map(w => [w.w, w.s, w.e]), [['이야기예요', 2.8, 4.0], ['근데', 5.5, 5.7], ['제가', 5.7, 6.1]])
  const edit = openEdit({ ...manifest(), scan: { face: null, camera: true, away: [{ start: 4.0, end: 5.5 }], quiet: [] } }, 20)
  removeRanges(edit, [{ start: 4.0, end: 5.5 }])
  assert.ok(spoken(edit).some(w => w.w === '안녕하세요' && w.s === 4), 'the word said right after the silence is in the video, at the join')
})

test('a subtitle that starts on a join or runs across one is kept whole', () => {
  const edit = openEdit(manifest(), 20)
  removeRanges(edit, [{ start: 3.5, end: 5.2 }, { start: 9, end: 10 }])   // joins at 3.5 and 7.3 on the finished video
  const result = writePlan(edit, { frame: 'a-neon-title', subs: [{ s: 0.5, e: 3.4, t: '안녕하세요 오늘은 클로드 이야기예요' }, { s: 3.5, e: 5.0, t: '안녕하세요 오늘은' }, { s: 5.0, e: 8.2, t: '[클로드] 이야기를 할게요 무려' },
    { s: 8.2, e: 9.4, t: '13가지나 있어요' }, { s: 300, e: 301, t: '영상 밖' }] })
  assert.deepEqual(planNow(edit).subs.map(s => [s.s, s.e, s.t]), [[0.5, 3.4, '안녕하세요 오늘은 클로드 이야기예요'], [3.5, 5, '안녕하세요 오늘은'], [5, 8.2, '[클로드] 이야기를 할게요 무려'], [8.2, 9.4, '13가지나 있어요']])
  assert.deepEqual(result.dropped.map(d => d.t), ['영상 밖'])
  markSubs(edit, [{ i: 2, t: '{클로드} 이야기를 할게요 무려' }])
  assert.equal(planNow(edit).subs[2].t, '{클로드} 이야기를 할게요 무려', 'both pieces of the subtitle take the change')
  assert.equal(planNow(edit).subs.length, 4)
})

test('a card that waits for a capture is listed for the reply, not drawn', () => {
  const edit = openEdit(manifest(), 20)
  writePlan(edit, { frame: 'a-neon-title', cards: [{ s: 1, e: 3, kind: 'shot', need: '클로드가 쓴 릴스 대본' }, { s: 5, e: 7, kind: 'number', big: '13가지', text: '기능' }] })
  const plan = planNow(edit)
  assert.equal(plan.cards.length, 1)
  assert.deepEqual(plan.captures, [{ s: 1, need: '클로드가 쓴 릴스 대본' }])
})

test('words that were not said are pointed out', () => {
  const edit = openEdit(manifest(), 20)
  writePlan(edit, { frame: 'a-neon-title', subs: [{ s: 0.5, e: 3.4, t: '안녕하세요 여러분' }] })
  assert.ok(planWarnings(edit).some(w => w.includes('대본과 다르다')))
})

test('one request runs through the tools to an answer', async () => {
  const edit = openEdit(manifest(), 20), steps = [], asked = []
  const script = [
    { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'cut', input: { remove: [{ s: 0, e: 5 }] } }, { type: 'tool_use', id: 't2', name: 'read_skill', input: { frame: 'a-neon-title' } }] },
    { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't3', name: 'write_plan', input: { frame: 'a-neon-title', title: { top: '윗줄', main: '큰 줄', e: 3 } } }] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: '첫 번째 말한 부분을 빼고 A 틀로 입혔어요.' }] },
  ]
  const ctx = { edit, read: new Set(), looks: 0, step: async s => { steps.push(s) }, video: async () => { throw new Error('no video in this test') },
    ask: async body => { asked.push(JSON.parse(JSON.stringify(body.messages))); return script.shift() } }
  const reply = await converse(ctx, { history: [], request: '이 영상을 통째로 맡길게요.' })
  assert.equal(reply, '첫 번째 말한 부분을 빼고 A 틀로 입혔어요.')
  assert.equal(edit.changed, true)
  assert.equal(edit.frame, 'a-neon-title')
  assert.deepEqual(edit.clips.map(c => [c.start, c.end]), [[5, 20]])
  assert.match(asked[0][0].content[0].text, /\[원본 대본\]/)
  const results = asked[1].at(-1).content
  assert.deepEqual(results.map(r => r.tool_use_id), ['t1', 't2'])
  assert.match(results[1].content[0].text, /순서 체크리스트/, 'the skill is read whole')
  assert.match(results[1].content[0].text, /계획\(plan\) 파일 규격/)
  assert.ok(steps.some(s => s.includes('틀의 규칙을 읽는 중')))
  // Only the newest end of the conversation is marked for the cache.
  assert.equal(asked[2].flatMap(m => m.content).filter(b => b.cache_control).length, 1)
})

test('the instructions list every frame and each tool says what it takes', () => {
  assert.match(agentPrompt(), /a-neon-title \| A 형광 2단 제목/)
  assert.match(snapshot(openEdit(manifest(), 20)), /\[완성 영상 대본\]/)
  for (const tool of TOOLS) assert.equal(tool.input_schema.type, 'object')
})

import test from 'node:test'
import { COVER_PRINCIPLE_NAMES } from '../src/creator-tools/studio/copy-principles.js'
import { ungroundedQuotes } from '../src/creator-tools/studio/engine.js'
import { linkUnread, proposalPatch, sessionHistory, topicPatch } from '../src/creator-tools/studio/routes.js'
import { formulaFromReel } from '../src/creator-tools/studio/engine.js'
import assert from 'node:assert/strict'
import { studio2Enabled } from '../src/creator-tools/studio/access.js'
import { resolveSources, generateStage, formulaFromSession, chat, startStage, answerAsk, resumeStageJob, referenceFlow } from '../src/creator-tools/studio/engine.js'
import { HOOK_LIBRARY, STRUCTURE_LIBRARY } from '../src/creator-tools/studio/library.js'
import { STORY_FORMATS, splitHookFormulas } from '../src/creator-tools/success-reel-analysis.js'

const analysis = {
  overview: { summary: '약사가 연고를 판정', topic: '여드름 흉터 연고' },
  hook: { category: '순위·평가', formula: '[주제] [전문가]가 안 사요/사요로 판정', spokenHook: '안 사요. 너무 약해요.', visualHook: '안 사요 | 사요 판정판', analysis: '이분법 판정' },
  structure: { category: '비교·평가', description: '제품마다 판정', steps: [{ role: 'hook', quote: '안 사요', purpose: '판정 선언' }, { role: 'evidence', quote: '효과가 약해서', purpose: '근거' }], analysis: '리듬' },
  filming: { location: '약국', shotType: '정면', onScreen: '약사', textOverlay: '상단 판정판', editing: '점프컷', guide: ['정면'] },
  caption: null, durationSeconds: 38,
}
function fakeDb() {
  const tables = { user_entitlements: new Map(), coupons: new Map(), creator_success_reels: new Map([['Aaaaa1', { shortcode: 'Aaaaa1', username: 'yaksa', caption: '', views: 100, analysis, analysis_status: 'ready', category: '피부', visible: true }]]),
    studio_formulas: new Map([['f1', { id: 'f1', user_id: 'u1', kind: 'hook', title: '내 훅', spec: { type: '경고', formula: '[대상]은 [행동] 하지 마세요' } }]]),
    studio_sessions: new Map(), studio_topics: new Map(), studio_messages: new Map() }
  const updates = []
  return { tables, updates, from(table) {
    const filters = []; let action = 'select', payload, single = false
    const api = { select() { return api }, eq(k, v) { const [col, key] = k.split('->>'); filters.push(r => (key ? r[col]?.[key] : r[col]) === v); return api }, not(k, op, v) { filters.push(r => !(op === 'is' && (r[k] ?? null) === v)); return api }, is(k, v) { const [col, key] = k.split('->>'); filters.push(r => ((key ? r[col]?.[key] : r[col]) ?? null) === v); return api }, order() { return api }, limit() { return api },
      maybeSingle() { single = true; return api }, single() { single = true; return api }, update(p) { action = 'update'; payload = p; return api }, insert(p) { action = 'insert'; payload = p; return api },
      then(resolve) {
        const rows = [...tables[table].values()].filter(r => filters.every(f => f(r)))
        if (action === 'insert') { const row = { id: `m${tables[table].size + 1}`, ...payload }; tables[table].set(row.id, row); return resolve({ data: row, error: null }) }
        if (action === 'update') { rows.forEach(r => Object.assign(r, payload)); updates.push([table, payload]); return resolve({ data: rows, error: null }) }
        resolve({ data: single ? rows[0] ?? null : rows, error: null })
      } }
    return api } }
}

test('studio 2 is visible only to listed users', () => {
  assert.equal(studio2Enabled('15c6e788-7d77-4954-be5d-200c2c410dad', {}), true)
  assert.equal(studio2Enabled('someone-else', {}), true, 'open to every student; the coupon check decides access')
  assert.equal(studio2Enabled('someone-else', { CREATOR_STUDIO2_ENABLED: 'false' }), false)
  assert.equal(studio2Enabled('someone-else', { CREATOR_STUDIO2_ENABLED: 'false', CREATOR_STUDIO2_USER_IDS: 'someone-else' }), true)
  assert.equal(studio2Enabled('x', { CREATOR_STUDIO2_ENABLED: 'true' }), true)
})

test('slot sources resolve to excerpts from reels, formulas and the library', async () => {
  const db = fakeDb()
  const resolved = await resolveSources(db, 'u1', { hook: { kind: 'reel', id: 'Aaaaa1' }, structure: { kind: 'library', id: 'list' }, filming: { kind: 'reel', id: 'Aaaaa1' }, caption: { kind: 'formula', id: 'f1' } })
  assert.equal(resolved.hook.excerpt.formula, analysis.hook.formula)
  assert.equal(resolved.hook.label, '@yaksa')
  assert.deepEqual(resolved.structure.excerpt.format, '리스트')
  assert.equal(resolved.filming.excerpt.filming.shotType, '정면')
  assert.equal(resolved.filming.excerpt.editing.subtitleStyle, '상단 판정판', 'older analyses map textOverlay to editing')
  assert.equal(resolved.caption.excerpt.type, '경고')
  await assert.rejects(resolveSources(db, 'u2', { hook: { kind: 'formula', id: 'f1' } }), /저장한 공식/)
  await assert.rejects(resolveSources(db, 'u1', { hook: { kind: 'reel', id: 'Nope' } }), /찾을 수 없어요/)
})

test('a link two students added stays usable for the first after the second added it', async () => {
  const db = fakeDb()
  // The second student's add moved the single owner to them; the first still has it in their references.
  db.tables.creator_success_reels.set('Priv01', { shortcode: 'Priv01', username: 'up_x', caption: '', analysis, analysis_status: 'ready', visible: false, owner_user_id: 'u2' })
  db.tables.creator_reel_user_analyses = new Map([['a1', { user_id: 'u1', shortcode: 'Priv01' }]])
  const resolved = await resolveSources(db, 'u1', { structure: { kind: 'reel', id: 'Priv01' } })
  assert.equal(resolved.structure.id, 'Priv01')
  await assert.rejects(resolveSources(db, 'u3', { structure: { kind: 'reel', id: 'Priv01' } }), /찾을 수 없어요/, 'a student who never added it still cannot open it')
})

test('stage generation normalizes 훅ai output and keeps placeholders', async () => {
  const db = fakeDb()
  const transcript = { korean: '안 사요. 너무 약해요.\n효과가 약해서 안 사요.\n사는 건 하나예요.', source: 'audio' }
  db.tables.creator_success_reels.get('Aaaaa1').analysis = { ...analysis, transcript }
  const calls = []
  const session = { id: 's1', user_id: 'u1', mode: 'single', brief: '선크림 3개 비교', sources: { hook: { kind: 'reel', id: 'Aaaaa1' }, structure: { kind: 'reel', id: 'Aaaaa1' } },
    topic: { title: '지성 피부 선크림 3개 판정', facts: ['백탁 없음'], category: '피부', research: { subject: '', facts: [], viewerQuestions: [], avoid: [], sources: [] }, categoryChecked: true }, thumbnail: { options: [{ text: '선크림 안 사요 사요' }], chosen: 0 }, hook: { options: [{ spoken: '안 사요. 번들거리면 끝.' }], chosen: 0 } }
  // The first two reference lines do one job (a verdict and its reason), so A says it in one line: line counts need not match.
  const segments = [{ sources: ['안 사요. 너무 약해요.', '효과가 약해서 안 사요.'], job: '판정 선언과 근거', lines: [{ part: 'hook', spoken: '안 사요. 번들거려서요.', onScreen: '안 사요' }] }, { sources: ['사는 건 하나예요.'], job: '결론', lines: [{ part: 'cta', spoken: '[제품 A] 하나만 사요.', onScreen: '' }] }]
  const makeProviders = () => ({ json: async (op, _i, input, _f, schema) => { calls.push({ op, input, schema })
    if (schema.properties.changed) return { changed: [] }
    if (schema.properties.awkward) return { awkward: [] }
    // A first leaves out the reference's last sentence; the code check names it and A is written again.
    if (schema.properties.segments) return { questions: [], check: { referenceTraces: [], unprovidedFacts: [], swipeRisks: [] }, segments: calls.filter(c => c.schema.properties.segments).length === 1 ? segments.slice(0, 1) : segments, why: '판정형', placeholders: ['[제품 A]', ''] }
    return { options: [{ label: '판정으로 설득', why: '빠름', lines: [{ part: 'hook', spoken: '안 사요. 번들거리면 끝.', onScreen: '안 사요', seconds: 3 }, { part: 'body', spoken: '[제품 B]? 안 사요.', onScreen: '', seconds: 500 }, { part: 'weird', spoken: '', onScreen: '', seconds: 2 }] }], placeholders: ['[제품 B]'] } } })
  const { value, placeholders } = await generateStage({ db, makeProviders }, session, 'script')
  assert.deepEqual(calls.map(c => c.op).sort(), ['studio-script', 'studio-script', 'studio-script', 'studio-script-check', 'studio-script-content', 'studio-script-plan', 'studio-script-read'], 'A is written, rewritten, checked segment by segment, read aloud and read for what it says; B and C are written once alongside, with no read after')
  assert.deepEqual(calls.find(c => c.op === 'studio-script-read').input.segments, [{ reference: ['안 사요. 너무 약해요.', '효과가 약해서 안 사요.'], lines: ['안 사요. 번들거려서요.'] }, { reference: ['사는 건 하나예요.'], lines: ['[제품 A] 하나만 사요.'] }], 'the read-aloud check hears the whole script with the reference each segment followed')
  assert.equal(calls[0].input.sources.hook.formula, analysis.hook.formula)
  assert.equal(calls[0].input.hook, null, 'the script writes its own first line; one from an earlier draft is not handed back')
  assert.deepEqual(calls[0].input.referenceSentences, { hook: [], body: ['안 사요. 너무 약해요.', '효과가 약해서 안 사요.', '사는 건 하나예요.'] }, 'A reads the whole reference script')
  assert.equal(calls[0].input.sources.structure.script.text, transcript.korean, 'the reference script itself reaches the prompt, not only role labels')
  assert.deepEqual(value.options.map(o => [o.label, Boolean(o.reference)]), [['레퍼런스 공식 그대로', true], ['판정으로 설득', false]])
  assert.deepEqual(value.options[0].lines.map(l => l.spoken), segments.flatMap(g => g.lines.map(l => l.spoken)), 'the rewrite covers every reference sentence, in fewer lines than the reference had')
  assert.deepEqual(value.options[1].lines.map(l => [l.part, l.seconds]), [['hook', 3], ['body', 2]], 'seconds come from the words, not the model guess')
  assert.deepEqual(placeholders, ['[제품 A]', '[제품 B]'])
})

test('version A lines that do not sound like the speaker are named and the segment is written again', async () => {
  const db = fakeDb()
  db.tables.creator_success_reels.get('Aaaaa1').analysis = { ...analysis, transcript: { korean: '안 사요. 너무 약해요.\n효과가 약해서 안 사요.\n사는 건 하나예요.', source: 'audio' } }
  const calls = []
  const session = { id: 's1', user_id: 'u1', mode: 'single', brief: '선크림 3개 비교', sources: { structure: { kind: 'reel', id: 'Aaaaa1' } },
    topic: { title: '선크림 판정', facts: [], category: '피부', research: { subject: '', facts: [], viewerQuestions: [], avoid: [], sources: [] }, categoryChecked: true, askedStages: ['script'] }, thumbnail: { options: [{ text: 'x' }], chosen: 0 } }
  const segments = [{ sources: ['안 사요. 너무 약해요.', '효과가 약해서 안 사요.', '사는 건 하나예요.'], job: '판정', lines: [{ part: 'hook', spoken: '첫 줄', onScreen: '' }, { part: 'body', spoken: '둘째 줄', onScreen: '' }] }]
  const makeProviders = () => ({ json: async (op, instructions, input, _f, schema) => { calls.push({ op, instructions, schema })
    if (schema.properties.changed) return { changed: [] }
    // The first read hears a borrowed line; after the rewrite nothing is left.
    if (schema.properties.awkward) return { awkward: calls.filter(c => c.op === 'studio-script-read').length === 1 ? [{ line: '둘째 줄', why: '레퍼런스 표현을 옮겨 와 뜻이 어긋남' }] : [] }
    if (schema.properties.segments) return { questions: [], check: { referenceTraces: [], unprovidedFacts: [], swipeRisks: [] }, segments, why: 'w', placeholders: [] }
    return { options: [{ label: 'B', why: 'w', lines: [{ part: 'hook', spoken: 'b1', onScreen: '' }, { part: 'body', spoken: 'b2', onScreen: '' }] }], placeholders: [] } } })
  await generateStage({ db, makeProviders }, session, 'script')
  const writes = calls.filter(c => c.op === 'studio-script' && c.schema.properties.segments)
  assert.equal(writes.length, 2, 'one rewrite after the read-aloud check')
  assert.match(writes[1].instructions, /어색한 줄 "둘째 줄": 레퍼런스 표현을 옮겨 와 뜻이 어긋남/)
  assert.match(writes[1].instructions, /앞뒤 줄과 이어지게 그 구간을 다시 씁니다/)
  assert.equal(calls.filter(c => c.op === 'studio-script-read').length, 2, 'the rewrite is read aloud again')
})

test('version A that folds the reference into too few words is caught, and the best of the drafts is kept', async () => {
  const db = fakeDb()
  const ref = ['처음엔 아무것도 몰라서 정말 막막했고 하루하루가 불안했어요.', '그러다 한 가지를 바꾸고 나서 모든 게 달라지기 시작했어요.', '지금은 그 방법을 다른 분들께 알려드리고 있어요.']
  db.tables.creator_success_reels.get('Aaaaa1').analysis = { ...analysis, transcript: { korean: ref.join('\n'), source: 'audio' } }
  const calls = []
  const session = { id: 's1', user_id: 'u1', mode: 'single', brief: 'b', sources: { structure: { kind: 'reel', id: 'Aaaaa1' } },
    topic: { title: 't', facts: [], category: '일상', research: { subject: '', facts: [], viewerQuestions: [], avoid: [], sources: [] }, categoryChecked: true, askedStages: ['script'] }, thumbnail: { options: [{ text: 'x' }], chosen: 0 } }
  const line = spoken => ({ part: 'body', spoken, onScreen: '' })
  const thin = { segments: [{ sources: ref, job: '전부', lines: [line('바꿨어요.')] }] }
  const full = { segments: [{ sources: ref.slice(0, 1), job: '막막함', lines: [line('처음엔 뭘 해야 할지 몰라서 막막하고 불안했어요.')] }, { sources: ref.slice(1), job: '전환과 결과', lines: [line('그러다 사진 하나를 바꿨는데 그때부터 달라졌어요.'), line('지금은 그 방법을 다른 분들께 나눠요.')] }] }
  const drafts = [thin, full, thin]
  const makeProviders = () => ({ json: async (op, instructions, input, _f, schema) => { calls.push({ op, instructions, schema })
    if (schema.properties.changed) return { changed: [] }
    if (schema.properties.awkward) return { awkward: [{ line: '지금은 그 방법을 다른 분들께 나눠요.', why: '맺음이 약함' }] }
    if (schema.properties.segments) return { questions: [], check: { referenceTraces: [], unprovidedFacts: [], swipeRisks: [] }, ...drafts[calls.filter(c => c.schema.properties.segments).length - 1], why: 'w', placeholders: [] }
    return { options: [{ label: 'B', why: 'w', lines: [line('b1'), line('b2')] }], placeholders: [] } } })
  const { value } = await generateStage({ db, makeProviders }, session, 'script')
  const writes = calls.filter(c => c.op === 'studio-script' && c.schema.properties.segments)
  assert.equal(writes.length, 2, 'the rewrite carries the whole reference, so a wording note does not buy another rewrite')
  assert.match(writes[1].instructions, /구간의 말이 원문 분량의 절반에 못 미침/)
  assert.match(writes[1].instructions, /어색한 줄/, 'a thin draft is read as well, so the one rewrite mends both')
  assert.deepEqual(value.options[0].lines.map(l => l.spoken), full.segments.flatMap(g => g.lines.map(l => l.spoken)))
  // a rewrite that still folds the reference gets one more, and the best draft is kept
  calls.length = 0; drafts.splice(0, 3, thin, thin, full)
  const again = await generateStage({ db, makeProviders }, session, 'script')
  assert.equal(calls.filter(c => c.op === 'studio-script' && c.schema.properties.segments).length, 3)
  assert.deepEqual(again.value.options[0].lines.map(l => l.spoken), full.segments.flatMap(g => g.lines.map(l => l.spoken)))
})

test('version A that runs past the reference length is not written again for its length alone, and is told its length when another read sends it back', async () => {
  const db = fakeDb()
  const ref = ['처음엔 아무것도 몰라서 정말 막막했고 하루하루가 불안했어요.', '그러다 한 가지를 바꾸고 나서 모든 게 달라지기 시작했어요.', '지금은 그 방법을 다른 분들께 알려드리고 있어요.']
  db.tables.creator_success_reels.get('Aaaaa1').analysis = { ...analysis, transcript: { korean: ref.join('\n'), source: 'audio' } }
  const calls = []
  const session = { id: 's1', user_id: 'u1', mode: 'single', brief: 'b', sources: { structure: { kind: 'reel', id: 'Aaaaa1' } },
    topic: { title: 't', facts: [], category: '일상', research: { subject: '', facts: [], viewerQuestions: [], avoid: [], sources: [] }, categoryChecked: true, askedStages: ['script'] }, thumbnail: { options: [{ text: 'x' }], chosen: 0 } }
  const line = spoken => ({ part: 'body', spoken, onScreen: '' })
  const fit = { segments: [{ sources: ref.slice(0, 1), job: '막막함', lines: [line('처음엔 뭘 해야 할지 몰라서 막막하고 불안했어요.')] }, { sources: ref.slice(1), job: '전환과 결과', lines: [line('그러다 사진 하나를 바꿨는데 그때부터 달라졌어요.'), line('지금은 그 방법을 다른 분들께 나눠요.')] }] }
  const long = { segments: [{ sources: ref.slice(0, 1), job: '막막함', lines: [line('처음엔 뭘 해야 할지 몰라서 막막하고 불안했어요.'), line('물론 사람마다 다를 수 있고, 여러분 계정에서도 되는지는 먼저 확인해 보셔야 해요.'), line('그래도 저는 매일 아침 일어나서 숫자를 확인하고 메모장에 하나씩 적어 두는 일을 석 달 동안 했어요.')] }, { sources: ref.slice(1), job: '전환과 결과', lines: fit.segments[1].lines }] }
  const drafts = [long, fit]
  let awkward = []
  const makeProviders = () => ({ json: async (op, instructions, input, _f, schema) => { calls.push({ op, instructions, input, schema })
    if (schema.properties.changed) return { changed: [] }
    if (schema.properties.awkward) return { awkward: calls.filter(c => c.schema.properties.awkward).length === 1 ? awkward : [] }
    if (schema.properties.weak) return { weak: [] }
    if (schema.properties.segments) return { questions: [], check: { referenceTraces: [], unprovidedFacts: [], swipeRisks: [] }, ...drafts[calls.filter(c => c.schema.properties.segments).length - 1], why: 'w', placeholders: [] }
    return { options: [{ label: 'B', why: 'w', lines: [line('b1'), line('b2')] }], placeholders: [] } } })
  const kept = await generateStage({ db, makeProviders }, session, 'script')
  const first = calls.filter(c => c.op === 'studio-script' && c.schema.properties.segments)
  assert.equal(first.length, 1, 'a long draft whose reads found nothing is the script')
  assert.deepEqual(kept.value.options[0].lines.map(l => l.spoken), long.segments.flatMap(g => g.lines.map(l => l.spoken)))
  assert.ok(first[0].input.referenceLength.characters > 60, 'the writer is given the reference length as a number it can count')
  assert.match(first[0].instructions, /referenceLength\.characters/)
  calls.length = 0; awkward = [{ line: '처음엔 뭘 해야 할지 몰라서 막막하고 불안했어요.', why: '말이 김' }]
  const { value } = await generateStage({ db, makeProviders }, session, 'script')
  const writes = calls.filter(c => c.op === 'studio-script' && c.schema.properties.segments)
  assert.equal(writes.length, 2, 'the awkward line sends it back once')
  assert.match(writes[1].instructions, /어색한 줄/)
  assert.match(writes[1].instructions, /전체 분량이 레퍼런스보다 김\(원문 \d+자, 지금 \d+자\)/)
  assert.match(writes[1].instructions, /특히 긴 구간: "처음엔 아무것도 몰라서/)
  assert.deepEqual(value.options[0].lines.map(l => l.spoken), fit.segments.flatMap(g => g.lines.map(l => l.spoken)))
})

test('a long version A keeps every line up to its ending, past the old 24-line cut', async () => {
  const db = fakeDb()
  const ref = Array.from({ length: 30 }, (_, i) => `레퍼런스 ${i + 1}번째 문장입니다`)
  db.tables.creator_success_reels.get('Aaaaa1').analysis = { ...analysis, transcript: { korean: ref.join('\n'), source: 'audio' } }
  const session = { id: 's1', user_id: 'u1', mode: 'single', brief: 'b', sources: { structure: { kind: 'reel', id: 'Aaaaa1' } },
    topic: { title: 't', facts: [], category: '일상', research: { subject: '', facts: [], viewerQuestions: [], avoid: [], sources: [] }, categoryChecked: true, askedStages: ['script'] }, thumbnail: { options: [{ text: 'x' }], chosen: 0 } }
  const segments = ref.map((r, i) => ({ sources: [r], job: 'j', lines: [{ part: i === 29 ? 'cta' : 'body', spoken: `이번 대본 ${i + 1}번째 줄이에요`, onScreen: '' }] }))
  const makeProviders = () => ({ json: async (op, _i, _input, _f, schema) => {
    if (schema.properties.changed) return { changed: [] }
    if (schema.properties.awkward) return { awkward: [] }
    if (schema.properties.segments) return { questions: [], check: { referenceTraces: [], unprovidedFacts: [], swipeRisks: [] }, segments, why: 'w', placeholders: [] }
    return { options: [{ label: 'B', why: 'w', lines: [{ part: 'hook', spoken: 'b1', onScreen: '' }, { part: 'body', spoken: 'b2', onScreen: '' }] }], placeholders: [] } } })
  const { value } = await generateStage({ db, makeProviders }, session, 'script')
  assert.equal(value.options[0].lines.length, 30)
  assert.equal(value.options[0].lines.at(-1).spoken, '이번 대본 30번째 줄이에요', 'the call to action at the end survives')
})

test('a reference that says only a line is followed by its steps, not sentence by sentence', async () => {
  const db = fakeDb()
  db.tables.creator_success_reels.get('Aaaaa1').analysis = { ...analysis, transcript: { korean: '오늘도 잘 먹었습니다', source: 'audio' } }
  const calls = []
  const session = { id: 's1', user_id: 'u1', mode: 'single', brief: 'b', sources: { structure: { kind: 'reel', id: 'Aaaaa1' } },
    topic: { title: 't', category: '요리', research: { subject: '', facts: [], viewerQuestions: [], avoid: [], sources: [] }, categoryChecked: true }, thumbnail: { options: [{ text: 'x' }], chosen: 0 } }
  const line = (part, spoken) => ({ part, spoken, onScreen: '' })
  const makeProviders = () => ({ json: async (op, _i, input, _f, schema) => { calls.push({ op, input, schema })
    return { questions: [], options: [{ label: 'a', why: 'w', lines: [line('hook', '하나'), line('body', '둘')] }, { label: 'b', why: 'w', lines: [line('hook', '셋'), line('body', '넷')] }], placeholders: [] } } })
  const { value } = await generateStage({ db, makeProviders }, session, 'script')
  assert.deepEqual(calls.map(c => c.op), ['studio-script', 'studio-script-content'], 'one call writes the three versions, one reads what they say')
  assert.equal(calls[0].input.referenceSentences, undefined)
  assert.deepEqual(value.options.map(o => [o.label, Boolean(o.reference)]), [['레퍼런스 공식 그대로', true], ['b', false]])
})

test('startStage runs a background job once and records failures on the session', async () => {
  const db = fakeDb()
  db.tables.studio_sessions.set('s1', { id: 's1', user_id: 'u1', mode: 'topic', sources: {}, stage: 'topic', topic: { title: 't' }, job_status: 'idle', placeholders: [] })
  const ran = [], jobs = []
  const deps = { db, makeProviders: () => ({ json: async () => { throw Object.assign(new Error('모델 응답 없음'), { exposeMessage: true }) } }), schedule: (key, task) => { ran.push(key); const p = task(); jobs.push(p); return p } }
  const session = await startStage(deps, db.tables.studio_sessions.get('s1'), 'script')
  await Promise.all(jobs)
  assert.equal(session.stage, 'script')
  assert.deepEqual(ran, ['studio:s1:script'])
  assert.equal(db.tables.studio_sessions.get('s1').job_status, 'failed')
  assert.equal(db.tables.studio_sessions.get('s1').job_error, '모델 응답 없음')
  await assert.rejects(startStage(deps, { ...session, topic: null }, 'script'), /주제를 정해/)
  await assert.rejects(startStage(deps, session, 'hook'), /알 수 없는 단계/, 'the first line is no longer a stage of its own')
})

test('a stage job cut off by a restart starts again when the plan is opened; one this server is running is left alone', async () => {
  const db = fakeDb()
  db.tables.studio_sessions.set('s1', { id: 's1', user_id: 'u1', mode: 'topic', sources: {}, stage: 'script', topic: { title: 't' }, job_status: 'running', job_stage: 'script', job_started_at: '2026-10-28T13:56:00Z', placeholders: [] })
  const ran = []
  const deps = { db, makeProviders: () => ({}), schedule: key => { ran.push(key) }, isScheduled: key => ran.includes(key) }
  const resumed = await resumeStageJob(deps, db.tables.studio_sessions.get('s1'))
  assert.deepEqual(ran, ['studio:s1:script'])
  assert.notEqual(resumed.job_started_at, '2026-10-28T13:56:00Z')
  await resumeStageJob(deps, db.tables.studio_sessions.get('s1'))
  assert.deepEqual(ran, ['studio:s1:script'])
  db.tables.studio_sessions.set('s2', { id: 's2', job_status: 'idle', job_stage: null })
  await resumeStageJob(deps, { ...db.tables.studio_sessions.get('s2'), job_status: 'running', job_stage: 'script' })
  assert.deepEqual(ran, ['studio:s1:script'])
})

test('an old mixed hook formula is split into the first-line formula and the 썸네일 카피라이팅 공식, and 내 공식 follows', async () => {
  const db = fakeDb()
  const old = { ...analysis, transcript: { korean: '깍지 끼고 접었다 펴면 아플수록 막힌 거예요', source: 'audio' }, hook: { category: '숫자·리스트', formula: '[목표] 전 딱 [기간]만', spokenHook: '깍지 끼고 접었다 펴면', visualHook: '살 빼기 전 딱 3일만', analysis: '', apply: [] } }
  db.tables.creator_success_reels.set('Bbbbb2', { shortcode: 'Bbbbb2', analysis_status: 'ready', analysis: old })
  db.tables.studio_formulas.set('f2', { id: 'f2', kind: 'hook', spec: { type: '숫자·리스트', formula: '[목표] 전 딱 [기간]만' }, source: { shortcode: 'Bbbbb2' } })
  let asked = null
  const providers = { json: async (op, prompt, input) => { asked = input; return { reels: [{ id: 'Bbbbb2', category: '경고', formula: '[동작] 했을 때 [느낌]일수록 [문제]예요', coverFormula: '[목표] 전 딱 [기간]만' }] } } }
  assert.equal(await splitHookFormulas({ db, providers }, [db.tables.creator_success_reels.get('Bbbbb2')]), 1)
  assert.equal(asked.reels[0].opening, '깍지 끼고 접었다 펴면 아플수록 막힌 거예요')
  assert.equal(asked.reels[0].merged, undefined, 'the old mixed formula is not shown, so it cannot be copied')
  const hook = db.tables.creator_success_reels.get('Bbbbb2').analysis.hook
  assert.equal(hook.formula, '[동작] 했을 때 [느낌]일수록 [문제]예요'); assert.equal(hook.coverFormula, '[목표] 전 딱 [기간]만'); assert.equal(hook.category, '경고')
  assert.equal(db.tables.studio_formulas.get('f2').spec.formula, '[동작] 했을 때 [느낌]일수록 [문제]예요')
  assert.equal(await splitHookFormulas({ db, providers }, [db.tables.creator_success_reels.get('Bbbbb2')]), 0, 'an analysis already split is left alone')
  const firstSplit = db.tables.creator_success_reels.get('Bbbbb2')
  firstSplit.analysis.hook.split = undefined
  assert.equal(await splitHookFormulas({ db, providers }, [firstSplit], { redo: true }), 1, 'a split made by the earlier method is redone')
})

test('topic chat returns chips, proposals and a ready topic; revise chat returns proposals', async () => {
  const db = fakeDb()
  const session = { id: 's1', user_id: 'u1', mode: 'topic', sources: {}, stage: 'topic', brief: '' }
  const makeProviders = () => ({ json: async (op, _i, input) => op === 'studio-topic'
    ? { reply: '어떤 분야를 다루고 싶으세요?', chips: ['피부', '먹방', '그냥 알아서 해주세요'], proposals: [{ title: '선크림 3개 판정', angle: '지성 기준', promise: '안 밀리는 선크림', why: '판정형이 터지는 중', category: '피부' }], topic: { ready: false, title: '', angle: '', promise: '', facts: [], audience: '', category: '' } }
    : { reply: '더 짧게 줄였어요.', chips: ['더 친근하게'], proposal: { has: true, summary: '두 줄 삭제', text: '', onScreen: '', lines: [{ part: 'hook', spoken: '안 사요.', onScreen: '', seconds: 2 }, { part: 'cta', spoken: '팔로우.', onScreen: '', seconds: 2 }], hashtags: [] } } })
  const reply = await chat({ db, makeProviders }, session, [], '주제 제안해줘')
  assert.equal(reply.meta.chips.at(-1), '그냥 알아서 해주세요')
  assert.equal(reply.meta.proposals[0].category, '피부')
  assert.equal(reply.meta.topic, null)
  const revised = await chat({ db, makeProviders }, { ...session, stage: 'script', topic: { title: 't' }, script: { options: [{ lines: [] }], chosen: 0 } }, [], '더 짧게')
  assert.equal(revised.meta.proposal.stage, 'script')
  assert.equal(revised.meta.proposal.lines.length, 2)
})

test('formulas are saved as structure, and the library matches analysis categories', () => {
  const session = { topic: { title: '선크림 판정' },
    script: { options: [{ label: '레퍼런스 공식 그대로', reference: true, lines: [{ part: 'hook', spoken: 'a', onScreen: 'x', seconds: 3 }, { part: 'body', spoken: 'b', onScreen: '', seconds: 5 }] }, { label: '다른 전개', lines: [{ part: 'hook', spoken: 'c', onScreen: '', seconds: 3 }, { part: 'body', spoken: 'd', onScreen: '', seconds: 5 }] }], chosen: 0, edited: null } }
  const source = { hook: { excerpt: { type: '손실 회피', formula: '[주제] 판정' } } }
  const hook = formulaFromSession(session, source, 'hook')
  assert.deepEqual([hook.spec.spoken, hook.spec.onScreen, hook.spec.type, hook.spec.formula], ['a', 'x', '손실 회피', '[주제] 판정'], 'the first line is the script\'s opening, and A keeps the reference device')
  assert.equal(formulaFromSession({ ...session, script: { ...session.script, chosen: 1 } }, source, 'hook').spec.formula, '', 'another version does not inherit the source formula')
  // A plan from before the first line was written with the script keeps the first line picked on its own.
  const legacy = { topic: { title: '선크림 판정' }, hook: { options: [{ spoken: '안 사요. 번들거리면 끝.', onScreen: '안 사요', type: '손실 회피' }], chosen: 0 } }
  assert.equal(formulaFromSession(legacy, source, 'hook').spec.formula, '[주제] 판정')
  assert.equal(formulaFromSession(legacy, { hook: { excerpt: { type: '질문형', formula: '[주제] 해본 적 있죠?' } } }, 'hook').spec.formula, '', 'a different hook device does not inherit the source formula')
  const structure = formulaFromSession(session, {}, 'structure')
  assert.deepEqual(structure.spec.segments, [['첫 문장', '3초 · x'], ['본문', '5초 · 자막 없음']])
  assert.equal(structure.spec.totalSeconds, 8)
  assert.equal(formulaFromSession(session, {}, 'caption'), null)
  for (const s of STRUCTURE_LIBRARY) assert.ok(STORY_FORMATS.includes(s.format), s.format)
  assert.equal(new Set(HOOK_LIBRARY.map(h => h.id)).size, HOOK_LIBRARY.length)
})

test('a stage that needs facts asks first, then resumes with the answers as facts', async () => {
  const db = fakeDb()
  db.tables.studio_sessions.set('s1', { id: 's1', user_id: 'u1', mode: 'topic', sources: {}, stage: 'script', topic: { title: '선크림 3개 판정', facts: [], research: { subject: '', facts: [], viewerQuestions: [], avoid: [], sources: [] }, categoryChecked: true }, hook: { options: [{ spoken: 'x' }], chosen: 0 }, job_status: 'idle', placeholders: [], ask: null })
  let calls = 0
  const jobs = []
  const deps = { db, schedule: (_k, task) => { const p = task(); jobs.push(p); return p }, makeProviders: () => ({ json: async () => { calls += 1
    return calls === 1 ? { questions: [{ key: 'products', question: '비교할 선크림 3개의 제품명을 알려주세요.', chips: ['이름 없이 1·2·3번으로'] }, { key: 'best', question: '제일 좋았던 제품과 이유는요?', chips: [] }], options: [], placeholders: [] }
      : { questions: [], options: [{ label: '판정', why: 'w', lines: [{ part: 'hook', spoken: '안 사요.', onScreen: '', seconds: 3 }, { part: 'body', spoken: '라운드랩? 사요.', onScreen: '', seconds: 5 }] }], placeholders: [] } } }) }
  await startStage(deps, db.tables.studio_sessions.get('s1'), 'script', { force: true }); await Promise.all(jobs)
  const parked = db.tables.studio_sessions.get('s1')
  assert.equal(parked.job_status, 'idle'); assert.equal(parked.script, undefined)
  assert.equal(parked.ask.index, 0); assert.equal(parked.ask.questions.length, 2)
  assert.equal([...db.tables.studio_messages.values()][0].content, '비교할 선크림 3개의 제품명을 알려주세요.')
  const first = await answerAsk(deps, parked, '라운드랩, 비플레인, 닥터지')
  assert.equal(first.resumed, false); assert.equal(first.reply.content, '제일 좋았던 제품과 이유는요?')
  assert.deepEqual(db.tables.studio_sessions.get('s1').topic.facts, ['products: 라운드랩, 비플레인, 닥터지'])
  const second = await answerAsk(deps, db.tables.studio_sessions.get('s1'), '라운드랩, 백탁이 없어서'); await Promise.all(jobs)
  assert.equal(second.resumed, true)
  const done = db.tables.studio_sessions.get('s1')
  assert.equal(done.ask, null); assert.equal(done.script.options[0].lines[1].spoken, '라운드랩? 사요.')
  assert.equal(done.topic.facts.length, 2)
  assert.deepEqual(done.topic.askedStages, ['script'])
  // A later stage never asks again, even if 훅ai tries: the open points become its own call and it drafts.
  let later = 0
  const stubborn = { ...deps, makeProviders: () => ({ json: async (_op, instructions) => { later += 1
    assert.ok(instructions.includes('이번에는 질문하지 않습니다'), 'the second round is told not to ask')
    return later === 1 ? { questions: [{ key: 'audience', question: '누구에게 보여줄 영상인가요?', chips: [] }], options: [], placeholders: [] }
      : { questions: [], options: [{ text: '캡션', hashtags: ['a'], why: 'w' }], placeholders: [] } } }) }
  await startStage(stubborn, db.tables.studio_sessions.get('s1'), 'caption', { force: true }); await Promise.all(jobs)
  const captioned = db.tables.studio_sessions.get('s1')
  assert.equal(captioned.ask, null); assert.equal(later, 2); assert.equal(captioned.caption.options[0].text, '캡션')
})

test('"알아서 해주세요" ends the questions and 훅ai drafts with what it has', async () => {
  const db = fakeDb()
  db.tables.studio_sessions.set('s2', { id: 's2', user_id: 'u1', mode: 'topic', sources: {}, stage: 'script', topic: { title: '선크림 3개 판정', facts: [], askedStages: ['script'] }, hook: { options: [{ spoken: 'x' }], chosen: 0 }, job_status: 'idle', placeholders: [],
    ask: { stage: 'script', index: 0, questions: [{ key: 'products', question: '제품명은요?', chips: ['알아서 해주세요'] }, { key: 'best', question: '제일 좋았던 건요?', chips: [] }] } })
  const jobs = []
  const deps = { db, schedule: (_k, task) => { const p = task(); jobs.push(p); return p }, makeProviders: () => ({ json: async (_op, instructions) => {
    assert.ok(instructions.includes('이번에는 질문하지 않습니다'))
    return { questions: [], options: [{ label: '판정', why: 'w', lines: [{ part: 'hook', spoken: '안 사요.', onScreen: '', seconds: 3 }, { part: 'body', spoken: '첫 번째 제품? 사요.', onScreen: '', seconds: 5 }] }], placeholders: [] } } }) }
  const reply = await answerAsk(deps, db.tables.studio_sessions.get('s2'), '그냥 알아서 해줘'); await Promise.all(jobs)
  assert.equal(reply.resumed, true, 'the second question is skipped')
  const done = db.tables.studio_sessions.get('s2')
  assert.equal(done.topic.delegated, true); assert.equal(done.ask, null)
  assert.deepEqual(done.topic.facts, ['products: 훅ai 재량(수강생이 맡김) — 그냥 알아서 해줘', 'best: 훅ai 재량(수강생이 맡김)'])
  assert.equal(done.script.options[0].lines[1].spoken, '첫 번째 제품? 사요.')
})

test('switching or restoring a script keeps the replaced version in a short history', () => {
  const { remember, currentScript, currentCaption, optionName } = sessionHistory
  const script = { chosen: 1, options: [{ lines: [{ spoken: 'A' }] }, { lines: [{ spoken: 'B' }] }], history: [] }
  assert.deepEqual(currentScript(script), [{ spoken: 'B' }])
  assert.deepEqual(currentScript({ ...script, edited: [{ spoken: 'B2' }] }), [{ spoken: 'B2' }])
  const history = remember(script, currentScript(script), optionName(1))
  assert.equal(history.length, 1); assert.equal(history[0].note, 'B안'); assert.deepEqual(history[0].value, [{ spoken: 'B' }])
  assert.equal(remember({ history: Array.from({ length: 10 }, (_, i) => ({ note: String(i) })) }, [{ spoken: 'x' }], 'n').length, 10, 'ten deep')
  assert.deepEqual(remember(script, null, 'n'), [], 'nothing to keep when there is no current value')
  assert.deepEqual(currentCaption({ chosen: 0, options: [{ text: 'c', hashtags: ['a'] }] }), { text: 'c', hashtags: ['a'] })
  assert.equal(optionName(2), 'C안'); assert.equal(optionName(3), '4안')
})

test('a changed topic clears the first line, script, filming and caption written for the old one', () => {
  const old = { title: '냉장고에 계란밖에 없을때', brief: '' }
  const row = { title: old.title, topic: old, thumbnail: { chosen: 0 }, hook: { chosen: 1 }, script: { chosen: 0 }, filming: null, caption: null, ask: { stage: 'script' } }
  const changed = topicPatch(row, { title: '다이어트 중인데 떡볶이 먹고싶을때', brief: '계란볶이 레시피' })
  assert.equal(changed.title, '다이어트 중인데 떡볶이 먹고싶을때')
  assert.deepEqual([changed.hook, changed.script, changed.ask], [null, null, null])
  assert.equal(Object.hasOwn(changed, 'thumbnail'), false)
  // The same topic confirmed again keeps the student's work, and a name the student gave the plan stays.
  const same = topicPatch(row, { ...old })
  assert.equal(Object.hasOwn(same, 'hook'), false)
  assert.equal(topicPatch({ ...row, title: '내 떡볶이 기획' }, { title: '다른 주제', brief: '' }).title, '내 떡볶이 기획')
})

test('a reel analysis saves as 내 공식 in the same shapes a plan produces', () => {
  const reel = { shortcode: 'Aaaaa1', username: 'yaksa', caption: '안 사요 사요\n#약국', analysis }
  const hook = formulaFromReel(reel, 'hook')
  assert.equal(hook.spec.formula, analysis.hook.formula); assert.deepEqual(hook.source, { shortcode: 'Aaaaa1', username: 'yaksa' })
  assert.ok(formulaFromReel(reel, 'structure').spec.segments.length >= 1)
  assert.equal(formulaFromReel(reel, 'caption').title.startsWith('캡션: 안 사요 사요'), true)
  assert.equal(formulaFromReel({ shortcode: 'x', analysis: null }, 'hook'), null)
})

test('a student\'s own uploaded reel is a valid source once analyzed; unanalyzed reels are refused', async () => {
  const db = fakeDb()
  db.tables.creator_success_reels.set('Mine01', { shortcode: 'Mine01', username: 'up_u1', caption: '', views: 0, analysis, analysis_status: 'ready', category: '기타', visible: false, owner_user_id: 'u1' })
  db.tables.creator_success_reels.set('Wait01', { shortcode: 'Wait01', username: 'x', caption: '', views: 1, analysis: null, analysis_status: 'running', category: '기타', visible: true })
  const resolved = await resolveSources(db, 'u1', { hook: { kind: 'reel', id: 'Mine01' } })
  assert.equal(resolved.hook.label, '@up_u1')
  await assert.rejects(resolveSources(db, 'u2', { hook: { kind: 'reel', id: 'Mine01' } }), /찾을 수 없어요/)
  await assert.rejects(resolveSources(db, 'u1', { hook: { kind: 'reel', id: 'Wait01' } }), /분석이 끝나지/)
})

test('thumbnail copies are 훅ai\'s own copywriting from the topic: no reference is sent, each option names its principle', async () => {
  const db = fakeDb()
  const session = { id: 's9', user_id: 'u1', mode: 'single', sources: { hook: { kind: 'reel', id: 'Aaaaa1' } }, brief: '쿠팡 냉동만두', topic: { title: '쿠팡 냉동만두', facts: [], category: '요리' }, placeholders: [] }
  let seen = '', input = null
  const deps = { db, makeProviders: () => ({ json: async (_op, instructions, context) => { seen = instructions; input = context
    return { questions: [], check: { referenceTraces: [], unprovidedFacts: [] }, plan: { reader: '퇴근 후 저녁이 급한 사람', promise: '5분 저녁 해결' }, options: [{ label: '내 얘기 장면', text: 'a', why: 'w' }, { label: '결과 약속', text: 'b', why: 'w' }, { label: '없는 원칙', text: 'c', why: 'w' }], placeholders: [] } } }) }
  db.tables.creator_success_reels.set('C1', { shortcode: 'C1', recommended: true, cover_title: '다른 분야 커버', category: '살림' })
  db.tables.creator_success_reels.set('C2', { shortcode: 'C2', recommended: true, cover_title: '같은 분야 커버', category: '요리' })
  db.tables.creator_success_reels.set('C3', { shortcode: 'C3', recommended: false, cover_title: '추천 아님', category: '요리' })
  const { value } = await generateStage(deps, session, 'thumbnail')
  assert.deepEqual(input.sources, {}, 'the reference is not sent to the thumbnail stage')
  assert.deepEqual(input.successCovers, ['같은 분야 커버', '다른 분야 커버'], 'proven 추천 covers go along as examples, same field first')
  for (const name of COVER_PRINCIPLE_NAMES) assert.ok(seen.includes(name), name)
  // Principles, not patches: no topic-specific wording or sample sentences in the shared prompts.
  for (const word of ['냉동만두', '방송사고', '쇼호스트', '완판', '선크림']) assert.ok(!seen.includes(word), word)
  assert.deepEqual(value.options.map(o => o.label), ['내 얘기 장면', '결과 약속', ''])
  assert.ok(value.options[0].hint && value.options[2].hint === '')
  assert.deepEqual(value.plan, { terms: [], purpose: '', reader: '퇴근 후 저녁이 급한 사람', promise: '5분 저녁 해결' })
})

test('a draft whose self-check finds reference traces or unprovided facts is rewritten once', async () => {
  const db = fakeDb()
  const session = { id: 's10', user_id: 'u1', mode: 'single', sources: {}, brief: '소재', topic: { title: '소재', facts: [], category: '기타', research: { subject: '', facts: [], viewerQuestions: [], avoid: [], sources: [] }, categoryChecked: true }, placeholders: [] }
  const prompts = []
  const deps = { db, makeProviders: () => ({ json: async (_op, instructions) => { prompts.push(instructions)
    return prompts.length === 1
      ? { questions: [], check: { referenceTraces: ['레퍼런스 장면'], unprovidedFacts: ['지어낸 성과'] }, plan: { reader: 'r', promise: 'p' }, options: [{ label: '결과 약속', text: '첫 초안', why: 'w' }], placeholders: [] }
      : { questions: [], check: { referenceTraces: [], unprovidedFacts: [] }, plan: { reader: 'r', promise: 'p' }, options: [{ label: '결과 약속', text: '고친 안', why: 'w' }], placeholders: [] } } }) }
  const { value } = await generateStage(deps, session, 'thumbnail')
  assert.equal(prompts.length, 2); assert.ok(prompts[1].includes('레퍼런스 장면') && prompts[1].includes('지어낸 성과'))
  assert.equal(value.options[0].text, '고친 안')
})

test('a thumbnail draft that quotes words the student never wrote is rewritten from the original words', async () => {
  const db = fakeDb()
  const session = { id: 's11', user_id: 'u1', mode: 'single', sources: {}, brief: '쿠팡 냉동만두 세일즈', topic: { title: '쿠팡 냉동만두 세일즈', facts: ['세일 기간'], category: '요리', research: { subject: '', facts: [], viewerQuestions: [], avoid: [], sources: [] }, categoryChecked: true }, placeholders: [] }
  const prompts = []
  const deps = { db, makeProviders: () => ({ json: async (_op, instructions) => { prompts.push(instructions)
    return prompts.length === 1
      ? { questions: [], check: { referenceTraces: [], unprovidedFacts: [] }, plan: { terms: [{ word: '세일', meaning: '할인' }], purpose: 'x', reader: 'r', promise: 'p', quotes: ['쿠팡 냉동만두 세일즈'] }, options: [{ label: '결과 약속', text: '첫 초안', why: 'w' }], placeholders: [] }
      : { questions: [], check: { referenceTraces: [], unprovidedFacts: [] }, plan: { terms: [{ word: '세일즈', meaning: '파는 일' }], purpose: '냉동만두를 파는 영상', reader: 'r', promise: 'p', quotes: ['쿠팡 냉동만두 세일즈'] }, options: [{ label: '결과 약속', text: '고친 안', why: 'w' }], placeholders: [] } } }) }
  const { value } = await generateStage(deps, session, 'thumbnail')
  assert.equal(prompts.length, 2, 'the ungrounded quote triggers one rewrite')
  assert.ok(prompts[1].includes('"세일"'), 'a key word cut out of a longer word is flagged')
  assert.deepEqual(value.plan.terms, [{ word: '세일즈', meaning: '파는 일' }])
  assert.equal(value.options[0].text, '고친 안')
  assert.deepEqual(ungroundedQuotes(session, ['쿠팡 냉동만두 세일즈', '냉동 만두', '냉동만두 세일', '세일 기간']), ['냉동만두 세일', '세일 기간'], 'spacing is ignored; a quote that stops mid-word or comes from 훅ai\'s own facts is not the student\'s words')
  assert.deepEqual(ungroundedQuotes({ brief: '냉동만두를 팔아요' }, ['냉동만두']), [], 'a particle after the quote is fine')
  assert.deepEqual(ungroundedQuotes({ brief: '추천', topic: { research: { facts: ['수납함은 3,000원이다.'], reviews: ['핸드워시는 "다 쓰면 바로 다시 사게" 된다고 했다.'] } } }, ['다 쓰면 바로 다시 사게', '3,000원', '반값']), ['반값'], 'what the research found, reviews included, is a source a cover may quote')
  assert.deepEqual(ungroundedQuotes({ brief: '추천', topic: { facts: ['picks: 훅ai 재량(수강생이 맡김) — 알아서 해주세요', '훅ai가 정리한 요약'] } }, ['picks: 훅ai 재량(수강생이 맡김) — 알아서 해주세요', '알아서 해주세요', '정리한 요약']), ['정리한 요약'], 'the note of an answer left to 훅ai is the student\'s answer; the rest of topic.facts is still 훅ai\'s summary')
  assert.deepEqual(ungroundedQuotes({ brief: '다이소 추천', topic: { category: '살림' } }, ['살림', '살림 꿀팁']), ['살림 꿀팁'], 'the field the plan is filed under may be named on the cover')
})

test('a chat revision is written before it is described, and one that misses a student\'s condition is rewritten once', async () => {
  const db = fakeDb()
  const calls = []
  const draft = (text, met) => ({ proposal: { has: true, text, onScreen: '', lines: [], hashtags: [], requests: [{ condition: '단어는 한 번만', evidence: text, met }], summary: 's' }, reply: 'r', chips: [] })
  const makeProviders = () => ({ json: async (op, instructions, _input, _frames, schema) => { calls.push({ instructions, schema }); return calls.length === 1 ? draft('첫 결과', false) : draft('고친 결과', true) } })
  const session = { id: 's1', user_id: 'u1', mode: 'single', sources: {}, stage: 'thumbnail', brief: 'b', topic: { title: 't' }, thumbnail: { options: [{ text: 'a' }], chosen: 0 } }
  const revised = await chat({ db, makeProviders }, session, [], '그 단어는 한 번만 써줘')
  assert.equal(calls.length, 2)
  assert.match(calls[1].instructions, /단어는 한 번만/)
  assert.equal(revised.meta.proposal.text, '고친 결과')
  assert.deepEqual(Object.keys(calls[0].schema.properties), ['reading', 'proposal', 'reply', 'chips'], 'the message is read first, and the reply is written after the revision')
  const p = Object.keys(calls[0].schema.properties.proposal.properties)
  assert.ok(p.indexOf('requests') > p.indexOf('text') && p.indexOf('summary') > p.indexOf('requests'), 'the check reads the finished text')
})

test('first lines and scripts are written by the script principles, with the formulas success reels proved, and a line viewers would swipe on is rewritten', async () => {
  const { SCRIPT_PRINCIPLES, HOOK_PRINCIPLES } = await import('../src/creator-tools/studio/copy-principles.js')
  const db = fakeDb()
  const calls = []
  const line = (part, spoken) => ({ part, spoken, onScreen: '', seconds: 3 })
  const draft = risks => ({ questions: [], check: { referenceTraces: [], unprovidedFacts: [], swipeRisks: risks }, options: [{ label: 'a', why: 'w', lines: [line('hook', '첫 줄'), line('body', '둘째 줄'), line('cta', '끝')] }], placeholders: [] })
  const deps = { db, makeProviders: () => ({ json: async (op, instructions, input, _frames, _schema, shared) => { if (op !== 'studio-script') return { weak: [] }
    calls.push({ instructions, input, shared }); return calls.length === 1 ? draft(['쓰는 모습 보여드릴게요: 예고만 함']) : draft([]) } }) }
  // (A reference too short to follow sentence by sentence: the one call that writes the versions is still read, since
  // its first version follows the reference.  Without a reference the versions are written once.)
  db.tables.creator_success_reels.get('Aaaaa1').analysis = { ...analysis, transcript: { korean: '오늘도 잘 먹었습니다', source: 'audio' } }
  const session = { id: 's1', user_id: 'u1', mode: 'single', sources: { structure: { kind: 'reel', id: 'Aaaaa1' } }, brief: 'b', topic: { title: 't', facts: [], category: '피부', research: { subject: '', facts: [], viewerQuestions: [], avoid: [], sources: [] }, categoryChecked: true }, hook: { options: [{ spoken: '첫 줄' }], chosen: 0 }, placeholders: [] }
  const { value } = await generateStage(deps, session, 'script')
  for (const p of SCRIPT_PRINCIPLES) assert.ok(calls[0].instructions.includes(p.name), p.name)
  assert.ok(calls[0].shared.provenFormulas.structures.length > 0, 'the 공식 사전 goes along even before reels are filed')
  assert.ok(calls[0].shared.storyTemplates.length > 0 && !('storyTemplates' in calls[0].input), 'the 공식 사전 travels apart from the plan context, so it can be cached for every student')
  assert.deepEqual(calls[1].shared, calls[0].shared, 'a rewrite sends the same 공식 사전, byte for byte')
  assert.equal(calls.length, 2, 'a line left that viewers would swipe on triggers one rewrite')
  assert.match(calls[1].instructions, /예고만 함/)
  assert.equal(value.options.length, 1)
  for (const word of ['피지', '선크림', '냉동만두']) assert.ok(!calls[0].instructions.includes(word), word)
  assert.ok(HOOK_PRINCIPLES.length >= 4)
})

test('what the search brought back beside the topic is taken out before the plan sees it; a product keeps everything found about it', async () => {
  const { researchTopic } = await import('../src/creator-tools/studio/research.js')
  const client = () => ({ responses: { create: async ({ input }) => ({ output_text: JSON.stringify({ findings: /흔히 잘못 알고/.test(input.split('\n')[1]) ? []
    : [{ text: '수익원을 협찬 하나에 두지 않고 공동구매·구독으로 나눈다', source: 'https://a.example.com/1', official: false }, { text: '대가를 받으면 광고 표시를 해야 하므로 이것이 꾸준히 버는 사람의 특징이다', source: 'https://b.example.com/2', official: true }] }), output: [] }) } })
  const summaries = []
  const providers = kind => ({ call: (_p, _op, fn) => fn(), json: async (op, _i, input) => op === 'studio-research-kind' ? { kind, subject: 's', searchName: 's' }
    : (summaries.push(input), { viewerQuestions: [], avoid: [], unconfirmed: [], offTopic: [1] }) })
  const session = { id: 's30', brief: '인스타로 꾸준히 돈 버는 사람들의 특징', topic: { title: '인스타로 꾸준히 돈 버는 사람들의 특징', facts: [] } }
  const info = await researchTopic(providers('information'), session, { client, readPage: async () => '' })
  assert.deepEqual(info.facts, ['(경험담·커뮤니티 글) 수익원을 협찬 하나에 두지 않고 공동구매·구독으로 나눈다'])
  assert.equal(summaries[0].topic, '인스타로 꾸준히 돈 버는 사람들의 특징', 'the second reader is told what the topic asks')
  assert.deepEqual(summaries[0].facts.map(f => f.n), [0, 1])
  const product = await researchTopic(providers('product'), session, { client, readPage: async () => '' })
  assert.equal(product.facts.length, 2)
})

test('a finding restated past what its page says is put back to the page\'s own sentence, or left out', async () => {
  const { researchTopic, synthesisPrompt, synthesisSchema } = await import('../src/creator-tools/studio/research.js')
  const facts = [
    { text: '부양가족 소득기준 초과 여부는 1~10월 소득으로만 판단한다', quote: '소득기준 초과 부양가족 명단은 1~10월(근로소득은 상반기) 소득을 기준으로 제공됩니다', source: 'https://tax.example.com/a', official: true },
    { text: '간소화에 없는 자료는 발급기관에서 받아 회사에 낸다', quote: '간소화에서 제공하지 않는 자료는 발급기관에서 직접 발급받아 회사에 제출합니다', source: 'https://tax.example.com/b', official: true },
    { text: '원문 문장이 없는 내용', source: 'https://tax.example.com/c', official: true }]
  const reviews = [{ text: '무엇에 대한 말인지 알 수 없는 후기', quote: '그렇게 했더니 됐어요', source: 'https://blog.example.com/1', official: false }, { text: '일괄제공을 써도 안경비는 빠져 있었다', quote: '일괄제공을 썼는데 안경비는 빠져 있었어요', source: 'https://blog.example.com/2', official: false }]
  const asked = []
  const client = () => ({ responses: { create: async ({ input }) => (asked.push(input), { output_text: JSON.stringify({ findings: /흔히 잘못 알고/.test(input.split('\n')[1]) ? reviews : facts }), output: [] }) } })
  const summaries = []
  const providers = { call: (_p, _op, fn) => fn(), json: async (op, _i, input) => op === 'studio-research-kind' ? { kind: 'information', subject: '연말정산', named: true, searchName: '연말정산' }
    : (summaries.push(input), summaries.length === 1 ? Promise.reject(Object.assign(new Error('busy'), { status: 529 })) : { viewerQuestions: [], avoid: [], unconfirmed: [], offTopic: [], misread: [
      { part: 'facts', n: 0, text: '소득기준 초과 부양가족 명단은 1~10월(근로소득은 상반기) 소득을 기준으로 제공된다' },
      { part: 'facts', n: 2, text: '원문 문장이 없는 항목은 고치지 않는다' },
      { part: 'reviews', n: 0, text: '' }] }) }
  const research = await researchTopic(providers, { id: 's31', brief: '연말정산', topic: { title: '연말정산', facts: [] } }, { client, readPage: async () => '' })
  assert.match(asked[0], /"quote":"그 내용이 적힌 원문의 문장을 고치지 않고 그대로"/, 'the searcher gives the page\'s own sentence with each finding')
  assert.equal(summaries.length, 2, 'a summary call that fails once is asked again, so the findings are not let through unread')
  assert.equal(summaries[0].facts[0].quote, facts[0].quote, 'the reader sees each fact beside its sentence')
  assert.deepEqual(summaries[0].reviews[1], { n: 1, text: reviews[1].text, quote: reviews[1].quote })
  assert.deepEqual(research.facts, ['소득기준 초과 부양가족 명단은 1~10월(근로소득은 상반기) 소득을 기준으로 제공된다', facts[1].text, facts[2].text], 'the restated fact says what its sentence says; a fact with no sentence is left as found')
  assert.deepEqual(research.reviews, [reviews[1].text], 'a review whose sentence does not say what it is about is left out')
  assert.deepEqual(research.reviewSources, ['https://blog.example.com/2'], 'sources stay in step with what is kept')
  assert.deepEqual(research.factSources, facts.map(f => f.source))
  assert.deepEqual(research.factQuotes, [facts[0].quote, facts[1].quote, ''], 'the sentence each fact was read from is kept beside it')
  assert.deepEqual(research.reviewQuotes, [reviews[1].quote])
  assert.match(synthesisPrompt, /misread: facts와 reviews의 항목마다 text를 quote/)
  assert.ok(synthesisSchema.required.includes('misread'))
})

test('picks the student leaves to 훅ai are filled with the real names the research found, never with the speaker\'s own results', async () => {
  const { ASK_RULE } = await import('../src/creator-tools/studio/engine.js')
  assert.match(ASK_RULE, /맡긴 것이 영상의 알맹이가 될 대상[^.]*이면, 알맹이 자리를 비우거나 이름 없이 가리키는 말로 넘기지 않습니다/)
  assert.match(ASK_RULE, /research에 있는 실제 대상 가운데 주제에 맞는 것을 훅ai가 골라 이름으로 말하고/)
  assert.match(ASK_RULE, /화자가 직접 겪어야만 말할 수 있는 것[^.]*은 지어내지 않고/)
})

test('a topic that picks among many products is looked up for real candidates by name and for what buyers say of them', async () => {
  const { researchTopic, kindPrompt, TOPIC_KINDS } = await import('../src/creator-tools/studio/research.js')
  assert.ok(TOPIC_KINDS.includes('picks'))
  assert.match(kindPrompt, /실제 제품·장소의 이름이 나와야 하면 experience가 아니라 picks/, 'told as the speaker\'s own story, it still needs names')
  const scopes = []
  const searches = []
  const client = () => ({ responses: { create: async ({ input }) => { searches.push(input.split('\n')[1]); scopes.push(input.split('\n')[2])
    return { output_text: JSON.stringify({ findings: /사서 써 본/.test(input.split('\n')[1]) ? [{ text: '칸막이 정리함은 서랍 치수를 재고 사야 한다는 후기가 많다', source: 'https://blog.example.com/r', official: false }]
      : [{ text: '칸막이 정리함 2,000원: 서랍 안을 칸으로 나눈다', source: 'https://shop.example.com/1', official: true }, { text: '배수구 거름망 1,000원: 30매', source: 'https://seller.example.com/2', official: false }] }), output: [] } } } })
  const providers = { call: (_p, _op, fn) => fn(), json: async op => op === 'studio-research-kind' ? { kind: 'picks', subject: '살림 용품 추천', searchName: '생활용품 매장' }
    : { viewerQuestions: [], avoid: [], unconfirmed: [], offTopic: [1] } }
  const research = await researchTopic(providers, { id: 's40', brief: '사서 써 본 살림 용품 추천', topic: { title: '한 달 뒤에도 쓰는 살림 용품', facts: [] } }, { client, readPage: async () => '' })
  assert.equal(research.kind, 'picks')
  assert.equal(searches.length, 2)
  assert.match(searches[0], /정확한 이름, 가격/); assert.match(searches[1], /사서 써 본/)
  assert.ok(scopes.every(line => /범위\(어디에서 파는 것인지/.test(line) && !/주제가 묻는 것에 답이 되는 내용만/.test(line)), 'a candidate has to be in the range the topic picks from; no page states the topic\'s answer')
  assert.deepEqual(research.facts, ['칸막이 정리함 2,000원: 서랍 안을 칸으로 나눈다', '(판매처·후기 정보) 배수구 거름망 1,000원: 30매'], 'every candidate found stays, each marked by where it was read')
  assert.deepEqual(research.reviews, ['칸막이 정리함은 서랍 치수를 재고 사야 한다는 후기가 많다'])
})

test('before the first draft 훅ai sets the field and looks the topic up once by kind (a product: its sales page and real buyers\' reviews); later stages reuse it', async () => {
  const { prepareTopic, researchTopic } = await import('../src/creator-tools/studio/research.js')
  const db = fakeDb()
  db.tables.studio_sessions.set('s20', { id: 's20' })
  const searches = []
  const client = () => ({ responses: { create: async ({ tools, input }) => { searches.push(input); assert.equal(tools[0].type, 'web_search'); assert.match(input, /수강생이 붙인 링크에서 읽은 내용/)
    const reviews = /후기/.test(input.split('\n')[1])
    return { output_text: JSON.stringify({ findings: reviews ? [{ text: '전용 스크래퍼가 편하다는 후기가 많다', source: 'https://blog.example.com/r', official: false }]
      : [{ text: '본품에 전용 스크래퍼가 들어 있다', source: 'https://brand.example.com/p', official: true }, { text: '면봉으로 닦는다', source: 'https://seller.example.com/x', official: false }] }), output: [] } } } })
  const providers = { call: (_p, _op, fn) => fn(), json: async op => op === 'studio-research-kind' ? { kind: 'product', subject: '피지 연화 제품', searchName: '일소 피지연화제' }
    : op === 'studio-research-summary' ? { viewerQuestions: ['매일 써도 되나'], avoid: ['모공이 사라진다'], unconfirmed: [] } : { category: '피부' } }
  const session = { id: 's20', brief: '내돈내산 피지템 https://shop.example.com/item?1', topic: { title: '피지템', facts: [], category: '기타' } }
  const research = await researchTopic(providers, session, { client, readPage: async () => '상품 상세 내용' })
  assert.equal(searches.length, 2, 'a product is searched twice: its sales page and its buyers\' reviews')
  assert.equal(research.kind, 'product')
  assert.deepEqual(research.facts, ['본품에 전용 스크래퍼가 들어 있다', '(판매처·후기 정보) 면봉으로 닦는다'], 'a seller\'s wording is marked so it is not taken as the maker\'s')
  assert.deepEqual(research.reviews, ['전용 스크래퍼가 편하다는 후기가 많다'])
  assert.deepEqual(research.viewerQuestions, ['매일 써도 되나'])
  assert.ok(research.sources.some(s => s.url === 'https://brand.example.com/p') && research.sources.some(s => s.url === 'https://shop.example.com/item?1'))
  const prepared = await prepareTopic({ db }, { ...session, topic: { ...session.topic, research } }, providers)
  assert.equal(prepared.topic.category, '피부', 'a topic taken from the brief gets its field')
  assert.equal(searches.length, 2, 'research already on the topic is not repeated')
  assert.equal(db.tables.studio_sessions.get('s20').topic.category, '피부')
})

test('a topic confirmed while 훅ai was still looking things up is kept', async () => {
  const { prepareTopic } = await import('../src/creator-tools/studio/research.js')
  const db = fakeDb()
  // The plan was read before the student confirmed a topic; the topic was saved during the lookup.
  db.tables.studio_sessions.set('s21', { id: 's21', topic: { title: '확정한 주제', facts: ['사실'] } })
  const providers = { json: async () => ({ category: '요리' }) }
  const prepared = await prepareTopic({ db }, { id: 's21', brief: 'b', topic: null }, providers, { research: false })
  assert.deepEqual(db.tables.studio_sessions.get('s21').topic, { title: '확정한 주제', facts: ['사실'], category: '요리', categoryChecked: true })
  assert.equal(prepared.topic.title, '확정한 주제')
})

test('a cover may quote what 훅ai researched as well as what the student wrote', () => {
  const session = { brief: '내돈내산 피지템', topic: { title: '피지템', research: { subject: '피지 연화 제품', facts: ['화장솜에 적셔 10분 올려 두는 제품'], viewerQuestions: [] } } }
  assert.deepEqual(ungroundedQuotes(session, ['10분 올려 두는', '내돈내산', '모공이 사라지는']), ['모공이 사라지는'])
})

test('the student\'s own words and the slang viewers really use are kept, only jargon is made plain', async () => {
  const { HOOKAI_SYSTEM } = await import('../src/creator-tools/studio/persona.js')
  assert.match(HOOKAI_SYSTEM, /실제로 즐겨 쓰는 말/)
  assert.match(HOOKAI_SYSTEM, /전문 용어뿐/)
  for (const word of ['내돈내산', '찐템', '찐꿀템']) assert.ok(!HOOKAI_SYSTEM.includes(word), word)
})

test('every finished line has to make sense on its own, even when it follows a formula', async () => {
  const { HOOKAI_SYSTEM } = await import('../src/creator-tools/studio/persona.js')
  const { HOOK_PRINCIPLES } = await import('../src/creator-tools/studio/copy-principles.js')
  assert.match(HOOKAI_SYSTEM, /따로 떼어 읽어도 말이 돼야/)
  assert.ok(HOOK_PRINCIPLES.some(p => /말이 돼야/.test(p)))
})

test('suggested answers are held to the plan-quality rule everywhere 훅ai offers them, and research follows the text it was done for', async () => {
  const { researchFresh } = await import('../src/creator-tools/studio/research.js')
  const db = fakeDb()
  const seen = []
  const makeProviders = () => ({ json: async (op, instructions) => { seen.push(instructions); return op === 'studio-topic'
    ? { reply: 'r', chips: [], proposals: [], topic: { ready: false, title: '', angle: '', promise: '', facts: [], audience: '', category: '' } }
    : { proposal: { has: false, text: '', onScreen: '', lines: [], hashtags: [], requests: [], summary: '' }, reply: 'r', chips: [] } } })
  const fresh = { research: { brief: 'b', facts: [] }, categoryChecked: true }
  await chat({ db, makeProviders }, { id: 's1', user_id: 'u1', mode: 'topic', sources: {}, stage: 'topic', brief: 'b', topic: fresh }, [], '주제 제안해줘')
  await chat({ db, makeProviders }, { id: 's1', user_id: 'u1', mode: 'topic', sources: {}, stage: 'script', brief: 'b', topic: { title: 't', ...fresh }, script: { options: [{ lines: [] }], chosen: 0 } }, [], '더 짧게')
  assert.match(seen[0], /누르기만 해도 기획안이 강해지는 답/)
  assert.match(seen[1], /가장 약한 곳/)
  assert.ok(!/더 친근하게/.test(seen[1]), 'no generic sample requests in the prompt')
  assert.equal(researchFresh({ brief: 'b', topic: fresh }), true)
  assert.equal(researchFresh({ brief: '다른 글', topic: fresh }), false, 'rewriting the text calls for new research')
})

test('what the student wrote is read into a topic and separate how-to requests; a request added to the same reel keeps what was made', async () => {
  const { readBrief } = await import('../src/creator-tools/studio/research.js')
  let asked = null
  const providers = { json: async (op, _prompt, input) => { asked = { op, input }; return { subject: '  고명환 작가가 말하는 인생을 바꾸는 책  ', requests: ['대본은 30초 안으로', ' '], sameSubject: true } } }
  const reading = await readBrief(providers, { brief: '고명환 작가 책 이야기\n대본은 30초 안으로', previousTopic: '고명환 작가가 추천하는 책', previousBrief: '고명환 작가 책 이야기' })
  assert.deepEqual(reading, { subject: '고명환 작가가 말하는 인생을 바꾸는 책', requests: ['대본은 30초 안으로'], sameSubject: true })
  assert.equal(asked.op, 'studio-brief-reading')
  // With no earlier topic there is nothing to be the same as.
  assert.equal((await readBrief(providers, { brief: '고명환 작가 책 이야기' })).sameSubject, false)
  const row = { title: '고명환 작가가 추천하는 책', topic: { title: '고명환 작가가 추천하는 책', brief: '고명환 작가 책 이야기' }, hook: { a: 1 }, script: { b: 2 } }
  const kept = topicPatch(row, { ...row.topic, brief: '고명환 작가 책 이야기\n대본은 30초 안으로', requests: ['대본은 30초 안으로'] }, { keep: true })
  assert.equal('script' in kept, false, 'the script made for the same reel stays')
  assert.equal(kept.topic.requests[0], '대본은 30초 안으로')
  assert.equal(topicPatch(row, { title: '다른 주제', brief: '다른 내용' }).script, null, 'a different reel still starts over')
})

test('the 공식 사전 goes to Claude as its own hour-long cached block ahead of the instructions', async () => {
  const saved = { key: process.env.ANTHROPIC_API_KEY, model: process.env.CREATOR_STUDIO_MODEL }
  process.env.ANTHROPIC_API_KEY = 'test-key'
  process.env.CREATOR_STUDIO_MODEL = 'claude-sonnet-5-5'
  const { createProviders } = await import('../src/creator-tools/providers.js')
  const { getAnthropicClient } = await import('../src/lib/anthropic.js')
  const sent = []
  const stream = getAnthropicClient().beta.messages.stream
  getAnthropicClient().beta.messages.stream = body => { sent.push(body); return { finalMessage: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"ok":true}' }] }) } }
  try {
    const providers = createProviders({ job: { id: null }, db: { from: () => ({ insert: async () => ({ error: null }) }) }, redis: { get: async () => 0, incr: async () => 1, expire: async () => {}, del: async () => {} } })
    const shared = { storyTemplates: [{ title: '경험담' }] }
    await providers.json('studio-script', '1안 지시', { topic: 'a' }, [], null, shared)
    await providers.json('studio-script', '고쳐 쓰는 지시', { topic: 'a' }, [], null, shared)
    const [first, second] = sent
    assert.equal(first.system.length, 2)
    assert.deepEqual(first.system[0].cache_control, { type: 'ephemeral', ttl: '1h' })
    assert.ok(first.system[0].text.includes('"storyTemplates"') && first.system[1].text.startsWith('1안 지시'))
    assert.equal(first.system[0].text, second.system[0].text, 'every call with different instructions starts with the same cached block')
    assert.ok(!first.messages[0].content.includes('storyTemplates'), 'the plan context no longer carries it')
    await providers.json('studio-topic', '주제 지시', { topic: 'a' })
    assert.equal(sent[2].system.length, 1, 'calls without shared material are unchanged')
  } finally {
    getAnthropicClient().beta.messages.stream = stream
    process.env.ANTHROPIC_API_KEY = saved.key ?? ''
    if (saved.model === undefined) delete process.env.CREATOR_STUDIO_MODEL; else process.env.CREATOR_STUDIO_MODEL = saved.model
    if (saved.key === undefined) delete process.env.ANTHROPIC_API_KEY
  }
})

test('[취소] while a stage is being written returns the plan to the screen before the press, and the late result is dropped', async () => {
  const { cancelStage } = await import('../src/creator-tools/studio/engine.js')
  const db = fakeDb()
  db.tables.studio_sessions.set('s1', { id: 's1', user_id: 'u1', mode: 'topic', sources: {}, stage: 'thumbnail', thumbnail: { options: [{ text: '커버' }], chosen: 0 }, topic: { title: '선크림 3개 판정', facts: [], research: { subject: '', facts: [], viewerQuestions: [], avoid: [], sources: [] }, categoryChecked: true }, job_status: 'idle', placeholders: [], ask: null })
  let open
  const gate = new Promise(resolve => { open = resolve })
  const jobs = []
  const deps = { db, schedule: (_k, task) => { const p = task(); jobs.push(p); return p }, makeProviders: () => ({ json: async () => { await gate
    return { questions: [], options: [{ label: '판정', why: 'w', lines: [{ part: 'hook', spoken: '안 사요.', onScreen: '', seconds: 3 }, { part: 'body', spoken: '사요.', onScreen: '', seconds: 5 }] }], placeholders: [] } } }) }
  await startStage(deps, db.tables.studio_sessions.get('s1'), 'script')
  assert.equal(db.tables.studio_sessions.get('s1').job_status, 'running')
  const back = await cancelStage(deps, db.tables.studio_sessions.get('s1'))
  assert.equal(back.stage, 'thumbnail', 'moving on to a new stage goes back to the one before it')
  assert.equal(back.job_status, 'idle')
  open(); await Promise.all(jobs)
  const after = db.tables.studio_sessions.get('s1')
  assert.equal(after.script, undefined, 'the job finished after the cancel writes nothing')
  assert.equal(after.stage, 'thumbnail'); assert.equal(after.job_status, 'idle')
  // Making a stage again and cancelling keeps that stage and its current version.
  const again = await startStage(deps, after, 'thumbnail', { force: true })
  const kept = await cancelStage(deps, { ...after, ...again })
  assert.equal(kept.stage, 'thumbnail'); assert.equal(db.tables.studio_sessions.get('s1').thumbnail.options[0].text, '커버')
  await Promise.all(jobs)
  // Cancelling a stage reached by skipping returns past the skipped stage to the last one made.
  const skippedTo = { ...db.tables.studio_sessions.get('s1'), script: { options: [] }, filming: undefined, stage: 'caption', job_status: 'running', job_stage: 'caption' }
  db.tables.studio_sessions.set('s1', skippedTo)
  assert.equal((await cancelStage(deps, skippedTo)).stage, 'script', 'the skipped 촬영·편집 has nothing to show, so it goes back to the script')
})

test('a link whose earlier try brought nothing back is read again; one already read or still being read is not', () => {
  const failed = { source: 'upload-link', analysis_status: 'failed', thumbnail_path: null, source_path: null }
  assert.equal(linkUnread(failed), true, 'nothing is known about the post yet, not even reel or carousel')
  assert.equal(linkUnread({ ...failed, thumbnail_path: 'covers/a.jpg' }), false, 'the post was read; only its analysis failed')
  assert.equal(linkUnread({ ...failed, analysis_status: 'running' }), false, 'the first read is still under way')
  assert.equal(linkUnread({ ...failed, source: 'collector' }), false, 'a collected reel is not a pasted link')
  assert.equal(linkUnread({ source: 'upload-youtube', analysis_status: 'failed', source_path: null }, true), true)
  assert.equal(linkUnread({ source: 'upload-youtube', analysis_status: 'ready', source_path: 'videos/a.mp4' }, true), false)
})

test('a revision from the chat is applied where the plan is; a caption or cover the plan never had is made from it', () => {
  const caption = { stage: 'caption', summary: '처음부터 정리', text: '1분 4동작, 저장해 두세요', hashtags: ['스트레칭'] }
  // The caption stage was skipped and the plan finished: the caption 훅ai wrote in the chat becomes the plan's caption.
  const made = proposalPatch({ stage: 'done', caption: null, script: { options: [], chosen: 0 } }, caption)
  assert.deepEqual(made, { caption: { options: [], chosen: 0, edited: { text: '1분 4동작, 저장해 두세요', hashtags: ['스트레칭'] }, history: [] } })
  // An existing caption keeps its options, and the version it replaces goes to the saved versions.
  const before = { options: [{ text: '처음 캡션', hashtags: [] }], chosen: 0, edited: null }
  const revised = proposalPatch({ stage: 'caption', caption: before }, caption).caption
  assert.equal(revised.options.length, 1)
  assert.equal(revised.edited.text, '1분 4동작, 저장해 두세요')
  assert.equal(revised.history[0].value.text, '처음 캡션')
  const cover = proposalPatch({ stage: 'done', thumbnail: null }, { stage: 'thumbnail', text: '자기 전 1분', summary: '' }).thumbnail
  assert.deepEqual([cover.custom, cover.applied.text, cover.options, cover.history], ['자기 전 1분', '자기 전 1분', [], []])
  // A revision for another stage than the one the plan is at, or for a script the plan does not have, is not applied.
  assert.equal(proposalPatch({ stage: 'script', script: { options: [] }, caption: null }, caption), null)
  assert.equal(proposalPatch({ stage: 'done', script: null }, { stage: 'script', lines: [{ spoken: '하나' }] }), null)
  assert.equal(proposalPatch({ stage: 'done' }, null), null)
})

test('what the student sets straight in chat is saved on the topic and every later stage reads the plan through it', async () => {
  const db = fakeDb()
  const research = { subject: '인스타를 안 하는 이유', facts: ['x'], viewerQuestions: [], avoid: [], sources: [] }
  db.tables.studio_sessions.set('s1', { id: 's1', user_id: 'u1', mode: 'topic', sources: {}, stage: 'thumbnail', brief: '15년째 돈 버는 언니 입장에서 왜 인스타 안하는지', topic: { title: '언니가 인스타를 안 하는 이유', facts: [], category: '부업', research, categoryChecked: true },
    thumbnail: { options: [{ text: '인스타는 안 해요' }], chosen: 0, plan: { terms: [{ word: '인스타 안하는', meaning: '인스타를 하지 않는다는 뜻' }], purpose: 'p' } }, job_status: 'idle', placeholders: [] })
  const seen = []
  const makeProviders = () => ({ json: async (op, _i, input) => { seen.push({ op, input })
    return { reading: { request: '컨셉을 바로잡아 달라', corrected: true, said: '인스타로 돈 버는 언니가 시청자에게 왜 인스타를 안 하냐고 묻는 영상', title: '인스타로 돈 버는 언니가 묻는다, 왜 안 해요' },
      proposal: { has: true, text: '인스타 왜 안 해요', onScreen: '', lines: [], hashtags: [], requests: [], summary: 's' }, reply: 'r', chips: [] } } })
  const reply = await chat({ db, makeProviders }, db.tables.studio_sessions.get('s1'), [], '언니가 안 하는 게 아니라, 사람들에게 왜 안 하냐고 묻는 컨셉이야')
  assert.equal(reply.meta.proposal.text, '인스타 왜 안 해요')
  assert.ok(seen[0].input.briefReading, 'until the student says otherwise, the cover-stage reading is followed')
  const topic = db.tables.studio_sessions.get('s1').topic
  assert.equal(topic.title, '인스타로 돈 버는 언니가 묻는다, 왜 안 해요', 'the topic itself is rewritten in the corrected meaning')
  assert.deepEqual(topic.corrections, ['인스타로 돈 버는 언니가 시청자에게 왜 인스타를 안 하냐고 묻는 영상'])
  assert.equal(topic.research, undefined, 'research done for the misread topic is dropped, so the next stage looks the right thing up')
  // The next message (and every stage) gets the correction, and no longer the reading that was wrong.
  const next = []
  await chat({ db, makeProviders: () => ({ json: async (_op, _i, input) => { next.push(input); return { reading: { request: '', corrected: false, said: '', title: '' }, proposal: { has: false, text: '', onScreen: '', lines: [], hashtags: [], requests: [], summary: '' }, reply: 'r', chips: [] } } }) }, db.tables.studio_sessions.get('s1'), [], '더 짧게')
  assert.deepEqual(next[0].corrections.items, topic.corrections)
  assert.equal(next[0].briefReading, null)
  assert.equal(db.tables.studio_sessions.get('s1').topic.corrections.length, 1, 'a request about wording is not a correction')
})

test('a typed answer that says the question itself is wrong ends the questions, and the stage is written again under the corrected meaning', async () => {
  const db = fakeDb()
  db.tables.studio_sessions.set('s1', { id: 's1', user_id: 'u1', mode: 'topic', sources: {}, stage: 'script', brief: 'b', topic: { title: '언니가 인스타를 안 하는 이유', facts: [], askedStages: ['script'], research: { subject: '', facts: [], viewerQuestions: [], avoid: [], sources: [] }, categoryChecked: true }, job_status: 'idle', placeholders: [],
    ask: { stage: 'script', index: 0, questions: [{ key: 'reason', question: '인스타를 안 하는 진짜 이유가 뭐예요?', chips: ['시간이 없어서', '알아서 해주세요'] }, { key: 'channel', question: '지금은 어디서 버세요?', chips: [] }] } })
  const ops = [], jobs = []
  const deps = { db, schedule: (_k, task) => { const p = task(); jobs.push(p); return p }, makeProviders: () => ({ json: async (op, instructions, input) => { ops.push({ op, instructions, input })
    if (op === 'studio-answer-reading') return input.answer.includes('아니야') ? { corrected: true, said: '인스타로 돈 버는 언니가 왜 안 하냐고 묻는 영상', title: '이 좋은 인스타, 왜 안 해요' } : { corrected: false, said: '', title: '' }
    if (op === 'studio-script-content') return { weak: [] }
    return { questions: [], options: [{ label: 'a', why: 'w', lines: [{ part: 'hook', spoken: '하나', onScreen: '', seconds: 3 }, { part: 'body', spoken: '둘', onScreen: '', seconds: 3 }] }], placeholders: [] } } }) }
  const reply = await answerAsk(deps, db.tables.studio_sessions.get('s1'), '인스타를 안 하는 게 아니야. 나는 하고 있어.'); await Promise.all(jobs)
  assert.equal(reply.resumed, true); assert.match(reply.reply.content, /잘못 이해/)
  assert.equal(reply.reply.content, '제가 잘못 이해했네요. "이 좋은 인스타, 왜 안 해요"(으)로 다시 잡았어요. 이 뜻으로 다시 만들게요.', 'the reader\'s working note (said) is not shown to the student')
  const done = db.tables.studio_sessions.get('s1')
  assert.equal(done.ask, null, 'the second question, written under the misreading, is not asked')
  assert.equal(done.topic.title, '이 좋은 인스타, 왜 안 해요'); assert.equal(done.topic.corrections.length, 1)
  assert.deepEqual(done.topic.facts, [], 'a correction is not filed as the answer to the question')
  const write = ops.find(o => o.op === 'studio-script')
  assert.ok(!write.instructions.includes('이번에는 질문하지 않습니다'), '훅ai may ask once more, now under the right reading')
  assert.deepEqual(write.input.corrections.items, done.topic.corrections)
  assert.equal(done.script.options[0].lines[0].spoken, '하나')
  // A suggested answer pressed as is, and "알아서", are answers: nothing is read for a correction.
  db.tables.studio_sessions.set('s2', { ...db.tables.studio_sessions.get('s1'), id: 's2', script: undefined, topic: { title: 't', facts: [], askedStages: ['script'] }, ask: { stage: 'script', index: 0, questions: [{ key: 'reason', question: 'q', chips: ['시간이 없어서', '알아서 해주세요'] }, { key: 'k2', question: 'q2', chips: [] }] } })
  ops.length = 0
  const chip = await answerAsk(deps, db.tables.studio_sessions.get('s2'), '시간이 없어서')
  assert.equal(chip.resumed, false); assert.equal(ops.length, 0)
  assert.deepEqual(db.tables.studio_sessions.get('s2').topic.facts, ['reason: 시간이 없어서'])
})

test('a script line that tells the viewer nothing new is named by an independent read and the script is written again', async () => {
  const db = fakeDb()
  const calls = []
  const line = (part, spoken) => ({ part, spoken, onScreen: '', seconds: 3 })
  const draft = body => ({ questions: [], check: { referenceTraces: [], unprovidedFacts: [], swipeRisks: [] }, options: [{ label: 'a', why: 'w', lines: [line('hook', '첫 줄'), line('body', body), line('cta', '끝')] }], placeholders: [] })
  const deps = { db, makeProviders: () => ({ json: async (op, instructions, input) => { calls.push({ op, instructions, input })
    if (op === 'studio-script-content') return { weak: input.scripts[0].includes('규칙을 지킵니다') ? [{ line: '규칙을 지킵니다', why: '약속의 답이 아닌 주변 정보' }] : [] }
    return calls.filter(c => c.op === 'studio-script').length === 1 ? draft('규칙을 지킵니다') : draft('반응 좋았던 영상은 첫 3초만 따로 다시 봅니다') } }) }
  // (With a reference too short to follow sentence by sentence, the versions are written in one call and that call is read.)
  db.tables.creator_success_reels.get('Aaaaa1').analysis = { ...analysis, transcript: { korean: '오늘도 잘 먹었습니다', source: 'audio' } }
  const session = { id: 's1', user_id: 'u1', mode: 'single', sources: { structure: { kind: 'reel', id: 'Aaaaa1' } }, brief: 'b', topic: { title: '꾸준히 버는 사람들의 특징', facts: [], category: '부업', research: { subject: '', facts: [], viewerQuestions: [], avoid: [], sources: [] }, categoryChecked: true },
    thumbnail: { options: [{ text: 'x' }], chosen: 0, plan: { terms: [], purpose: 'p', reader: '부업을 시작한 사람', promise: '꾸준히 버는 사람들이 실제로 하는 일' } }, placeholders: [] }
  const { value } = await generateStage(deps, session, 'script')
  assert.deepEqual(calls.map(c => c.op), ['studio-script', 'studio-script-content', 'studio-script'])
  assert.equal(calls[1].input.promise, '꾸준히 버는 사람들이 실제로 하는 일', 'the read judges the lines against what the reel promised its viewer')
  assert.match(calls[2].instructions, /알맹이가 약한 줄 "규칙을 지킵니다"/)
  assert.equal(value.options[0].lines[1].spoken, '반응 좋았던 영상은 첫 3초만 따로 다시 봅니다')
})

test('only the script version a finding points at is written again; the versions that passed are kept as they are', async () => {
  const db = fakeDb()
  const line = (part, spoken) => ({ part, spoken, onScreen: '', seconds: 3 })
  const option = (label, body) => ({ label, why: 'w', lines: [line('hook', `${label} 안의 첫 문장입니다`), line('body', body), line('cta', `${label} 안의 마무리입니다`)] })
  const answer = options => ({ questions: [], check: { referenceTraces: [], unprovidedFacts: [], swipeRisks: [] }, options, placeholders: [] })
  db.tables.creator_success_reels.get('Aaaaa1').analysis = { ...analysis, transcript: { korean: '오늘도 잘 먹었습니다', source: 'audio' } }
  const session = { id: 's1', user_id: 'u1', mode: 'single', sources: { structure: { kind: 'reel', id: 'Aaaaa1' } }, brief: 'b', topic: { title: '꾸준히 버는 사람들의 특징', facts: [], category: '부업', research: { subject: '', facts: [], viewerQuestions: [], avoid: [], sources: [] }, categoryChecked: true },
    thumbnail: { options: [{ text: 'x' }], chosen: 0, plan: { terms: [], purpose: 'p', reader: '부업을 시작한 사람', promise: '꾸준히 버는 사람들이 실제로 하는 일' } }, placeholders: [] }
  const first = [option('가', '반응 좋았던 영상은 첫 3초만 따로 다시 봅니다'), option('나', '꾸준히 하려면 규칙을 지키는 것이 중요합니다'), option('다', '올린 지 하루 뒤에 저장 수부터 확인합니다')]
  const run = async (weak, rewrites) => {
    const calls = []
    const deps = { db, makeProviders: () => ({ json: async (op, instructions, input) => { calls.push({ op, instructions, input })
      if (op === 'studio-script-content') return { weak }
      const n = calls.filter(c => c.op === 'studio-script').length
      return n === 1 ? answer(first) : answer(rewrites[n - 2]) } }) }
    const { value } = await generateStage(deps, session, 'script')
    return { calls, writes: calls.filter(c => c.op === 'studio-script'), value }
  }
  const fixed = option('나', '매주 월요일 아침에 지난주 영상 세 개의 첫 3초를 다시 봅니다')
  const one = await run([{ line: '꾸준히 하려면 규칙을 지키는 것이 중요합니다', why: '태도만 말함' }], [[fixed]])
  assert.equal(one.writes.length, 2)
  assert.match(one.writes[1].instructions, /draft\.rewrite의 안만/)
  assert.deepEqual(one.writes[1].input.draft.rewrite.map(o => o.label), ['나'], 'the version holding the weak line')
  assert.deepEqual(one.writes[1].input.draft.keep.map(o => o.label), ['가', '다'], 'the others go along so the new one differs from them')
  assert.deepEqual(one.value.options.map(o => o.lines[1].spoken), [first[0].lines[1].spoken, fixed.lines[1].spoken, first[2].lines[1].spoken], 'the new version takes its place; the others are untouched')
  assert.ok(!('review' in one.value), 'a student\'s plan holds the finished script alone')
  // What only the student can give is no reason to write again: the writer keeps it out of its findings and the reader is
  // told what was left to 훅ai.
  assert.match(one.writes[0].instructions, /수강생만 줄 수 있는 재료[^.]*다시 써도 없앨 수 없으므로 check\.swipeRisks에 적지 않습니다/)
  assert.match(one.writes[0].instructions, /무엇을 채우면 되는지를 placeholders에 짧게 적습니다/)
  const read = one.calls.find(c => c.op === 'studio-script-content')
  assert.ok(!('notGiven' in read.input), 'nothing was left to 훅ai here')
  session.topic.facts = ['picks: 훅ai 재량(수강생이 맡김) — 알아서 해주세요', '한 달에 두 번 올린다']
  try {
    const left = await run([], [])
    const reader = left.calls.find(c => c.op === 'studio-script-content')
    assert.deepEqual(reader.input.notGiven, ['picks: 훅ai 재량(수강생이 맡김) — 알아서 해주세요'])
    assert.match(reader.instructions, /화자 본인만 말할 수 있는 결과·판정·경험이 그 줄에 없다는 것은 다시 써도 채울 수 없으므로 약한 이유로 삼지 않고/)
    assert.equal(left.writes.length, 1, 'a draft with nothing found is not written again')
  } finally { session.topic.facts = [] }
  // 점검 전 초안: on the plans of the account that looks after quality, the draft sent back and what was found stay to be read.
  process.env.CREATOR_RECOMMENDER_IDS = 'u1'
  try {
    const kept = await run([{ line: '꾸준히 하려면 규칙을 지키는 것이 중요합니다', why: '태도만 말함' }], [[fixed]])
    assert.equal(kept.value.review.length, 1)
    assert.deepEqual(kept.value.review[0].rewrote, [1], 'which version was written again')
    assert.match(kept.value.review[0].found[0], /알맹이가 약한 줄 "꾸준히 하려면 규칙을 지키는 것이 중요합니다": 태도만 말함/)
    assert.deepEqual(kept.value.review[0].versions.map(v => v.lines[1]), first.map(o => o.lines[1].spoken), 'the draft as it was before the rewrite')
    const whole = await run([{ line: '어디에도 없는 문장을 가리킵니다', why: '약함' }], [[option('가', '새 가'), option('나', '새 나'), option('다', '새 다')]])
    assert.equal(whole.value.review[0].rewrote, null, 'every version was written again')
  } finally { delete process.env.CREATOR_RECOMMENDER_IDS }
  // A finding that quotes no line of any version cannot be placed, so every version is written again as before.
  const all = [option('가', '새 가'), option('나', '새 나'), option('다', '새 다')]
  const loose = await run([{ line: '어디에도 없는 문장을 가리킵니다', why: '약함' }], [all])
  assert.equal(loose.writes.length, 2)
  assert.ok(!('draft' in loose.writes[1].input), 'the full rewrite')
  assert.deepEqual(loose.value.options.map(o => o.lines[1].spoken), ['새 가', '새 나', '새 다'])
  // An answer that does not hold exactly the versions asked for is not fitted in by guesswork.
  const odd = await run([{ line: '꾸준히 하려면 규칙을 지키는 것이 중요합니다', why: '태도만 말함' }], [[fixed, option('다', '덤')], all])
  assert.equal(odd.writes.length, 3, 'the partial answer is dropped and every version is written again')
  assert.deepEqual(odd.value.options.map(o => o.lines[1].spoken), ['새 가', '새 나', '새 다'])
})

test('when the extra reads fail, the plan goes on as before: an answer is filed as an answer and the script is kept', async () => {
  const db = fakeDb()
  db.tables.studio_sessions.set('s1', { id: 's1', user_id: 'u1', mode: 'topic', sources: {}, stage: 'script', brief: 'b', topic: { title: 't', facts: [], askedStages: ['script'] }, job_status: 'idle', placeholders: [],
    ask: { stage: 'script', index: 0, questions: [{ key: 'k1', question: 'q1', chips: [] }, { key: 'k2', question: 'q2', chips: [] }] } })
  const deps = { db, schedule: () => {}, makeProviders: () => ({ json: async () => { throw new Error('timeout') } }) }
  const reply = await answerAsk(deps, db.tables.studio_sessions.get('s1'), '직접 적은 답')
  assert.equal(reply.resumed, false); assert.equal(reply.reply.content, 'q2')
  assert.deepEqual(db.tables.studio_sessions.get('s1').topic.facts, ['k1: 직접 적은 답'])
  // The read of the script's substance failing leaves the draft as written.
  const line = (part, spoken) => ({ part, spoken, onScreen: '', seconds: 3 })
  const writes = []
  const gen = { db, makeProviders: () => ({ json: async (op, instructions) => { if (op === 'studio-script-content') throw new Error('timeout')
    if (op === 'studio-script') writes.push(instructions); return { questions: [], check: { referenceTraces: [], unprovidedFacts: [], swipeRisks: [] }, options: [{ label: 'a', why: 'w', lines: [line('hook', '하나'), line('body', '둘')] }], placeholders: [] } } }) }
  const { value } = await generateStage(gen, { id: 's2', user_id: 'u1', mode: 'topic', sources: {}, brief: 'b', topic: { title: 't', facts: [], category: '피부', research: { subject: '', facts: [], viewerQuestions: [], avoid: [], sources: [] }, categoryChecked: true }, placeholders: [] }, 'script')
  assert.equal(writes.length, 1); assert.equal(value.options[0].lines.length, 2)
  // A correction with no rewritten title keeps the title and still records what was set straight.
  const { applyCorrection } = await import('../src/creator-tools/studio/engine.js')
  db.tables.studio_sessions.set('s3', { id: 's3', user_id: 'u1', topic: { title: '원래 제목', facts: ['f'], research: { facts: [] } } })
  const topic = await applyCorrection({ db }, db.tables.studio_sessions.get('s3'), { corrected: true, said: '바른 뜻', title: '' })
  assert.equal(topic.title, '원래 제목'); assert.deepEqual(topic.corrections, ['바른 뜻']); assert.deepEqual(topic.facts, ['f']); assert.equal('research' in topic, false)
  assert.equal((await applyCorrection({ db }, db.tables.studio_sessions.get('s3'), { corrected: true, said: '', title: 'x' })).corrections.length, 1, 'nothing said, nothing changed')
})

test('the other versions are held to 50 seconds in characters the writer can count', async () => {
  const { SHORT_VERSION_CHARACTERS } = await import('../src/creator-tools/studio/engine.js')
  assert.equal(SHORT_VERSION_CHARACTERS, 210)
  const db = fakeDb(); const calls = []
  const makeProviders = () => ({ json: async (op, instructions, input, _f, schema) => { calls.push({ op, instructions })
    if (schema.properties.weak) return { weak: [] }
    return { questions: [], check: { referenceTraces: [], unprovidedFacts: [], swipeRisks: [] }, options: [{ label: 'A', why: 'w', lines: [{ part: 'hook', spoken: '하나', onScreen: '' }, { part: 'body', spoken: '둘', onScreen: '' }] }], placeholders: [] } } })
  await generateStage({ db, makeProviders }, { id: 's1', user_id: 'u1', mode: 'topic', brief: 'b', sources: {}, topic: { title: 't', facts: [], category: '일상', research: { subject: '', facts: [], viewerQuestions: [], avoid: [], sources: [] }, categoryChecked: true, askedStages: ['script'] }, thumbnail: { options: [{ text: 'x' }], chosen: 0 } }, 'script')
  const write = calls.find(c => c.op === 'studio-script')
  assert.match(write.instructions, /레퍼런스가 없으면 세 안 모두\)은 소리 내어 읽어 50초 안쪽/)
  assert.match(write.instructions, /글자 수가 210자를 넘지 않게/)
})

test('촬영·편집 in the chat: a request that changes the shoot comes back as the whole plan, and taking it replaces the plan', async () => {
  const db = fakeDb(); const calls = []
  const scene = (n, action) => ({ scene: n, seconds: 5, shot: '미디엄 샷', action, onScreen: '', spoken: `대사 ${n}` })
  const filming = { storyboard: [scene(1, '카메라를 보며 말해요'), scene(2, '서류를 짚어요')], location: '방', props: ['삼각대'], camera: '삼각대에 눈높이', lighting: '창가', editing: '컷 편집', checklist: ['녹음 테스트'],
    editingPlan: { subtitleStyle: '굵은 고딕', cuts: '빠르게', transitions: '없음', effects: '없음', sound: '잔잔하게', checklist: ['자막 확인'] } }
  const session = { id: 's1', user_id: 'u1', mode: 'topic', sources: {}, stage: 'filming', brief: 'b', topic: { title: 't' }, script: { options: [{ lines: [{ part: 'hook', spoken: '대사 1' }, { part: 'body', spoken: '대사 2' }] }], chosen: 0 }, filming }
  const plan = { ...filming, storyboard: [scene(1, '손으로 박스를 열어요'), scene(2, '서류를 짚어요')], props: ['이삿짐 박스'], camera: '폰을 박스에 기대 세워요' }
  let answer = { reading: { request: '얼굴 없이', corrected: false, said: '', title: '' }, has: true, plan, requests: [{ condition: '얼굴 없이', evidence: '손으로 박스를 열어요', met: true }], summary: '얼굴 장면을 손 장면으로', reply: '손 장면으로 바꿨어요.', chips: [] }
  const makeProviders = () => ({ json: async (op, instructions, input, _f, schema) => { calls.push({ op, instructions, input, schema }); return answer } })
  const reply = await chat({ db, makeProviders }, session, [], '삼각대도 없고 얼굴도 부담스러워요')
  assert.equal(calls[0].op, 'studio-revise')
  assert.deepEqual(calls[0].input.current.props, ['삼각대'], 'the writer is given the whole plan as it stands')
  assert.ok(calls[0].schema.properties.plan.properties.storyboard && !calls[0].schema.properties.plan.properties.questions)
  assert.match(calls[0].instructions, /plan에 실제로 담긴 것만 고쳤다고 말하고/)
  assert.equal(reply.meta.proposal.stage, 'filming')
  assert.equal(reply.meta.proposal.value.storyboard[0].action, '손으로 박스를 열어요')
  const patch = proposalPatch(session, reply.meta.proposal)
  assert.equal(patch.filming.camera, '폰을 박스에 기대 세워요')
  assert.equal(patch.filming.history[0].value.camera, '삼각대에 눈높이', 'the plan it replaced is kept')
  assert.equal(proposalPatch({ ...session, stage: 'caption' }, reply.meta.proposal), null)
  // a question: nothing to take
  answer = { ...answer, has: false, plan: { storyboard: [], location: '', props: [], camera: '', lighting: '', editing: '', checklist: [], editingPlan: { subtitleStyle: '', cuts: '', transitions: '', effects: '', sound: '', checklist: [] } }, reply: '녹음 앱으로 먼저 녹음해요.' }
  const told = await chat({ db, makeProviders }, session, [], '따로 녹음이 뭐예요?')
  assert.equal(told.meta.proposal, null)
  assert.equal(told.content, '녹음 앱으로 먼저 녹음해요.')
})

test('what a reference never tells stays untold in version A: the writer, the segment check and the caption are all told', async () => {
  const db = fakeDb()
  const ref = ['내가 이걸 몰라서 오래 손해를 봤는데 꼭 알아야 돼요.', '이것저것 다 해 봤지만 달라지는 게 없었어요.', '그런데 이걸 알고 나서부터 완전히 달라졌어요.', '방법은 캡션에 정리해 둘게요.']
  db.tables.creator_success_reels.get('Aaaaa1').analysis = { ...analysis, transcript: { korean: ref.join('\n'), source: 'audio' } }
  const calls = []
  const session = { id: 's1', user_id: 'u1', mode: 'single', brief: 'b', sources: { structure: { kind: 'reel', id: 'Aaaaa1' } },
    topic: { title: 't', facts: [], category: '일상', research: { subject: '', facts: [], viewerQuestions: [], avoid: [], sources: [] }, categoryChecked: true, askedStages: ['script', 'caption'] }, thumbnail: { options: [{ text: 'x' }], chosen: 0 } }
  const line = spoken => ({ part: 'body', spoken, onScreen: '' })
  const makeProviders = () => ({ json: async (op, instructions, input, _f, schema) => { calls.push({ op, instructions })
    if (schema.properties.changed) return { changed: [] }
    if (schema.properties.awkward) return { awkward: [] }
    if (schema.properties.weak) return { weak: [] }
    if (schema.properties.segments) return { questions: [], check: { referenceTraces: [], unprovidedFacts: [], swipeRisks: [] }, segments: ref.map(r => ({ sources: [r], job: 'j', lines: [line(r)] })), why: 'w', placeholders: [] }
    if (op === 'studio-caption') return { questions: [], options: [{ text: '캡션', hashtags: ['a'], why: 'w' }], placeholders: [] }
    return { options: [{ label: 'B', why: 'w', lines: [line('b1'), line('b2')] }], placeholders: [] } } })
  const { value } = await generateStage({ db, makeProviders }, session, 'script')
  const write = calls.find(c => c.op === 'studio-script' && /레퍼런스 공식 그대로'를 씁니다/.test(c.instructions))
  // Whether version A holds back what the reference holds back is left to the writer: neither told to hide it nor not to.
  assert.doesNotMatch(write.instructions, /같은 자리까지 밝히지 않고|그보다 더 말하지 않습니다/)
  assert.doesNotMatch(calls.find(c => c.op === 'studio-script-check').instructions, /가리키기만 한 것을 spoken이 그 구간에서 밝혔거나/)
  assert.match(calls.find(c => c.op === 'studio-script-content').instructions, /답을 일부러 뒤로 미루어 시청자를 궁금하게 두는 줄/)
  await generateStage({ db, makeProviders }, { ...session, script: value }, 'caption')
  assert.match(calls.find(c => c.op === 'studio-caption').instructions, /대본이 미뤄 둔 답을 수강생의 사실과 research로 빠짐없이 적고/)
})

test('a finding that quotes a phrase from inside a line, or names its versions, sends back only those versions', async () => {
  const { flaggedOptions } = await import('../src/creator-tools/studio/engine.js')
  const option = (...spoken) => ({ lines: spoken.map(s => ({ spoken: s })) })
  const raw = { options: [option('아침에 잔금 보내기 전, 등기부등본부터 다시 떼 보세요.', '이상 없으면 잔금은 집주인 이름 계좌로.'), option('다들 신고하는 순간부터 지켜진다고 생각하죠.', '이삿날 당일에 대출이 잡히면, 은행이 나보다 앞설 수 있어요.'), option('작년의 저한테 쪽지를 줄 수 있다면요.', '확정일자만으로는 부족해요.')] }
  assert.deepEqual(flaggedOptions(raw, ['알맹이가 약한 줄 "이상 없으면 잔금은 집주인 이름 계좌로.": 이미 아는 말']), [0])
  assert.deepEqual(flaggedOptions(raw, ["'은행이 나보다 앞설 수 있어요'는 조사 자료에 그대로 나오지 않아요"]), [1], 'a phrase from the middle of a line')
  assert.deepEqual(flaggedOptions(raw, ['2안·3안의 대출 이야기는 조사 자료에 없어요']), [1, 2], 'versions named by number')
  assert.equal(flaggedOptions(raw, ['전체적으로 말이 길어요']), null, 'a finding about no version in particular is about all of them')
  assert.equal(flaggedOptions(raw, ['1안, 2안, 3안 모두 같은 말로 끝나요']), null)
})

test('script chat sees every version by name, and a revision of a version the student named opens that version', async () => {
  const db = fakeDb()
  const line = spoken => ({ part: 'body', spoken, onScreen: '', seconds: 3 })
  const script = { options: [{ label: '크기 대비', lines: [line('한 판에 3키로예요.'), line('바로 통에 담아요.')] }, { label: '처음 찍는 브이로그', lines: [line('딸이 해 보라고 해서 처음 찍어요.'), line('오늘 볶은 게 오늘 나가요.')] }], chosen: 0, edited: [line('제가 고친 한 판 3키로.'), line('바로 통에 담아요.')] }
  const session = { id: 's1', user_id: 'u1', mode: 'topic', sources: {}, stage: 'script', brief: 'b', topic: { title: 't' }, script }
  const seen = []
  const answer = version => ({ reading: { request: '', corrected: false, said: '', title: '' }, reply: 'B안을 늘렸어요.', chips: [],
    proposal: { has: true, version, summary: '한 줄 추가', text: '', onScreen: '', lines: [line('딸이 해 보라고 해서 처음 찍어요.'), line('20년째 볶아요.'), line('오늘 볶은 게 오늘 나가요.')], hashtags: [], requests: [] } })
  const makeProviders = version => () => ({ json: async (_op, system, input) => { seen.push({ system, input }); return answer(version) } })
  const reply = await chat({ db, makeProviders: makeProviders('B안') }, session, [], 'B안이 제일 저 같은데 너무 짧지 않아요?')
  assert.equal(seen[0].input.scriptVersions.viewing, 'A안')
  assert.deepEqual(seen[0].input.scriptVersions.items.map(v => v.name), ['A안', 'B안'])
  assert.equal(seen[0].input.scriptVersions.items[0].lines[0], '제가 고친 한 판 3키로.', 'the open version is shown as the student edited it')
  assert.equal(seen[0].input.scriptVersions.items[1].lines[0], '딸이 해 보라고 해서 처음 찍어요.')
  assert.match(seen[0].system, /scriptVersions/)
  assert.equal(reply.meta.proposal.option, 1)
  const patch = proposalPatch(session, reply.meta.proposal).script
  assert.equal(patch.chosen, 1)
  assert.equal(patch.edited.length, 3)
  assert.equal(patch.history[0].value[0].spoken, '제가 고친 한 판 3키로.', 'what was open before is kept in the history')
  // No version named (or a name the plan does not have): the open version is the one revised.
  const plain = await chat({ db, makeProviders: makeProviders('') }, session, [], '더 길게')
  assert.equal('option' in plain.meta.proposal, false)
  assert.equal(proposalPatch(session, plain.meta.proposal).script.chosen, 0)
  const missing = await chat({ db, makeProviders: makeProviders('C안') }, session, [], 'C안 고쳐줘')
  assert.equal('option' in missing.meta.proposal, false)
})

test('without a reference the three versions are planned first, then written apart at the same time, once: no read after, no rewrite', async () => {
  const db = fakeDb()
  const line = (part, spoken) => ({ part, spoken, onScreen: '', seconds: 3 })
  const shapes = [{ label: '통념 깨기', formula: '통념 반박', opening: '믿던 것을 뒤집음', flow: '믿음 → 사실 → 순서', why: 'w1' }, { label: '고백', formula: '실수 고백', opening: '내 실수를 먼저 말함', flow: '실수 → 까닭 → 다시 한다면', why: 'w2' }, { label: '판정', formula: '판정형', opening: '하나씩 판정', flow: '말 셋 → 판정 → 기준', why: 'w3' }]
  const session = { id: 's1', user_id: 'u1', mode: 'topic', sources: {}, brief: 'b', topic: { title: 't', facts: [], category: '부동산', research: { subject: '', facts: [], viewerQuestions: [], avoid: [], sources: [] }, categoryChecked: true, askedStages: ['thumbnail'] },
    thumbnail: { options: [{ text: 'x' }], chosen: 0, plan: { terms: [], purpose: 'p', reader: 'r', promise: 'pr' } }, placeholders: [] }
  const run = async ({ plan = { questions: [], versions: shapes }, broken = null, sess = session } = {}) => {
    const calls = []; let open = 0, together = 0
    const deps = { db, makeProviders: () => ({ json: async (op, instructions, input) => { calls.push({ op, instructions, input })
      if (op === 'studio-script-plan') return plan
      if (op === 'studio-script-content') return { weak: input.scripts[0].some(l => l.includes('약한 줄')) ? [{ line: '약한 줄', why: '누구나 아는 말' }] : [] }
      const label = input.versionPlan.write.label
      if (label === broken) throw new Error('timeout')
      open += 1; together = Math.max(together, open); await new Promise(r => setTimeout(r, 5)); open -= 1
      // The second version's first draft has a weak line; its rewrite does not.
      const again = Boolean(input.draft)
      return { questions: [], check: { referenceTraces: [], unprovidedFacts: [], swipeRisks: [] }, options: [{ label, why: 'w', lines: [line('hook', `${label} 첫 줄`), line('body', label === '고백' && !again ? '약한 줄' : `${label} 알맹이`)] }], placeholders: label === '판정' ? ['[내 기준]'] : [] } } }) }
    const out = await generateStage(deps, sess, 'script')
    return { calls, together, out }
  }
  const { calls, together, out } = await run()
  assert.equal(calls[0].op, 'studio-script-plan')
  assert.match(calls[0].instructions, /대본 3안을 따로 동시에 쓰기 전에/)
  assert.match(calls[0].instructions, /이번에는 질문하지 않습니다/, 'a plan that may no longer ask is told so')
  const writes = calls.filter(c => c.op === 'studio-script')
  assert.equal(together, 3, 'the three versions are being written at the same time')
  assert.deepEqual(writes.slice(0, 3).map(c => c.input.versionPlan.write.label).sort(), ['고백', '통념 깨기', '판정'])
  assert.deepEqual(writes[0].input.versionPlan.others.length, 2, 'each writer is told what the other two have')
  assert.match(writes[0].instructions, /versionPlan\.write에 정해 둔 한 안을 첫 문장부터 마무리까지 전체 대본으로 씁니다/)
  // The name of a version is a short tag that tells the versions apart, not a note on how it is built.
  const planned = calls.find(c => c.op === 'studio-script-plan')
  assert.match(planned.instructions, /label은 수강생 화면에서 안들을 구분해 주는 이름표입니다/); assert.doesNotMatch(planned.instructions, /전개 방식을 짧게/)
  // The one-version guide holds nothing about three versions at once, asking, or the version that follows a reference.
  assert.doesNotMatch(writes[0].instructions, /전체 대본 3안을 만듭니다|질문 규칙:|1안은 레퍼런스|2·3안은/)
  assert.match(writes[0].instructions, /이번에는 질문하지 않습니다/)
  assert.deepEqual(writes.slice(0, 3).map(c => [c.input.versionPlan.name, c.input.versionPlan.write.label, c.input.versionPlan.others.map(o => o.name).join('')]).sort(), [['A안', '통념 깨기', 'B안C안'], ['B안', '고백', 'A안C안'], ['C안', '판정', 'A안B안']], 'each writer knows its own name on the student\'s screen and the others\'')
  assert.equal('name' in writes[0].input.versionPlan.write, false)
  assert.equal(writes.length, 3, 'each version is written once')
  assert.ok(writes.every(c => !c.input.draft), 'nothing is written again')
  assert.equal(calls.filter(c => c.op === 'studio-script-content').length, 0, 'no read follows the writing')
  assert.deepEqual(out.value.options.map(o => [o.label, o.lines[1].spoken]), [['통념 깨기', '통념 깨기 알맹이'], ['고백', '약한 줄'], ['판정', '판정 알맹이']], 'in the order they were planned, as first written')
  assert.ok(!('review' in out.value))
  assert.deepEqual(out.placeholders, ['[내 기준]'])
  // A writer that fails is left out; the other versions are kept.
  const partial = await run({ broken: '판정' })
  assert.deepEqual(partial.out.value.options.map(o => o.label), ['통념 깨기', '고백'])
  // A plan that asks (while 훅ai may still ask) is a question to the student: nothing is written yet.
  const asked = await run({ plan: { questions: [{ key: 'experience', question: '그때 언제 신고하셨어요?', chips: ['당일', '며칠 뒤'] }], versions: [] }, sess: { ...session, topic: { ...session.topic, askedStages: [] } } })
  assert.equal(asked.out.questions[0].question, '그때 언제 신고하셨어요?')
  assert.deepEqual(asked.calls.map(c => c.op), ['studio-script-plan'])
  assert.match(asked.calls[0].instructions, /질문 규칙: 없으면/); assert.doesNotMatch(asked.calls[0].instructions, /이번에는 질문하지 않습니다/)
  // A plan without three shapes: the versions are written in one call, as before.
  const single = await run({ plan: { questions: [], versions: shapes.slice(0, 2) } }).catch(e => e)
  assert.equal(single instanceof Error, true, 'the one-call writer was asked (this fake has no answer for it)')
})

test('먼저 된 안부터: a running script job shows each version once it is written, and leaves nothing behind', async () => {
  const { stagePreview, runStageJob } = await import('../src/creator-tools/studio/engine.js')
  const db = fakeDb()
  const line = (part, spoken) => ({ part, spoken, onScreen: '', seconds: 3 })
  const shapes = ['하나', '둘', '셋'].map(label => ({ label, formula: 'f', opening: 'o', flow: 'fl', why: 'w' }))
  db.tables.studio_sessions.set('s1', { id: 's1', user_id: 'u1', mode: 'topic', sources: {}, stage: 'script', brief: 'b', job_status: 'running', job_stage: 'script', placeholders: [],
    topic: { title: 't', facts: [], category: '부동산', research: { subject: '', facts: [], viewerQuestions: [], avoid: [], sources: [] }, categoryChecked: true, askedStages: ['thumbnail'] },
    thumbnail: { options: [{ text: 'x' }], chosen: 0, plan: { terms: [], purpose: 'p', reader: 'r', promise: 'pr' } } })
  // '둘' is held at its write, so the screen can be looked at in between.
  let release2
  const hold2 = new Promise(r => { release2 = r })
  const seen = []
  const deps = { db, previewLinger: 0, schedule: (_k, task) => task(), makeProviders: () => ({ json: async (op, _i, input) => {
    if (op === 'studio-script-plan') return { questions: [], versions: shapes }
    const label = input.versionPlan.write.label
    if (label === '둘') await hold2
    return { questions: [], check: { referenceTraces: [], unprovidedFacts: [], swipeRisks: [] }, options: [{ label, why: 'w', lines: [line('hook', `${label} 첫 줄`), line('body', `${label} 알맹이`)] }], placeholders: [] } } }) }
  const job = runStageJob(deps, 's1', 'script')
  for (let i = 0; i < 20 && !(stagePreview('s1', 'script')?.versions[0]?.checked); i++) await new Promise(r => setTimeout(r, 5))
  seen.push(stagePreview('s1', 'script'))
  assert.equal(seen[0].total, 3)
  assert.deepEqual(seen[0].versions.map(v => [v.label, v.lines.map(l => l.spoken), v.checked]), [['하나', ['하나 첫 줄', '하나 알맹이'], true], ['둘', [], false], ['셋', ['셋 첫 줄', '셋 알맹이'], true]],
    'the first and third are written (a version written apart is final as written), the second is still being written (its planned name is known)')
  assert.equal(stagePreview('s1', 'thumbnail'), null, 'a preview belongs to the stage being written')
  assert.equal(db.tables.studio_sessions.get('s1').script, undefined, 'the plan itself holds nothing until the stage is done')
  release2(); await job
  assert.equal(stagePreview('s1', 'script'), null, 'nothing is left once the job ends')
  assert.deepEqual(db.tables.studio_sessions.get('s1').script.options.map(o => o.label), ['하나', '둘', '셋'])
  // A job that fails leaves no preview either.
  db.tables.studio_sessions.set('s2', { ...db.tables.studio_sessions.get('s1'), id: 's2', script: undefined, job_status: 'running', job_stage: 'script' })
  await runStageJob({ ...deps, makeProviders: () => ({ json: async op => { if (op === 'studio-script-plan') return { questions: [], versions: shapes }; throw new Error('timeout') } }) }, 's2', 'script')
  assert.equal(db.tables.studio_sessions.get('s2').job_status, 'failed'); assert.equal(stagePreview('s2', 'script'), null)
  // By default the versions stay a moment after the job's last write (the poll that read the row just before it still
  // shows them), and the next job on the same plan starts from nothing.
  db.tables.studio_sessions.set('s3', { ...db.tables.studio_sessions.get('s1'), id: 's3', script: undefined, job_status: 'running', job_stage: 'script' })
  const { previewLinger: _none, ...slow } = deps
  await runStageJob(slow, 's3', 'script')
  assert.equal(stagePreview('s3', 'script').versions.every(v => v.checked), true)
  db.tables.studio_sessions.set('s3', { ...db.tables.studio_sessions.get('s3'), job_status: 'running', job_stage: 'script' })
  let held; const wait = new Promise(r => { held = r })
  const next = runStageJob({ ...slow, makeProviders: () => ({ json: async () => { await wait; throw new Error('timeout') } }) }, 's3', 'script')
  await new Promise(r => setTimeout(r, 5))
  assert.equal(stagePreview('s3', 'script'), null, 'a new job does not show the last job\'s versions')
  held(); await next
})

test('version A reads the flow the reel’s analysis already holds: lines only, the checks read them against the kept reference lines, and a rewrite is handed its draft', async () => {
  const db = fakeDb()
  const ref = ['내가 이걸 몰라서 오래 손해를 봤는데 꼭 알아야 돼요.', '이것저것 다 해 봤지만 달라지는 게 없었어요.', '매일 해 봐도 그대로였어요.', '그런데 이걸 알고 나서부터 완전히 달라졌어요.', '방법은 캡션에 정리해 둘게요.']
  const steps = [{ role: 'hook', quote: '내가 이걸 몰라서 오래 손해를 봤는데', purpose: '손실로 주목' }, { role: 'problem', quote: '이것저것 다 해 봤지만', purpose: '헛수고' }, { role: 'turn', quote: '그런데 이걸 알고 나서부터', purpose: '전환' }, { role: 'cta', quote: '방법은 캡션에', purpose: '캡션으로 넘김' }]
  db.tables.creator_success_reels.get('Aaaaa1').analysis = { ...analysis, structure: { ...analysis.structure, steps }, transcript: { korean: ref.join('\n'), source: 'audio' } }
  const calls = []
  const session = { id: 's1', user_id: 'u1', mode: 'single', brief: 'b', sources: { structure: { kind: 'reel', id: 'Aaaaa1' } },
    topic: { title: 't', facts: [], category: '일상', research: { subject: '', facts: [], viewerQuestions: [], avoid: [], sources: [] }, categoryChecked: true, askedStages: ['script'] }, thumbnail: { options: [{ text: 'x' }], chosen: 0 } }
  const line = spoken => ({ part: 'body', spoken, onScreen: '' })
  const written = ['제가 이걸 몰라서 두 주를 그냥 날렸는데 꼭 아셔야 돼요.', '이것저것 다 해 봤는데 달라지는 게 없었어요. 매일 나가도 그대로였어요.', '그런데 이걸 알고 나서부터 완전히 달라졌어요.', '기준은 캡션에 정리해 둘게요.']
  const makeProviders = () => ({ json: async (op, instructions, input, _f, schema, shared) => { calls.push({ op, instructions, input, schema, shared })
    if (schema.properties.changed) return { changed: [] }
    if (schema.properties.awkward) return { awkward: calls.filter(c => c.schema.properties.awkward).length === 1 ? [{ line: written[1], why: '끊김' }] : [] }
    if (schema.properties.weak) return { weak: [] }
    if (schema.properties.segments) return { questions: [], check: { referenceTraces: [], unprovidedFacts: [], swipeRisks: [] }, withheld: { reference: '이것, 캡션으로 넘김', here: '기준', until: '캡션' }, segments: written.map(w => ({ lines: [line(w)] })), why: 'w', placeholders: [] }
    if (schema.properties.versions) return { questions: [], versions: [{ label: '나', formula: 'f', opening: 'o', flow: 'fl', why: 'w' }, { label: '다', formula: 'f2', opening: 'o2', flow: 'fl2', why: 'w' }] }
    return { options: [{ label: input.versionPlan.write.label, why: 'w', lines: [line('b1 문장입니다'), line('b2 문장입니다')] }], placeholders: [] } } })

  assert.deepEqual(referenceFlow({ structure: { excerpt: { steps } } }, { hook: [], body: ref }).segments.map(g => [g.job, g.sources.length]), [['손실로 주목', 1], ['헛수고', 2], ['전환', 1], ['캡션으로 넘김', 1]], 'a step holds the lines up to the next step')
  assert.equal(referenceFlow({ structure: { excerpt: { steps: [{ quote: '원문에 없는 말입니다', purpose: 'x' }] } } }, { hook: [], body: ref }), null, 'steps that cannot be laid on the script: the writer reads the flow itself')

  const { value } = await generateStage({ db, makeProviders }, session, 'script')
  const writes = calls.filter(c => c.op === 'studio-script' && c.schema.properties.segments)
  assert.equal(writes.length, 2, 'one draft, one rewrite')
  assert.match(writes[0].instructions, /referenceFlow는 레퍼런스 분석에서 이미 풀어 둔 흐름입니다/)
  assert.doesNotMatch(writes[0].instructions, /레퍼런스 원문을 처음부터 끝까지 읽고/, 'the reference is not worked out again')
  assert.match(writes[0].instructions, /research의 일반 사실이나 남의 조언으로 바꿔 채우지 않습니다/, 'a result the speaker did not give is left as a blank, as the segment check asks')
  assert.equal(writes[0].input.referenceSentences, undefined)
  assert.deepEqual(writes[0].input.referenceFlow.segments.map(g => g.sources), [ref.slice(0, 1), ref.slice(1, 3), ref.slice(3, 4), ref.slice(4)])
  const segment = writes[0].schema.properties.segments.items.properties
  assert.deepEqual(Object.keys(segment), ['lines'], 'the reference lines and their reading are not written out again')
  assert.equal(segment.lines.items.properties.seconds, undefined, 'seconds are counted from the words')
  assert.equal(writes[0].schema.properties.withheld, undefined)
  // The checks read the written lines against the reference lines the flow kept.
  assert.deepEqual(calls.find(c => c.op === 'studio-script-check').input.pairs.map(p => p.source), [ref[0], `${ref[1]} ${ref[2]}`, ref[3], ref[4]])
  // The rewrite has the draft the reads were made of, and keeps what was not flagged.
  assert.deepEqual(writes[1].input.draft.map(g => g.lines[0].spoken), written)
  assert.match(writes[1].instructions, /걸리지 않은 구간은 draft의 줄을 그대로 둡니다/)
  // The 공식 사전 goes to the call that picks from it, not to the writers.
  assert.ok(calls.find(c => c.op === 'studio-script-plan').shared)
  const apart = calls.filter(c => c.op === 'studio-script' && c.input.versionPlan)
  assert.equal(apart.length, 2)
  for (const c of [...writes, ...apart]) assert.equal(c.shared, null)
  for (const c of apart) { assert.equal(c.schema.properties.check, undefined, 'a check nothing reads is not asked for'); assert.doesNotMatch(c.instructions, /provenFormulas|check\.swipeRisks/) }
  assert.deepEqual(value.options[0].lines.map(l => l.spoken), written)
  assert.equal(value.options[0].reference, true)
})

test('a shop of the speaker\'s own that was given no name is not searched by a guessed name: the search looks at the viewer\'s side', async () => {
  const { researchTopic, kindPrompt, UNNAMED_NOTE } = await import('../src/creator-tools/studio/research.js')
  assert.match(kindPrompt, /자기 것을 가리키는 말[^.]*은 이름이 아니고, 이름을 짐작해 채우지 않습니다/)
  const searches = [], abouts = []
  const client = () => ({ responses: { create: async ({ input }) => { searches.push(input)
    return { output_text: JSON.stringify({ findings: [{ text: '처음 가는 카페에서는 뭘 시킬지 몰라 대표 메뉴만 시킨다는 글이 많다', source: 'https://cafe.example.com/1', official: false }] }), output: [] } } } })
  const providers = named => ({ call: (_p, _op, fn) => fn(), json: async (op, _i, input) => op === 'studio-research-kind' ? (abouts.push(input), { kind: 'picks', subject: '동네 카페 첫 방문 주문 순서', named, searchName: named ? '우리카페' : '' })
    : { viewerQuestions: [], avoid: [], unconfirmed: [], offTopic: [0] } })
  const session = { id: 's50', brief: '카페 홍보요', topic: { title: '우리 카페 첫 방문 가이드', answers: [{ q: '어떤 카페인가요?', a: '몰라요 그냥 동네 카페에요' }], facts: [] } }
  const research = await researchTopic(providers(false), session, { client, readPage: async () => '' })
  assert.deepEqual(abouts[0].said, ['몰라요 그냥 동네 카페에요'], 'the reader of the topic sees what the student said in chat, not the title alone')
  assert.equal(searches.length, 1, 'one search, on the viewer\'s side')
  assert.match(searches[0], /이름을 짐작해 특정 가게·제품·서비스를 찾지 않고/)
  assert.doesNotMatch(searches[0], /조사 대상: 우리카페/)
  assert.equal(research.unnamed, true)
  assert.deepEqual(research.facts, ['(경험담·커뮤니티 글) 처음 가는 카페에서는 뭘 시킬지 몰라 대표 메뉴만 시킨다는 글이 많다'], 'what was found on the viewer\'s side stays even when the summary reads it as beside the speaker\'s shop')
  assert.deepEqual(research.factSources, ['https://cafe.example.com/1'], 'each fact keeps the page it was read on')
  assert.match(UNNAMED_NOTE, /지어내지 않고, 수강생에게 묻거나 빈칸으로 남깁니다/)
  searches.length = 0
  const named = await researchTopic(providers(true), session, { client, readPage: async () => '' })
  assert.equal(searches.length, 2, 'a shop the student named is looked up as before')
  assert.match(searches[0], /조사 대상: 우리카페/)
  assert.equal(named.unnamed, undefined)
})

test('출처 보기: a script line keeps the research items it was written from, and the script keeps their text and page', async () => {
  const { withSources, citable, CITE_REF } = await import('../src/creator-tools/studio/engine.js')
  const research = { facts: ['공복 유산소가 지방을 더 태운다는 근거는 약하다', '(경험담·커뮤니티 글) 식단을 줄이면 2주 차에 가장 많이 포기한다'], factSources: ['https://health.example.com/a', ''], reviews: ['기록 앱을 쓰니 석 달을 버텼다는 후기'], reviewSources: ['http://old.example.com/r'] }
  assert.deepEqual(citable(research).facts.map(f => f.ref), ['사실1', '사실2'])
  assert.equal(citable(research).reviews[0].ref, '후기1')
  assert.equal(citable(null), null)
  assert.ok(CITE_REF.test('후기12') && !CITE_REF.test('사실0') && !CITE_REF.test('출처1'))
  const options = [{ label: 'A', lines: [{ part: 'hook', spoken: '공복에 뛰면 더 빠진다는 말, 근거가 약합니다', cites: ['사실1', '사실9'] }, { part: 'body', spoken: '제 얘기부터 할게요' }, { part: 'body', spoken: '2주 차에 제일 많이 그만둡니다', cites: ['사실2', '후기1'] }, { part: 'cta', spoken: '저장해 두세요', cites: ['사실9'] }] }]
  const out = withSources(options, research)
  assert.deepEqual(out.options[0].lines.map(l => l.cites || null), [['사실1'], null, ['사실2', '후기1'], null], 'a ref the research does not hold leaves its line unmarked')
  assert.deepEqual(out.sources, [{ ref: '사실1', text: research.facts[0], url: 'https://health.example.com/a' }, { ref: '사실2', text: research.facts[1], url: '' }, { ref: '후기1', text: research.reviews[0], url: '' }], 'only an https page is kept as a link')
  assert.equal(withSources(options, null).sources, undefined)
  assert.ok(withSources(options, null).options[0].lines.every(l => !l.cites))
})

test('a stage that stops to ask keeps the research and field found while it ran', async () => {
  const { runStageJob } = await import('../src/creator-tools/studio/engine.js')
  const db = fakeDb()
  db.tables.studio_sessions.set('s1', { id: 's1', user_id: 'u1', mode: 'topic', sources: {}, stage: 'thumbnail', brief: '우리 카페 홍보요', job_status: 'running', job_stage: 'thumbnail', placeholders: [], topic: { title: '우리 카페 홍보', facts: [], category: '기타' } })
  const deps = { db, previewLinger: 0, schedule: (_k, task) => task(), makeProviders: () => ({ call: async () => { throw new Error('no search here') }, json: async op => op === 'studio-category' ? { category: '일상' }
    : op === 'studio-thumbnail' ? { questions: [{ key: 'menu', question: '손님이 제일 많이 찾는 게 뭐예요?', chips: [] }], options: [], placeholders: [] } : { kind: 'other', subject: 's', named: true, searchName: '' } }) }
  await runStageJob(deps, 's1', 'thumbnail')
  const parked = db.tables.studio_sessions.get('s1')
  assert.equal(parked.ask?.questions?.[0]?.key, 'menu')
  assert.deepEqual(parked.topic.askedStages, ['thumbnail'])
  assert.equal(parked.topic.category, '일상'); assert.equal(parked.topic.categoryChecked, true)
  assert.ok(parked.topic.research, 'the research done before the question is still on the plan, so it is not done again after the answer')
})

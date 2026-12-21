import test from 'node:test'
import assert from 'node:assert/strict'
import { generateStage, planWay } from '../src/creator-tools/studio/engine.js'

// A plan on the reference's own subject (실무진 피드백, 2026-12-21): the reel on tying a bag whose top is too short.
const reel = { shortcode: 'De-avNBSU8Y', username: 'zzina_homepick', caption: '', views: 1203807, analysis_status: 'ready', category: '살림', visible: true, owner_user_id: null, source: '추천 계정:@zzina_homepick', cover_title: null,
  analysis: { overview: { topic: '꽁지가 짧은 비닐봉지 묶기 방법' }, hook: { category: '결과 먼저', formula: '평생쓰는 [기술]' }, structure: { category: '튜토리얼', steps: [{ role: 'hook', quote: '평생쓰는 봉지 묶기 2탄', purpose: '기대' }, { role: 'method', quote: '1. 반으로 접은 줄을', purpose: '방법' }] },
    transcript: { korean: '평생쓰는 봉지 묶기 2탄\n꽁지가 짧은걸 묶는다고?\n1. 반으로 접은 줄을 꽁지 목에 한바퀴 감아주기\n2. 고리에 꽁지 머리 넣고 목줄을 조여주기\n3. 양손으로 줄을 하나씩 잡고 양쪽으로 당겨주면\n손가락 두꺼워도 매듭 가능!\n저장해두고 묶어보세요', source: 'screen_subtitles' }, durationSeconds: 18 } }
const db = { from(table) { const rows = table === 'creator_success_reels' ? [reel] : []; const filters = []; let single = false
  const api = new Proxy({}, { get: (_t, key) => key === 'then' ? done => { const r = rows.filter(x => filters.every(f => f(x))); done({ data: single ? r[0] ?? null : r, error: null }) }
    : key === 'eq' ? (k, v) => { filters.push(x => x[k] === v); return api } : key === 'maybeSingle' || key === 'single' ? () => { single = true; return api } : () => api })
  return api } }
const source = { kind: 'reel', id: reel.shortcode }
const session = way => ({ id: null, user_id: 'u', mode: 'single', stage: 'script', format: 'reel', brief: '', attachments: [], placeholders: [], thumbnail: null,
  sources: { hook: source, structure: source, filming: source, caption: source },
  topic: { title: '꽁지가 짧은 비닐봉지 묶기 방법', facts: [], answers: [], category: '살림', way, categoryChecked: true, research: { at: new Date().toISOString(), subject: '봉지', facts: [], reviews: [], viewerQuestions: [], avoid: [] } } })
const run = async way => {
  const calls = []
  const json = async (operation, instructions, input) => {
    calls.push({ operation, instructions, input })
    if (operation === 'studio-script-plan') return { questions: [], versions: [1, 2, 3].map(i => ({ label: `안${i}`, formula: 'f', opening: 'o', flow: '문제→방법', why: 'w' })) }
    if (input?.referenceFlow || input?.referenceSentences) return { questions: [], segments: [{ job: 'j', sources: [], lines: [{ part: 'hook', spoken: '끝이 짧아도 묶여요', onScreen: '' }, { part: 'body', spoken: '줄을 반 접어 목에 감아요', onScreen: '' }] }], placeholders: [], why: 'w', check: { swipeRisks: [] } }
    return { questions: [], options: [{ label: 'x', why: 'w', lines: [{ part: 'hook', spoken: '한 줄', onScreen: '' }, { part: 'body', spoken: '두 줄', onScreen: '' }] }], placeholders: [] }
  }
  const value = await generateStage({ db, makeProviders: () => ({ json }) }, session(way), 'script')
  return { calls, value }
}

test('a plan remembers how it uses its one reference; an unknown way is the old one', () => {
  assert.equal(planWay({ topic: { way: 'adapt' } }), 'adapt')
  assert.equal(planWay({ topic: { way: 'x' } }), 'other')
  assert.equal(planWay({}), 'other')
})

test('각색 keeps what the reference tells and says it anew; every stage is told so', async () => {
  const { calls, value } = await run('adapt')
  const a = calls.find(c => c.input?.referenceFlow || c.input?.referenceSentences)
  assert.match(a.instructions, /'레퍼런스 각색'/)
  assert.doesNotMatch(a.instructions, /레퍼런스의 소재·사실·수치·화자 정보는 가져오지 않습니다/, 'the benchmark rule against the reference’s content is not in the 각색 guide')
  assert.match(a.input.planWay.note, /레퍼런스 각색/)
  assert.equal(value.value.options[0].label, '레퍼런스 각색')
})

test('같은 소재로 새 기획 writes all three versions on formulas, none on the reference', async () => {
  const { calls, value } = await run('same')
  assert.equal(calls.some(c => c.input?.referenceFlow || c.input?.referenceSentences), false)
  assert.match(calls.find(c => c.operation === 'studio-script-plan').instructions, /같은 소재로 새로 만드는/)
  assert.equal(value.value.options.some(o => o.reference), false)
})

test('구조만 가져오기 is the reference benchmark, as before', async () => {
  const { calls, value } = await run('other')
  const a = calls.find(c => c.input?.referenceFlow || c.input?.referenceSentences)
  assert.match(a.instructions, /'레퍼런스 공식 그대로'/); assert.equal(a.input.planWay, undefined)
  assert.equal(value.value.options[0].label, '레퍼런스 공식 그대로')
})

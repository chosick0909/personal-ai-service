import test from 'node:test'
import assert from 'node:assert/strict'
import { validateReelAnalysis, validateReelPlan, copiedPhrases, requestReelAnalysis, requestReelPlan, reelAnalysisSchema, reelPlanSchema, reelVideoUrl, reelMedia, reelActivity, reelCoverAnalysis, planThumbnailTitles } from '../src/creator-tools/success-reel-analysis.js'

const script = '종합비타민 약사추천 안사요 사요\n센트룸 안사요\n함량도 낮고 전부 비활성형이라 아쉽습니다\n쏜 리서치 베이직 사요'
const analysisRaw = {
  overview: { summary: '약사가 종합비타민 6개를 사요/안사요로 평가합니다.', topic: '종합비타민 선택', ideaSeed: '성분 기준으로 고르기', uniqueAngle: '전문가 판정',
    commonBelief: '다 비슷하다', contrarianReality: '함량과 형태가 다르다', evidence: ['활성형 여부', '함량', '', '속쓰림', '다섯번째'] },
  hook: { category: '순위·평가', formula: '[주제] [전문가]추천. 안사요 사요', spokenHook: '종합비타민 약사추천', visualHook: '안사요/사요 자막', analysis: '이분법으로 판정' },
  structure: { category: '비교·평가', description: '제품별 판정', analysis: '빠른 판정 리듬',
    steps: [{ role: 'hook', quote: '종합비타민 약사추천', purpose: '주제 제시' }, { role: 'evidence', quote: '지어낸 문장입니다', purpose: '근거' },
      { role: 'method', quote: '쏜 리서치 베이직 사요', purpose: '추천' }] },
  filming: { location: '약국 진열대 앞', shotType: '상반신 정면', onScreen: '약사 얼굴', textOverlay: '상단 큰 자막', editing: '빠른 컷', guide: ['진열대 앞에서 촬영'] },
}

test('analysis keeps only quotes that exist in the transcript', () => {
  const result = validateReelAnalysis(analysisRaw, script)
  assert.equal(result.hook.spokenHook, '종합비타민 약사추천')
  assert.deepEqual(result.structure.steps.map(s => s.quote), ['종합비타민 약사추천', '쏜 리서치 베이직 사요'])
  assert.deepEqual(result.overview.evidence, ['활성형 여부', '함량', '속쓰림', '다섯번째'])
  const invented = validateReelAnalysis({ ...analysisRaw, hook: { ...analysisRaw.hook, spokenHook: '없는 훅 문장' } }, script)
  assert.equal(invented.hook.spokenHook, '종합비타민 약사추천 안사요 사요', 'falls back to the first transcript line')
  assert.equal(validateReelAnalysis({ ...analysisRaw, overview: { ...analysisRaw.overview, summary: '' } }, script), null)
  assert.ok(reelAnalysisSchema.required.includes('filming') && reelPlanSchema.required.includes('storyboard'))
})

const planRaw = {
  title: '선크림 사요/안사요', thumbnailTitles: [{ text: '선크림 안사요 사요', why: '판정 기대' }, { text: '', why: '' }],
  hooks: [{ spoken: '선크림 피부과 실장 추천, 안사요 사요', onScreen: '안사요 vs 사요', why: '판정 기대' }, { spoken: '', onScreen: '', why: '' }],
  script: [{ part: 'hook', spoken: '선크림 피부과 실장 추천, 안사요 사요', onScreen: '안사요 vs 사요', seconds: 3 }, { part: 'body', spoken: '[제품명]은 안사요.', onScreen: '[제품명] ❌', seconds: 4.4 },
    { part: 'weird', spoken: '이건 사요.', onScreen: '', seconds: 999 }],
  storyboard: [{ scene: 7, seconds: 3, shot: '정면', action: '진열대 앞 인사', onScreen: '선크림', spoken: '...' }, { scene: 1, seconds: 4, shot: '제품 클로즈업', action: '제품 들기', onScreen: '', spoken: '' }],
  filming: { location: '화장대', props: ['선크림 3종'], camera: '정면 거치', lighting: '창가 자연광', editing: '2초 컷', checklist: ['제품 라벨 보이게'] },
  caption: { text: '선크림 아무거나 쓰세요?', hashtags: ['#선크림', '스킨 케어', '선크림추천'] }, placeholders: ['[제품명]'],
}

test('plan output is bounded and normalized', () => {
  const plan = validateReelPlan(planRaw)
  assert.equal(plan.hooks.length, 1)
  assert.deepEqual(plan.thumbnailTitles.map(t => t.text), ['선크림 안사요 사요'])
  assert.ok(reelPlanSchema.required.includes('thumbnailTitles'))
  assert.deepEqual(plan.script.map(s => [s.part, s.seconds]), [['hook', 3], ['body', 4], ['body', 180]])
  assert.deepEqual(plan.storyboard.map(s => s.scene), [1, 2])
  assert.deepEqual(plan.caption.hashtags, ['선크림', '스킨케어', '선크림추천'])
  assert.equal(validateReelPlan({ ...planRaw, script: [] }), null)
})

test('copied phrases from the source script are detected, short overlaps are not', () => {
  assert.deepEqual(copiedPhrases(['함량도 낮고 전부 비활성형이라 아쉽습니다'], script).length > 0, true)
  assert.deepEqual(copiedPhrases(['선크림 안사요 사요'], script), [])
})

function fakeDb(rows) {
  const tables = { creator_success_reels: new Map(rows.map(r => [r.shortcode, r])), creator_reel_plans: new Map(), creator_reel_user_analyses: new Map(), user_entitlements: new Map(), coupons: new Map() }
  const calls = []
  return { tables, calls, from(table) {
    const filters = []; let action = 'select', payload, single = false
    const api = {
      select() { return api }, eq(k, v) { filters.push(r => r[k] === v); return api }, gte(k, v) { filters.push(r => r[k] >= v); return api },
      limit() { return api }, order() { return api }, range() { return api }, in(k, v) { filters.push(r => v.includes(r[k])); return api }, maybeSingle() { single = true; return api }, single() { single = true; return api },
      update(p) { action = 'update'; payload = p; return api },
      insert(p) { action = 'insert'; payload = p; return api },
      upsert(p) { action = 'upsert'; payload = p; return api },
      then(resolve) {
        calls.push([table, action])
        if (action === 'insert') { const row = { id: `plan-${tables[table].size + 1}`, status: 'running', created_at: '2026-10-25T00:00:00Z', ...payload }; tables[table].set(row.id, row); return resolve({ data: row, error: null }) }
        if (action === 'upsert') { tables[table].set(`${payload.user_id}:${payload.shortcode}`, payload); return resolve({ data: null, error: null }) }
        const matched = [...tables[table].values()].filter(r => filters.every(f => f(r)))
        if (action === 'update') { matched.forEach(r => Object.assign(r, payload)); return resolve({ data: null, error: null }) }
        resolve({ data: single ? matched[0] ?? null : matched, error: null })
      },
    }
    return api
  } }
}

test('analysis is requested once per reel and shared afterwards', async () => {
  const now = Date.parse('2026-10-25T06:00:00Z')
  const db = fakeDb([{ shortcode: 'Aaaaa1', visible: true, analysis_status: 'none' }, { shortcode: 'Hidden1', visible: false, analysis_status: 'none' }])
  const scheduled = []
  const slots = []
  const deps = { db, makeProviders: () => ({}), schedule: (key, _task, limit) => { scheduled.push(key); slots.push(limit) } }
  assert.deepEqual(await requestReelAnalysis(deps, 'Aaaaa1', now), { status: 'running' })
  assert.equal(db.tables.creator_success_reels.get('Aaaaa1').analysis_status, 'running')
  assert.deepEqual(scheduled, ['analysis:Aaaaa1'])
  assert.deepEqual(slots, [60], 'a whole class starts at once instead of queueing two at a time')
  db.tables.creator_success_reels.get('Aaaaa1').analysis_status = 'ready'
  assert.deepEqual(await requestReelAnalysis(deps, 'Aaaaa1', now), { status: 'ready' })
  assert.equal(scheduled.length, 1)
  await assert.rejects(requestReelAnalysis(deps, 'Hidden1', now), /확인할 수 없는/)
})

test('plans need an analyzed reel and a real brief', async () => {
  const db = fakeDb([{ shortcode: 'Aaaaa1', visible: true, analysis_status: 'ready' }, { shortcode: 'Bbbbb2', visible: true, analysis_status: 'none' }])
  const scheduled = []
  const deps = { db, makeProviders: () => ({}), schedule: key => scheduled.push(key) }
  await assert.rejects(requestReelPlan(deps, 'u1', 'Aaaaa1', '짧음'), /조금 더/)
  await assert.rejects(requestReelPlan(deps, 'u1', 'Bbbbb2', '선크림 리뷰를 하고 싶어요'), /먼저 릴스 분석/)
  const created = await requestReelPlan(deps, 'u1', 'Aaaaa1', '선크림 3종 직접 써본 후기 (30대 지성)')
  assert.equal(created.status, 'running')
  assert.deepEqual(scheduled, [`plan:${created.id}`])
  assert.equal(db.tables.creator_reel_plans.get(created.id).user_id, 'u1')
})

test('video links fall back to the Mac mini lookup and are cached until shortly before expiry', async () => {
  const now = Date.parse('2026-10-25T00:00:00Z')
  const store = new Map(), sets = []
  const redis = { get: async k => store.get(k) ?? null, set: async (k, v, _ex, ttl) => { store.set(k, v); sets.push(ttl) } }
  const oe = Math.floor(now / 1000 + 6 * 3600).toString(16).toUpperCase()
  const cdn = `https://scontent.cdninstagram.com/v/reel.mp4?oe=${oe}`
  let paid = 0
  const providers = { instagramReel: async () => { paid += 1; return { videoUrl: cdn } } }
  const playback = { resolve: async () => null }
  assert.equal(await reelVideoUrl({ providers, redis, playback }, 'Aaaaa1', now), cdn)
  assert.deepEqual(sets, [5 * 3600])
  assert.equal(await reelVideoUrl({ providers, redis, playback }, 'Aaaaa1', now), cdn)
  assert.equal(paid, 1)
  const free = { resolve: async () => ({ url: 'https://x.fbcdn.net/a.mp4', caption: ' 택배비 4,500원만 내세요 ' }) }
  assert.deepEqual(await reelMedia({ providers, redis, playback: free }, 'Bbbbb2', now), { url: 'https://x.fbcdn.net/a.mp4', caption: '택배비 4,500원만 내세요' })
  assert.equal(paid, 1)
  const described = { instagramReel: async () => ({ videoUrl: cdn, caption: '브라이트 캡션' }) }
  assert.equal((await reelMedia({ providers: described, redis, playback }, 'Ddddd4', now)).caption, '브라이트 캡션')
  assert.equal((await reelMedia({ providers: described, redis, playback }, 'Ddddd4', now)).caption, '', 'a cached link carries no caption')
  const bad = { instagramReel: async () => ({ videoUrl: 'https://evil.example/a.mp4' }) }
  await assert.rejects(reelVideoUrl({ providers: bad, redis, playback }, 'Ccccc3', now), /영상을 불러오지/)
})

test('requesting an analysis records the student for 내가 분석한 릴스 and 최근 작업', async () => {
  const now = Date.parse('2026-10-25T06:00:00Z')
  const db = fakeDb([{ shortcode: 'Aaaaa1', username: 'yaksa', visible: true, analysis_status: 'ready' }])
  const deps = { db, makeProviders: () => ({}), schedule: () => {} }
  assert.deepEqual(await requestReelAnalysis(deps, 'Aaaaa1', now, 'u1'), { status: 'ready' })
  assert.equal(db.tables.creator_reel_user_analyses.get('u1:Aaaaa1').shortcode, 'Aaaaa1')
  db.tables.creator_reel_plans.set('p1', { id: 'p1', user_id: 'u1', shortcode: 'Aaaaa1', brief: '선크림 비교하고 싶어요', status: 'ready', plan: { title: '선크림 판정' }, created_at: '2026-10-25T07:00:00Z' })
  const items = await reelActivity(db, 'u1')
  assert.deepEqual(items.map(i => [i.type, i.status, i.username]), [['plan', 'ready', 'yaksa'], ['analysis', 'ready', 'yaksa']])
  assert.equal(items[0].title, '선크림 판정')
})

test('cover titles reuse the workspace thumbnail generator and its cover blueprint', async () => {
  const calls = []
  const generate = async input => { calls.push(input); return { recommendations: [
    { type: 'A', label: '원본 보존형', title: '지성피부 편 안 사요 사요', reason: '원본 판정판 그대로' },
    { type: 'B', label: '후킹 강화형', title: '오후에 번들거리면 탈락', reason: '지성 고민 직격' },
    { type: 'C', label: '3단공식 적용형', title: '백탁 없이 고르는 선크림 3가지 기준', reason: '혜택+키워드+숫자' }] } }
  const titles = await planThumbnailTitles({ generate }, { topic: 'x'.repeat(600), category: '피부', cover: { detectedText: ['안 사요 사요'] } })
  assert.deepEqual(titles.map(t => t.label), ['원본 보존형', '후킹 강화형', '3단공식 적용형'])
  assert.equal(calls[0].topic.length, 500)
  assert.deepEqual(calls[0].imageAnalysis.detectedText, ['안 사요 사요'])
  const canned = async () => ({ recommendations: [{ type: 'A', label: '원본 보존형', title: '번들거리면 안 사요', reason: '' }, { type: 'C', label: '3단공식 적용형', title: '얇아도 커버력 좋은 베이스 루틴 5가지 방법', reason: '', fallback: true }] })
  assert.deepEqual((await planThumbnailTitles({ generate: canned }, { topic: '선크림', cover: null })).map(t => t.text), ['번들거리면 안 사요'])
  assert.deepEqual(await planThumbnailTitles({ generate: async () => { throw new Error('down') } }, { topic: 't', cover: null }), [], 'falls back to the plan model titles')

  const db = { storage: { from: () => ({ download: async () => ({ data: new Blob([Buffer.from('jpg')]), error: null }) }) } }
  const seen = []
  const cover = await reelCoverAnalysis({ db, analyze: async input => { seen.push(input); return { detectedText: ['피부 편'] } } }, { thumbnail_path: 'Aaaaa1.jpg', category: '피부' }, '여드름 연고')
  assert.deepEqual(cover, { detectedText: ['피부 편'] })
  assert.equal(seen[0].mimeType, 'image/jpeg')
  assert.equal(await reelCoverAnalysis({ db, analyze: async () => ({}) }, { thumbnail_path: null }, ''), null)
})

test('a video with no speech or subtitles gets a scene script, each scene paired with what the caption says about it', async () => {
  const { wordlessScript } = await import('../src/creator-tools/success-reel-analysis.js')
  const scenes = [{ shown: '샤워 중에 급히 뛰어나온다', screenText: '', caption: '샤워하다가 아기 울음소리 들리면 후다닥' }, { shown: '식은 커피를 본다', screenText: '또 식었다', caption: '' }, { shown: ' ', screenText: '', caption: '' }]
  let asked = null
  const providers = { json: async (op, _prompt, input, frames) => { asked = { op, input, frames: frames.length }; return { scenes } } }
  const result = await wordlessScript(providers, [{ time: 1 }, { time: 2 }], '독박육아의 현실 샤워하다가 아기 울음소리 들리면 후다닥')
  assert.equal(result.source, 'scenes')
  assert.equal(result.korean, '샤워 중에 급히 뛰어나온다 — 샤워하다가 아기 울음소리 들리면 후다닥\n식은 커피를 본다 — 화면 글 "또 식었다"')
  assert.deepEqual(asked, { op: 'success-reel-scenes', input: { caption: '독박육아의 현실 샤워하다가 아기 울음소리 들리면 후다닥' }, frames: 2 })
  // No caption: a caption part could only be made up.
  assert.equal((await wordlessScript(providers, [], '')).korean, '샤워 중에 급히 뛰어나온다\n식은 커피를 본다 — 화면 글 "또 식었다"')
  assert.equal(await wordlessScript({ json: async () => ({ scenes: [] }) }, [], 'x'), null)
})

test('a trial coupon opens only its own accounts\' reels: detail, analysis and plans refuse the rest', async () => {
  const { forgetReelScopes } = await import('../src/creator-tools/access.js')
  const { canOpenReel } = await import('../src/creator-tools/success-reel-analysis.js')
  const now = Date.parse('2026-10-25T06:00:00Z')
  const db = fakeDb([{ shortcode: 'Aaaaa1', username: 'jini_chaldduk', visible: true, analysis_status: 'ready' }, { shortcode: 'Bbbbb2', username: 'someone_else', visible: true, analysis_status: 'ready' },
    { shortcode: 'Mine01', username: 'upload', visible: false, owner_user_id: 'trial-user', analysis_status: 'ready' }, { shortcode: 'Other1', username: 'upload', visible: false, owner_user_id: 'u9', analysis_status: 'ready' }])
  db.tables.coupons.set('trial', { id: 'trial', reel_accounts: ['jini_chaldduk'] })
  db.tables.user_entitlements.set('g1', { user_id: 'trial-user', coupon_id: 'trial', status: 'active', starts_at: '2026-01-01T00:00:00Z', ends_at: null })
  forgetReelScopes()
  const row = code => db.tables.creator_success_reels.get(code)
  assert.equal(await canOpenReel(db, row('Aaaaa1'), 'trial-user'), true)
  assert.equal(await canOpenReel(db, row('Bbbbb2'), 'trial-user'), false)
  // A row read without its account name is looked up, not waved through.
  assert.equal(await canOpenReel(db, { shortcode: 'Bbbbb2', visible: true }, 'trial-user'), false)
  assert.equal(await canOpenReel(db, { shortcode: 'Aaaaa1', visible: true }, 'trial-user'), true)
  // Their own upload stays theirs; someone else's private one stays closed, as for everyone.
  assert.equal(await canOpenReel(db, row('Mine01'), 'trial-user'), true)
  assert.equal(await canOpenReel(db, row('Other1'), 'trial-user'), false)
  // A member with no limit opens every listed reel.
  assert.equal(await canOpenReel(db, row('Bbbbb2'), 'u1'), true)
  const deps = { db, makeProviders: () => ({}), schedule: () => {} }
  assert.deepEqual(await requestReelAnalysis(deps, 'Aaaaa1', now, 'trial-user'), { status: 'ready' })
  await assert.rejects(requestReelAnalysis(deps, 'Bbbbb2', now, 'trial-user'), /확인할 수 없는 릴스/)
  await assert.rejects(requestReelPlan(deps, 'trial-user', 'Bbbbb2', '선크림 비교하고 싶어요', now), /확인할 수 없는 릴스/)
  assert.equal((await requestReelPlan(deps, 'trial-user', 'Aaaaa1', '선크림 비교하고 싶어요', now)).status, 'running')
  forgetReelScopes()
})

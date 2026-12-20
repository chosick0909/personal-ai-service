import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { shortcodePostedAt, normalizeIngest, qualifyingReels, reviewDecision, ingestAccount, listSuccessReels, successReelReviewSchema, searchTerm, normalizeCaptions, storeReelCaptions, classifyReelCategories, cacheVideoUrl } from '../src/creator-tools/success-reels.js'
import { ingestTokenValid, successReelsEnabled, overseasPlan } from '../src/creator-tools/success-reels-routes.js'
import { keywordsForDay, keywordsForCatchUp, SUCCESS_REEL_KEYWORDS } from '../src/creator-tools/success-reels-keywords.js'
import { CREATOR_CATEGORIES, SUCCESS_REEL_CATEGORIES } from '../src/creator-tools/categories.js'

const NOW = Date.parse('2026-10-25T00:00:00Z')

test('upload dates decode from shortcodes and match dates read from the post pages', () => {
  // Dates read by hand from the Instagram post pages during the 2026-10-23 on-site test.
  for (const [code, day] of [['Dd8xyurzlmx', '2026-10-01'], ['DdTFnCDxcGN', '2026-09-15'], ['DcdnugUTjcE', '2026-08-25'], ['DejMmcehxla', '2026-10-16'], ['DeOnc-nBHV9', '2026-10-08']]) {
    assert.equal(shortcodePostedAt(code).toISOString().slice(0, 10), day)
  }
  assert.equal(shortcodePostedAt('bad code!'), null)
  assert.equal(shortcodePostedAt(''), null)
})

const reel = (shortcode, views, extra = {}) => ({ shortcode, views, likes: 10, comments: 2, caption: 'cap', thumbnailUrl: 'https://scontent-ssn1-1.cdninstagram.com/v/t51/x.jpg', ...extra })
const body = (reels, account = {}) => ({ account: { username: 'Ojirapper_', fullName: '오지랖퍼', biography: '코덕', followers: 6784, ...account }, reels, source: '키워드:피부관리' })

test('ingest input is re-validated and only 500k+ reels from the last 3 months qualify', () => {
  const input = normalizeIngest(body([reel('Dd8xyurzlmx', 1220000), reel('DcdnugUTjcE', 1267000), reel('DejMmcehxla', 499999),
    reel('Dd8xyurzlmx', 1), reel('bad!', 900000), { shortcode: 'DeOnc-nBHV9', views: '600000' }]), NOW)
  assert.equal(input.username, 'ojirapper_')
  assert.deepEqual(input.reels.map(r => r.shortcode), ['Dd8xyurzlmx', 'DcdnugUTjcE', 'DejMmcehxla'])
  assert.deepEqual(qualifyingReels(input.reels, NOW).map(r => r.shortcode), ['Dd8xyurzlmx', 'DcdnugUTjcE'])
  assert.deepEqual(qualifyingReels(input.reels, Date.parse('2026-12-20T00:00:00Z')).map(r => r.shortcode), ['Dd8xyurzlmx'])
  assert.equal(normalizeIngest(body([reel('Dd8xyurzlmx', 1, { thumbnailUrl: 'https://evil.example/x.jpg' })]), NOW).reels[0].thumbnailUrl, null)
  assert.throws(() => normalizeIngest(body([], { username: '../etc' }), NOW), /계정 아이디/)
  assert.throws(() => normalizeIngest(body([], { isPrivate: true }), NOW), /비공개/)
})

test('account decision follows the existing exclusion policy and rejects undecidable accounts', () => {
  const profile = { username: 'creator', fullName: '홍길동', biography: '30대 직장인 홈트', categoryName: '' }
  const ok = { accountType: 'individual_creator', ordinaryCreator: true, productionLevel: 'personal' }
  assert.deepEqual(reviewDecision(ok, profile), { eligible: true, reason: null })
  assert.equal(reviewDecision({ ...ok, ordinaryCreator: null }, profile).eligible, true, 'no fame signal is not a reason to exclude')
  assert.equal(reviewDecision({ ...ok, ordinaryCreator: false }, profile).reason, '연예인·소속사 등 제외 대상')
  assert.equal(reviewDecision({ ...ok, productionLevel: 'professional' }, profile).eligible, false)
  assert.equal(reviewDecision({ ...ok, accountType: 'brand' }, profile).eligible, false)
  assert.equal(reviewDecision(ok, { ...profile, biography: '○○엔터테인먼트 소속' }).eligible, false)
  assert.ok(successReelReviewSchema.required.every(key => key in successReelReviewSchema.properties))
})

test('collector token is checked against a stored SHA-256 only', () => {
  const token = 'a'.repeat(48)
  const env = { CREATOR_REELS_INGEST_TOKEN_SHA256: createHash('sha256').update(token).digest('hex') }
  assert.equal(ingestTokenValid(`Bearer ${token}`, env), true)
  assert.equal(ingestTokenValid(`Bearer ${'b'.repeat(48)}`, env), false)
  assert.equal(ingestTokenValid(token, env), false)
  assert.equal(ingestTokenValid(`Bearer ${token}`, {}), false)
  // Two collectors (Mac mini, Mac Studio), each with its own token.
  const two = { CREATOR_REELS_INGEST_TOKEN_SHA256: `${createHash('sha256').update('c'.repeat(48)).digest('hex')}, ${env.CREATOR_REELS_INGEST_TOKEN_SHA256}` }
  assert.equal(ingestTokenValid(`Bearer ${token}`, two), true); assert.equal(ingestTokenValid(`Bearer ${'c'.repeat(48)}`, two), true)
  assert.equal(ingestTokenValid(`Bearer ${'b'.repeat(48)}`, two), false)
  assert.equal(successReelsEnabled('u1', { CREATOR_SUCCESS_REELS_USER_IDS: 'u0, u1' }), true)
  assert.equal(successReelsEnabled('u2', { CREATOR_SUCCESS_REELS_USER_IDS: 'u0, u1', CREATOR_STUDIO2_ENABLED: 'false' }), false)
  assert.equal(successReelsEnabled('u2', {}), true, 'opens with the studio')
  assert.equal(successReelsEnabled('u2', { CREATOR_SUCCESS_REELS_ENABLED: 'false' }), false)
  assert.equal(successReelsEnabled('u2', { CREATOR_SUCCESS_REELS_ENABLED: 'true' }), true)
})

test('every day covers every category in both regions, and seeds rotate across days', () => {
  const today = keywordsForDay(20751)
  assert.equal(today.length, SUCCESS_REEL_KEYWORDS.length * 2)
  for (const { category } of SUCCESS_REEL_KEYWORDS) {
    assert.ok(today.some(k => k.category === category && k.region === 'domestic'), category)
    assert.ok(today.some(k => k.category === category && k.region === 'overseas'), category)
  }
  const total = SUCCESS_REEL_KEYWORDS.reduce((sum, k) => sum + k.domestic.length + k.overseas.length, 0)
  const seen = new Set()
  const days = Math.max(...SUCCESS_REEL_KEYWORDS.map(k => Math.max(k.domestic.length, k.overseas.length)))
  for (let day = 0; day < days; day += 1) keywordsForDay(day).forEach(k => seen.add(`${k.region}:${k.keyword}`))
  assert.equal(seen.size, total)
})

// Minimal in-memory stand-in for the Supabase query builder used by this module.
function fakeDb() {
  const tables = { creator_reel_accounts: new Map(), creator_success_reels: new Map(), creator_reel_ingest_runs: new Map(), creator_reel_saves: new Map(), creator_reel_user_analyses: new Map(), creator_reference_catalog: new Map(), user_entitlements: new Map(), coupons: new Map() }
  const keys = { creator_reel_accounts: 'username', creator_success_reels: 'shortcode', creator_reel_ingest_runs: 'id' }
  const uploads = new Map()
  const builder = table => {
    const filters = []
    let action = 'select', payload, single = false, range, limit, head = false
    const orders = []
    const run = () => {
      const rows = [...tables[table].values()].filter(row => filters.every(([k, v]) => k === null ? v(row) : row[k] === v))
      if (action === 'upsert') { const key = keys[table]; tables[table].set(payload[key], { ...(tables[table].get(payload[key]) || {}), ...payload }); return null }
      if (action === 'update') { rows.forEach(row => Object.assign(row, payload)); return null }
      let out = rows
      // Descending with nulls last, like the queries in the module.
      // Several orders sort by the first, then the next for ties (an ascending one where asked).
      const by = ([k, up]) => (a, b) => (a[k] ?? '') === (b[k] ?? '') ? 0 : ((b[k] ?? '') > (a[k] ?? '') ? 1 : -1) * (up ? -1 : 1)
      if (orders.length) out = [...out].sort((a, b) => orders.reduce((n, o) => n || by(o)(a, b), 0))
      if (range) out = out.slice(range[0], range[1] + 1)
      if (limit) out = out.slice(0, limit)
      return single ? out[0] ?? null : out
    }
    const api = {
      select(_columns, options) { head = Boolean(options?.head); return api },
      // 'analysis->>kind' reads a key inside the analysis, as the queries that tell reels and carousels apart do.
      eq(k, v) { const [col, key] = k.split('->>'); filters.push(key ? [null, row => row[col]?.[key] === v] : [k, v]); return api },
      is(k, v) { const [col, key] = k.split('->>'); filters.push([null, row => ((key ? row[col]?.[key] : row[col]) ?? null) === v]); return api }, maybeSingle() { single = true; return api },
      neq(k, v) { filters.push([null, row => row[k] !== v]); return api }, gte(k, v) { filters.push([null, row => row[k] != null && row[k] >= v]); return api }, gt(k, v) { filters.push([null, row => row[k] != null && row[k] > v]); return api }, lte(k, v) { filters.push([null, row => row[k] != null && row[k] <= v]); return api }, lt(k, v) { filters.push([null, row => row[k] != null && row[k] < v]); return api },
      upsert(row) { action = 'upsert'; payload = row; return api }, update(row) { action = 'update'; payload = row; return api },
      in(k, values) { filters.push([null, row => values.includes(row[k])]); return api },
      not(k, op, v) { filters.push([null, row => !(op === 'is' && row[k] === v)]); return api },
      order(k, options) { orders.push([k, options?.ascending === true]); return api }, range(a, b) { range = [a, b]; return api }, limit(n) { limit = n; return api },
      // Supports the "field.ilike.%term%,field.ilike.%term%" form used for search.
      or(expr) {
        const value = v => v === 'true' ? true : v === 'false' ? false : v
        const parts = expr.split(',').map(p => p.match(/^(\w+)\.(ilike|is|eq|neq|lt)\.(.*)$/))
        const num = t => (/^\d+$/.test(t) ? Number(t) : t)
        const hit = (row, [, f, op, t]) => op === 'ilike' ? String(row[f] ?? '').toLowerCase().includes(t.replace(/^%|%$/g, '').toLowerCase())
          : op === 'is' ? (row[f] ?? null) === (t === 'null' ? null : value(t)) : op === 'lt' ? row[f] != null && row[f] < num(t) : op === 'neq' ? row[f] != null && row[f] !== value(t) : row[f] === value(t)
        filters.push([null, row => parts.some(part => hit(row, part))]); return api },
      then(resolve) { const data = run(); resolve(head ? { data: null, count: data.length, error: null } : { data, error: null }) },
    }
    return api
  }
  return { tables, uploads, from: builder, storage: { from: () => ({
    upload: async (path, data) => { uploads.set(path, data); return { error: null } },
    createSignedUrls: async paths => ({ data: paths.map(path => ({ path, signedUrl: `https://signed/${path}` })), error: null }),
  }) } }
}

test('ingest reviews once, stores thumbnails, and shows only eligible accounts', async () => {
  const db = fakeDb()
  const calls = []
  const providers = { json: async (operation, _prompt, input, frames) => {
    calls.push({ operation, input, frames })
    return { accountType: 'individual_creator', accountTypeEvidence: ['본인 경험'], ordinaryCreator: true, ordinaryCreatorEvidence: ['개인 메일'],
      productionLevel: 'personal', productionEvidence: ['매장·집 촬영'], monetizationEvidence: [], replicability: 85, replicabilityEvidence: ['스마트폰'],
      category: '뷰티', region: 'domestic', regionEvidence: ['국내 매장'], language: 'ko',
      reels: input.successReels.map(r => ({ shortcode: r.shortcode, faceVisibility: 'hidden', captionKo: '' })) }
  } }
  const readImage = async () => `data:image/jpeg;base64,${Buffer.from('jpeg').toString('base64')}`
  const payload = body([reel('Dd8xyurzlmx', 1220000), reel('DdTFnCDxcGN', 576000), reel('DejMmcehxla', 21000)])
  const first = await ingestAccount({ db, providers, readImage, now: NOW }, payload)
  assert.deepEqual(first, { username: 'ojirapper_', qualified: 2, saved: 2, eligible: true, reason: null, category: '뷰티' }, 'the category tells the collector which turn its suggestions take')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].operation, 'success-reel-review')
  assert.ok(calls[0].frames.length >= 2)
  assert.deepEqual([...db.uploads.keys()].sort(), ['Dd8xyurzlmx.jpg', 'DdTFnCDxcGN.jpg'])
  const stored = db.tables.creator_success_reels.get('Dd8xyurzlmx')
  assert.equal(stored.visible, true)
  assert.equal(stored.posted_at.slice(0, 10), '2026-10-01')
  assert.equal(stored.category, '뷰티')
  assert.equal(stored.face_visibility, 'hidden')

  // A second run within 30 days reuses the review and updates the numbers only.
  await ingestAccount({ db, providers, readImage, now: NOW + 86400000 }, body([reel('Dd8xyurzlmx', 1300000), reel('DdTFnCDxcGN', 580000)]))
  assert.equal(calls.length, 1)
  assert.equal(db.tables.creator_success_reels.get('Dd8xyurzlmx').views, 1300000)

  db.tables.creator_reel_ingest_runs.set('r1', { id: 'r1', finished_at: '2026-10-24T18:42:00Z' })
  db.tables.creator_reel_ingest_runs.set('r2', { id: 'r2', finished_at: null })
  db.tables.creator_reel_ingest_runs.set('r3', { id: 'r3', finished_at: '2026-10-23T18:40:00Z' })
  const list = await listSuccessReels(db, { sort: 'views' })
  assert.equal(list.lastUpdatedAt, '2026-10-24T18:42:00Z')
  assert.deepEqual(list.reels.map(r => r.shortcode), ['Dd8xyurzlmx', 'DdTFnCDxcGN'])
  assert.equal(list.reels[0].thumbnailUrl, 'https://signed/Dd8xyurzlmx.jpg')
  assert.equal(list.reels[0].permalink, 'https://www.instagram.com/reel/Dd8xyurzlmx/')
})

test('rejected accounts keep their reels hidden', async () => {
  const db = fakeDb()
  const providers = { json: async (_op, _p, input) => ({ accountType: 'brand', accountTypeEvidence: ['쇼핑몰'], ordinaryCreator: null, ordinaryCreatorEvidence: [],
    productionLevel: 'professional', productionEvidence: [], monetizationEvidence: [], replicability: 10, replicabilityEvidence: [],
    category: '뷰티', region: 'overseas', regionEvidence: [], language: 'en',
    reels: input.successReels.map(r => ({ shortcode: r.shortcode, faceVisibility: 'visible', captionKo: '번역' })) }) }
  const result = await ingestAccount({ db, providers, readImage: async () => 'data:image/jpeg;base64,AA==', now: NOW }, body([reel('Dd8xyurzlmx', 3220000)]))
  assert.equal(result.eligible, false)
  assert.equal(db.tables.creator_success_reels.get('Dd8xyurzlmx').visible, false)
  assert.equal((await listSuccessReels(db, {})).reels.length, 0)
})

test('a reel a student analyzed or saved stays listed when its account is later rejected', async () => {
  const db = fakeDb()
  db.tables.creator_success_reels.set('Dd8xyurzlmx', { shortcode: 'Dd8xyurzlmx', visible: true, analysis_status: 'ready', thumbnail_path: 'Dd8xyurzlmx.jpg' })
  db.tables.creator_success_reels.set('DdTFnCDxcGN', { shortcode: 'DdTFnCDxcGN', visible: true, analysis_status: 'none', thumbnail_path: 'DdTFnCDxcGN.jpg' })
  db.tables.creator_success_reels.set('DejMmcehxla', { shortcode: 'DejMmcehxla', visible: true, analysis_status: 'none', thumbnail_path: 'DejMmcehxla.jpg' })
  db.tables.creator_reel_saves.set('u1:DdTFnCDxcGN', { user_id: 'u1', shortcode: 'DdTFnCDxcGN' })
  const providers = { json: async (_op, _p, input) => ({ accountType: 'brand', accountTypeEvidence: [], ordinaryCreator: false, ordinaryCreatorEvidence: [],
    productionLevel: 'professional', productionEvidence: [], monetizationEvidence: [], replicability: 10, replicabilityEvidence: [],
    category: '뷰티', region: 'domestic', regionEvidence: [], language: 'ko',
    reels: input.successReels.map(r => ({ shortcode: r.shortcode, faceVisibility: 'visible', captionKo: '' })) }) }
  await ingestAccount({ db, providers, readImage: async () => 'data:image/jpeg;base64,AA==', now: NOW },
    body([reel('Dd8xyurzlmx', 1220000), reel('DdTFnCDxcGN', 900000), reel('DejMmcehxla', 800000)]))
  assert.equal(db.tables.creator_success_reels.get('Dd8xyurzlmx').visible, true, 'analyzed')
  assert.equal(db.tables.creator_success_reels.get('DdTFnCDxcGN').visible, true, 'saved')
  assert.equal(db.tables.creator_success_reels.get('DejMmcehxla').visible, false, 'untouched reels follow the review')
})

test('success reels split skin from beauty and add trend-board topics without touching shared categories', () => {
  for (const name of ['피부', '뷰티', '먹방', '일상', '부업', '부동산', '다이어트·운동']) assert.ok(SUCCESS_REEL_CATEGORIES.includes(name), name)
  assert.equal(new Set(SUCCESS_REEL_CATEGORIES).size, SUCCESS_REEL_CATEGORIES.length)
  assert.deepEqual(successReelReviewSchema.properties.category.enum, SUCCESS_REEL_CATEGORIES)
  // Every searchable category exists, and every category except 기타 is searched.
  assert.ok(SUCCESS_REEL_KEYWORDS.every(k => SUCCESS_REEL_CATEGORIES.includes(k.category)))
  assert.deepEqual(SUCCESS_REEL_CATEGORIES.filter(c => c !== '기타' && !SUCCESS_REEL_KEYWORDS.some(k => k.category === c)), [])
  assert.ok(!CREATOR_CATEGORIES.includes('피부'), 'other creator tools keep their own list')
})

test('search matches caption, translation, account and audio, and strips filter syntax', async () => {
  assert.equal(searchTerm('다이소, 꿀템)(%*'), '다이소 꿀템')
  assert.equal(searchTerm('  @ojirapper_  '), '@ojirapper_')
  assert.equal(searchTerm('x'.repeat(80)).length, 40)
  assert.equal(searchTerm(42), '')
  const db = fakeDb()
  const base = { visible: true, views: 600000, posted_at: '2026-10-01T00:00:00Z', thumbnail_path: null }
  db.tables.creator_success_reels.set('A1aaaa', { ...base, shortcode: 'A1aaaa', username: 'ojirapper_', caption: '다이소 대란템 대결', caption_ko: null, audio: null })
  db.tables.creator_success_reels.set('B2bbbb', { ...base, shortcode: 'B2bbbb', username: 'glowbyjess', caption: 'The one skincare step', caption_ko: '다들 건너뛰는 스킨케어 단계', audio: 'Pump It' })
  db.tables.creator_success_reels.set('C3cccc', { ...base, shortcode: 'C3cccc', username: 'hidden', caption: '다이소 꿀템', visible: false })
  const codes = async q => (await listSuccessReels(db, { q })).reels.map(r => r.shortcode)
  assert.deepEqual(await codes('다이소'), ['A1aaaa'])
  assert.deepEqual(await codes('스킨케어'), ['B2bbbb'])
  assert.deepEqual(await codes('GLOWBY'), ['B2bbbb'])
  assert.deepEqual(await codes('pump'), ['B2bbbb'])
  assert.deepEqual((await codes('')).sort(), ['A1aaaa', 'B2bbbb'])
})

test('celebrity-size accounts are rejected before AI review', async () => {
  const db = fakeDb()
  let calls = 0
  const providers = { json: async () => { calls += 1; return {} } }
  const result = await ingestAccount({ db, providers, readImage: async () => 'data:image/jpeg;base64,AA==', now: NOW },
    body([reel('Dd8xyurzlmx', 29695484)], { username: 'kendalljenner', followers: 277683563 }))
  assert.deepEqual(result, { username: 'kendalljenner', qualified: 1, saved: 0, eligible: false, reason: '초대형 계정(유명인)' })
  assert.equal(calls, 0)
  assert.equal(db.tables.creator_success_reels.size, 0)
  assert.equal(db.tables.creator_reel_accounts.get('kendalljenner').eligible, false)
})

test('students see 분석됨 only on reels they analyzed themselves', async () => {
  const db = fakeDb()
  const base = { visible: true, views: 600000, posted_at: '2026-10-01T00:00:00Z', thumbnail_path: null, analysis_status: 'ready' }
  db.tables.creator_success_reels.set('Aaaaa1', { ...base, shortcode: 'Aaaaa1' })
  db.tables.creator_success_reels.set('Bbbbb2', { ...base, shortcode: 'Bbbbb2' })
  db.tables.creator_reel_user_analyses.set('u1:Aaaaa1', { user_id: 'u1', shortcode: 'Aaaaa1' })
  const mine = await listSuccessReels(db, {}, 'u1')
  assert.deepEqual(Object.fromEntries(mine.reels.map(r => [r.shortcode, r.analysisStatus])), { Aaaaa1: 'ready', Bbbbb2: 'none' })
  const other = await listSuccessReels(db, {}, 'u2')
  assert.ok(other.reels.every(r => r.analysisStatus === 'none'))
  assert.deepEqual((await listSuccessReels(db, { analyzed: '1' }, 'u1')).reels.map(r => r.shortcode), ['Aaaaa1'])
})

test('accounts vetted for 계정 추천 are listed even when the AI review would reject them', async () => {
  const db = fakeDb()
  db.tables.creator_reference_catalog.set('ojirapper_', { username: 'ojirapper_', active: true })
  const providers = { json: async (_op, _p, input) => ({ accountType: 'brand', accountTypeEvidence: [], ordinaryCreator: false, ordinaryCreatorEvidence: [],
    productionLevel: 'professional', productionEvidence: [], monetizationEvidence: [], replicability: 10, replicabilityEvidence: [],
    category: '뷰티', region: 'domestic', regionEvidence: [], language: 'ko',
    reels: input.successReels.map(r => ({ shortcode: r.shortcode, faceVisibility: 'visible', captionKo: '' })) }) }
  const result = await ingestAccount({ db, providers, readImage: async () => 'data:image/jpeg;base64,AA==', now: NOW }, body([reel('Dd8xyurzlmx', 1220000)]))
  assert.equal(result.eligible, true)
  assert.equal(db.tables.creator_success_reels.get('Dd8xyurzlmx').visible, true)
  assert.equal(db.tables.creator_success_reels.get('Dd8xyurzlmx').category, '뷰티', 'the review still classifies the reel')
})

test('catch-up keywords search every seed of short categories and one pair elsewhere', () => {
  const plan = keywordsForCatchUp(3, ['피부', '부업'])
  assert.equal(plan.filter(k => k.category === '피부').length, 7)
  assert.equal(plan.filter(k => k.category === '부업').length, 7)
  assert.equal(plan.filter(k => k.category === '먹방').length, 2)
  assert.equal(plan.filter(k => k.category === '피부')[0].keyword, keywordsForDay(3).find(k => k.category === '피부').keyword, 'the usual seed comes first')
})

test('captions read from reel pages are stored, and a revisit without one keeps the stored caption', async () => {
  const db = fakeDb()
  const providers = { json: async (_op, _p, input) => ({ accountType: 'individual_creator', accountTypeEvidence: [], ordinaryCreator: true, ordinaryCreatorEvidence: [],
    productionLevel: 'personal', productionEvidence: [], monetizationEvidence: [], replicability: 80, replicabilityEvidence: [],
    category: '피부', region: 'domestic', regionEvidence: [], language: 'ko',
    reels: input.successReels.map(r => ({ shortcode: r.shortcode, faceVisibility: 'visible', captionKo: '' })) }) }
  const deps = { db, providers, readImage: async () => 'data:image/jpeg;base64,AA==', now: NOW }
  await ingestAccount(deps, body([reel('Dd8xyurzlmx', 1220000, { caption: '' })]))
  assert.equal(db.tables.creator_success_reels.get('Dd8xyurzlmx').caption, '')
  assert.deepEqual(normalizeCaptions({ captions: [{ shortcode: 'Dd8xyurzlmx', caption: ' 택배비 4,500원만 내세요 ' }, { shortcode: 'Dd8xyurzlmx', caption: 'dup' }, { shortcode: 'bad!', caption: 'x' }, { shortcode: 'DcdnugUTjcE', caption: '' }] }),
    [{ shortcode: 'Dd8xyurzlmx', caption: '택배비 4,500원만 내세요', videoUrl: null, views: null, likes: null, comments: null, thumbnailUrl: null }])
  assert.throws(() => normalizeCaptions({ captions: 'no' }), /캡션 목록/)
  db.tables.creator_success_reels.get('Dd8xyurzlmx').analysis_status = 'ready'
  const stored = await storeReelCaptions(db, { captions: [{ shortcode: 'Dd8xyurzlmx', caption: '택배비 4,500원만 내세요' }, { shortcode: 'DcdnugUTjcE', caption: '없는 릴스' }] })
  assert.equal(stored.saved, 1, 'unknown shortcodes are ignored'); assert.deepEqual(stored.reanalyze, ['Dd8xyurzlmx']); assert.deepEqual(stored.filled.map(f => f.shortcode), ['Dd8xyurzlmx'])
  assert.equal(db.tables.creator_success_reels.get('Dd8xyurzlmx').caption, '택배비 4,500원만 내세요')
  assert.equal(db.tables.creator_success_reels.get('Dd8xyurzlmx').analysis_status, 'none', 'an analysis made without the caption is redone')
  assert.deepEqual(await storeReelCaptions(db, { captions: [{ shortcode: 'Dd8xyurzlmx', caption: '택배비 4,500원만 내세요' }] }), { saved: 1, reanalyze: [], filled: [] })
  await ingestAccount({ ...deps, now: NOW + 86400000 }, body([reel('Dd8xyurzlmx', 1300000, { caption: '' })]))
  assert.equal(db.tables.creator_success_reels.get('Dd8xyurzlmx').caption, '택배비 4,500원만 내세요', 'the reels tab never carries captions')
  await ingestAccount({ ...deps, now: NOW + 2 * 86400000 }, body([reel('Dd8xyurzlmx', 1300000, { caption: '새 캡션' })]))
  assert.equal(db.tables.creator_success_reels.get('Dd8xyurzlmx').caption, '새 캡션')
})

test('captions can carry the reel video link, which is cached until shortly before it expires', async () => {
  const store = new Map(), sets = []
  const redis = { set: async (k, v, _ex, ttl) => { store.set(k, v); sets.push(ttl) }, exists: async k => store.has(k) ? 1 : 0 }
  const now = Date.parse('2026-10-25T00:00:00Z')
  const oe = Math.floor(now / 1000 + 30 * 86400).toString(16).toUpperCase()
  const cdn = `https://scontent.cdninstagram.com/v/reel.mp4?oe=${oe}`
  assert.equal(await cacheVideoUrl(redis, 'Dd8xyurzlmx', cdn, now), true)
  assert.equal(store.get('success-reel-video:Dd8xyurzlmx'), cdn); assert.equal(sets[0], 5 * 86400, 'capped at five days')
  assert.equal(await cacheVideoUrl(redis, 'Dd8xyurzlmx', 'https://evil.example/a.mp4', now), false)
  assert.deepEqual(normalizeCaptions({ captions: [{ shortcode: 'DcdnugUTjcE', caption: '', videoUrl: cdn }] }), [{ shortcode: 'DcdnugUTjcE', caption: '', videoUrl: cdn, views: null, likes: null, comments: null, thumbnailUrl: null }])
  const db = fakeDb()
  db.tables.creator_success_reels.set('DcdnugUTjcE', { shortcode: 'DcdnugUTjcE', username: 'u', caption: '', analysis_status: 'none' })
  const result = await storeReelCaptions(db, { captions: [{ shortcode: 'DcdnugUTjcE', caption: '욕실 청소', videoUrl: cdn }] }, redis, { now })
  assert.deepEqual(result, { saved: 1, reanalyze: [], filled: [{ shortcode: 'DcdnugUTjcE', username: 'u', caption: '욕실 청소' }] })
  assert.equal(store.get('success-reel-video:DcdnugUTjcE'), cdn)
})

test('reel categories are re-read from captions and marked as checked', async () => {
  const db = fakeDb()
  db.tables.creator_success_reels.set('A', { shortcode: 'A', username: 'liv', caption: '하수구에 한 알 넣어두면 한달 내내 깨끗', category: '부업', visible: true })
  db.tables.creator_success_reels.set('B', { shortcode: 'B', username: 'x', caption: '', category: '일상', visible: true })
  const providers = { json: async (op, _p, input) => { assert.equal(op, 'success-reel-category'); assert.deepEqual(input.reels.map(r => r.shortcode), ['A']); return { reels: [{ shortcode: 'A', category: '살림' }] } } }
  assert.equal(await classifyReelCategories(db, providers, [...db.tables.creator_success_reels.values()], NOW), 1)
  assert.equal(db.tables.creator_success_reels.get('A').category, '살림')
  assert.ok(db.tables.creator_success_reels.get('A').category_checked_at)
  assert.equal(db.tables.creator_success_reels.get('B').category_checked_at, undefined, 'no caption, nothing to judge')
})

test("a caption does not move a reel to the other region once its account's review decided it; it fills only an unknown one", async () => {
  const db = fakeDb()
  db.tables.creator_success_reels.set('K', { shortcode: 'K', username: 'korean.maker', caption: 'holiday hair inspo #kbeauty', region: 'domestic', visible: true })
  db.tables.creator_success_reels.set('U', { shortcode: 'U', username: 'nobody', caption: 'holiday hair inspo', region: null, visible: true })
  const providers = { json: async (_op, _p, input) => ({ reels: input.reels.map(r => ({ shortcode: r.shortcode, category: '뷰티', region: 'overseas' })) }) }
  await classifyReelCategories(db, providers, [...db.tables.creator_success_reels.values()], NOW)
  assert.equal(db.tables.creator_success_reels.get('K').region, 'domestic')
  assert.equal(db.tables.creator_success_reels.get('U').region, 'overseas')
  assert.equal(db.tables.creator_success_reels.get('U').visible, false, 'an overseas reel under 3,000,000 plays leaves the list')
  assert.equal(db.tables.creator_success_reels.get('K').visible, true)
  db.tables.creator_success_reels.set('B', { shortcode: 'B', username: 'abroad', caption: 'big one', region: 'overseas', views: 4000000, posted_at: new Date(NOW - 30 * 86400000).toISOString(), visible: true })
  db.tables.creator_success_reels.set('R', { shortcode: 'R', username: 'abroad', caption: 'picked', region: null, views: 10000, recommended: true, visible: true })
  await classifyReelCategories(db, providers, ['B', 'R'].map(k => db.tables.creator_success_reels.get(k)), NOW)
  assert.equal(db.tables.creator_success_reels.get('B').visible, true, '3,000,000+ within 6 months stays')
  assert.equal(db.tables.creator_success_reels.get('R').visible, true, 'a 추천 reel stays whatever its views')
})

test('a student link read from its page gets real counts, a cover, and joins the archive when it qualifies', async () => {
  const db = fakeDb()
  db.tables.creator_success_reels.set('Dd8xyurzlmx', { shortcode: 'Dd8xyurzlmx', username: 'hyenim', caption: '', views: 0, likes: null, comments: null, thumbnail_path: null, source: 'upload-link', visible: false, analysis_status: 'ready', posted_at: '2026-10-01T00:00:00Z' })
  const readImage = async () => `data:image/jpeg;base64,${Buffer.from('jpeg').toString('base64')}`
  const result = await storeReelCaptions(db, { captions: [{ shortcode: 'Dd8xyurzlmx', caption: '99%가 거꾸로 하는 수익화', views: 812000, likes: 12000, comments: 300, thumbnailUrl: 'https://scontent-ssn1-1.cdninstagram.com/v/t51/x.jpg' }] }, null, { readImage, now: NOW })
  const row = db.tables.creator_success_reels.get('Dd8xyurzlmx')
  assert.equal(row.views, 812000); assert.equal(row.likes, 12000); assert.equal(row.thumbnail_path, 'Dd8xyurzlmx.jpg'); assert.equal(row.caption, '99%가 거꾸로 하는 수익화')
  assert.equal(row.visible, true, '500k+ within three months with a cover is listed'); assert.deepEqual(result.reanalyze, ['Dd8xyurzlmx'])
  db.tables.creator_success_reels.set('DcdnugUTjcE', { shortcode: 'DcdnugUTjcE', username: 'x', caption: 'c', views: 0, thumbnail_path: null, source: 'upload-link', visible: false, analysis_status: 'none', posted_at: '2026-10-01T00:00:00Z' })
  await storeReelCaptions(db, { captions: [{ shortcode: 'DcdnugUTjcE', views: 12000 }] }, null, { now: NOW })
  assert.equal(db.tables.creator_success_reels.get('DcdnugUTjcE').views, 12000); assert.equal(db.tables.creator_success_reels.get('DcdnugUTjcE').visible, false)
})

test('reels whose views come from a character IP or a seeding box are judged unfit and left out of the list', async () => {
  const db = fakeDb()
  db.tables.creator_success_reels.set('A', { shortcode: 'A', username: 'manpick', caption: '미쳤어... #더샘 #먼작귀 #시딩깡', category: '부업', visible: true, posted_at: '2026-10-17T00:00:00Z', views: 830000 })
  db.tables.creator_success_reels.set('B', { shortcode: 'B', username: 'good.yaksa', caption: '비염약의 모든 것 정리본', category: '피부', visible: true, posted_at: '2026-10-11T00:00:00Z', views: 673000 })
  const verdicts = { A: { category: '뷰티', referenceFit: false, fitReason: '먼작귀 콜라보 시딩 언박싱' }, B: { category: '건강', referenceFit: true, fitReason: '' } }
  const providers = { json: async (_op, _p, input) => ({ reels: input.reels.map(r => ({ shortcode: r.shortcode, region: 'domestic', ...verdicts[r.shortcode] })) }) }
  await classifyReelCategories(db, providers, [...db.tables.creator_success_reels.values()], NOW)
  assert.equal(db.tables.creator_success_reels.get('A').category, '뷰티'); assert.equal(db.tables.creator_success_reels.get('A').reference_fit, false)
  assert.equal(db.tables.creator_success_reels.get('B').category, '건강')
  assert.deepEqual((await listSuccessReels(db, {})).reels.map(r => r.shortcode), ['B'])
})

test('추천 reels show with a tag even when judged unfit, the 추천 filter lists only them, and a cover makes a new one visible', async () => {
  const db = fakeDb()
  db.tables.creator_success_reels.set('R', { shortcode: 'R', username: 'pick', caption: '추천', category: '살림', visible: true, recommended: true, reference_fit: false, posted_at: '2026-01-01T00:00:00Z', views: 1200 })
  db.tables.creator_success_reels.set('N', { shortcode: 'N', username: 'other', caption: '일반', category: '살림', visible: true, posted_at: '2026-10-11T00:00:00Z', views: 673000 })
  const all = await listSuccessReels(db, {})
  assert.deepEqual(all.reels.map(r => [r.shortcode, r.recommended]).sort(), [['N', false], ['R', true]])
  assert.deepEqual((await listSuccessReels(db, { recommended: '1' })).reels.map(r => r.shortcode), ['R'])
  db.tables.creator_success_reels.set('DdP6KGYTlRy', { shortcode: 'DdP6KGYTlRy', username: 'pick2', caption: '', visible: false, recommended: true, source: 'recommended', posted_at: '2025-01-01T00:00:00Z', views: 0, thumbnail_path: 'DdP6KGYTlRy.jpg' })
  await storeReelCaptions(db, { captions: [{ shortcode: 'DdP6KGYTlRy', caption: '새 추천', views: 3000 }] }, null, { now: NOW })
  assert.equal(db.tables.creator_success_reels.get('DdP6KGYTlRy').visible, true, 'old, low-view 추천 reel still joins once it has a cover')
})

test('reference fit is judged by where the views came from, in both the account review and the per-reel check', async () => {
  const { REFERENCE_FIT_RULE, reelCategoryPrompt } = await import('../src/creator-tools/success-reels.js')
  assert.ok(reelCategoryPrompt.includes(REFERENCE_FIT_RULE))
  assert.match(REFERENCE_FIT_RULE, /조회수가 어디에서 나왔는지/)
  // Principles, not patches: no specific place, brand or person in the rule.
  for (const word of ['롯데월드', '불꽃놀이', '디즈니']) assert.ok(!REFERENCE_FIT_RULE.includes(word), word)
})

test('with no sort chosen, reels that already have an analysis come first, then the rest, across pages', async () => {
  const db = fakeDb()
  for (let i = 0; i < 60; i += 1) db.tables.creator_success_reels.set(`Code${String(i).padStart(4, '0')}x`, { shortcode: `Code${String(i).padStart(4, '0')}x`, visible: true, reference_fit: true,
    posted_at: new Date(Date.UTC(2026, 8, 1 + i)).toISOString(), analysis_status: i % 10 === 0 ? 'ready' : 'none', views: 600000 })
  const first = (await listSuccessReels(db, {})).reels
  assert.equal(first.length, 48)
  assert.deepEqual(first.slice(0, 6).map(r => r.shortcode), ['Code0050x', 'Code0040x', 'Code0030x', 'Code0020x', 'Code0010x', 'Code0000x'])
  assert.equal(first[6].shortcode, 'Code0059x')
  const second = (await listSuccessReels(db, { page: '1' })).reels
  assert.equal(second.length, 12)
  assert.equal(new Set([...first, ...second].map(r => r.shortcode)).size, 60)
})

test('with no sort chosen, analysed 추천 reels lead, then other analysed ones, then unanalysed 추천, then the rest', async () => {
  const db = fakeDb()
  const add = (shortcode, day, status, recommended) => db.tables.creator_success_reels.set(shortcode, { shortcode, visible: true, reference_fit: true, posted_at: new Date(Date.UTC(2026, 9, day)).toISOString(), analysis_status: status, recommended, views: 600000 })
  add('PlainNew1', 9, 'none', false); add('RecNone1', 8, 'none', true); add('ReadyOld1', 1, 'ready', false); add('ReadyRec1', 2, 'ready', true); add('ReadyNew1', 7, 'ready', null)
  assert.deepEqual((await listSuccessReels(db, {})).reels.map(r => r.shortcode), ['ReadyRec1', 'ReadyNew1', 'ReadyOld1', 'RecNone1', 'PlainNew1'])
})

test('analysed 추천 reels that meet the archive bar (3 months, 500,000+) come first, then older 500,000+ ones, then smaller ones', async () => {
  const db = fakeDb()
  const day = d => new Date(Date.now() - d * 86400000).toISOString()
  const add = (shortcode, daysAgo, views) => db.tables.creator_success_reels.set(shortcode, { shortcode, visible: true, reference_fit: true, posted_at: day(daysAgo), analysis_status: 'ready', recommended: true, views })
  add('NewSmall1', 1, 8000); add('OldBig1', 200, 3000000); add('FitOld1', 60, 900000); add('FitNew1', 5, 600000)
  assert.deepEqual((await listSuccessReels(db, {})).reels.map(r => r.shortcode), ['FitNew1', 'FitOld1', 'OldBig1', 'NewSmall1'])
})

test('reel fields are judged one reel at a time from the topic and script, and the region is stored per reel', async () => {
  const db = fakeDb()
  const rows = Array.from({ length: 13 }, (_, i) => ({ shortcode: `Cat${String(i).padStart(3, '0')}x`, username: 'maker', caption: '',
    analysis: { overview: { topic: `주제 ${i}` }, transcript: { korean: '대본' } } }))
  for (const row of rows) db.tables.creator_success_reels.set(row.shortcode, { ...row })
  const sizes = []
  const providers = { json: async (_op, _p, input) => { sizes.push(input.reels.length)
    // The model may write back a different id; a single reel's answer is still that reel's.
    return { reels: input.reels.map(r => ({ shortcode: r.shortcode === 'Cat005x' ? 'Cat006x' : r.shortcode, category: '요리', region: 'domestic', referenceFit: true, fitReason: '' })) } } }
  assert.equal(await classifyReelCategories(db, providers, rows), 13)
  assert.deepEqual(sizes, Array(13).fill(1))
  assert.equal(db.tables.creator_success_reels.get('Cat005x').category, '요리')
  assert.equal(db.tables.creator_success_reels.get('Cat012x').region, 'domestic')
})

test('fit follows from where the views came from: only the creator\'s own planning keeps a reel in the list', async () => {
  const { withFit, VIEWS_SOURCES, reelCategorySchema } = await import('../src/creator-tools/success-reels.js')
  assert.deepEqual(reelCategorySchema.properties.reels.items.properties.viewsSource.enum, VIEWS_SOURCES)
  const db = fakeDb()
  const rows = [['P', 'othersFootage'], ['G', 'creator'], ['F', 'subject']].map(([shortcode, viewsSource]) => ({ shortcode, username: 'u', caption: '캡션', visible: true, posted_at: '2026-10-11T00:00:00Z', views: 600000, viewsSource }))
  for (const row of rows) db.tables.creator_success_reels.set(row.shortcode, { ...row })
  const providers = { json: async (_op, _p, input) => ({ reels: input.reels.map(r => ({ shortcode: r.shortcode, category: '기타', region: 'domestic', viewsSource: rows.find(x => x.shortcode === r.shortcode).viewsSource, fitReason: '' })) }) }
  await classifyReelCategories(db, providers, rows, NOW)
  assert.deepEqual(rows.map(r => db.tables.creator_success_reels.get(r.shortcode).reference_fit), [false, true, false])
  assert.equal(withFit({ viewsSource: 'unknown' }).referenceFit, undefined, 'an unreadable answer leaves the stored fit alone')
})

test('reels and carousels are listed on separate tabs, and a carousel row says how many slides it has and links to the post', async () => {
  const db = fakeDb()
  const base = { visible: true, username: 'someone', caption: '', posted_at: '2026-10-20T00:00:00Z', analysis_status: 'none' }
  db.tables.creator_success_reels.set('Reel0001', { ...base, shortcode: 'Reel0001', views: 900000 })
  db.tables.creator_success_reels.set('Reel0002', { ...base, shortcode: 'Reel0002', views: 700000, analysis_status: 'ready', analysis: { overview: { topic: '주제' } } })
  db.tables.creator_success_reels.set('Card0001', { ...base, shortcode: 'Card0001', views: 0, likes: 1200, recommended: true, analysis: { kind: 'carousel', slideCount: 9 }, slideCount: '9' })
  const reels = await listSuccessReels(db, {}, null)
  assert.deepEqual(reels.reels.map(r => r.shortcode).sort(), ['Reel0001', 'Reel0002'])
  assert.ok(reels.reels.every(r => r.kind === 'reel' && r.slideCount === null && r.permalink.includes('/reel/')))
  const carousels = await listSuccessReels(db, { kind: 'carousel' }, null)
  assert.deepEqual(carousels.reels.map(r => [r.shortcode, r.kind, r.slideCount, r.permalink]), [['Card0001', 'carousel', 9, 'https://www.instagram.com/p/Card0001/']])
  assert.deepEqual((await listSuccessReels(db, { kind: 'carousel', sort: 'views' }, null)).reels.map(r => r.shortcode), ['Card0001'])
})

test('a carousel gets its field from the caption, but no verdict on where a reel\'s views came from', async () => {
  const db = fakeDb()
  db.tables.creator_success_reels.set('Card0001', { shortcode: 'Card0001', username: 'mag', caption: '주말에 읽기 좋은 책 다섯 권', analysis: { kind: 'carousel', slideCount: 5 } })
  const providers = { json: async () => ({ reels: [{ shortcode: 'Card0001', category: SUCCESS_REEL_CATEGORIES[0], region: 'domestic', viewsSource: 'othersFootage', fitReason: '남의 영상' }] }) }
  await classifyReelCategories(db, providers, [...db.tables.creator_success_reels.values()], NOW)
  const row = db.tables.creator_success_reels.get('Card0001')
  assert.equal(row.category, SUCCESS_REEL_CATEGORIES[0])
  assert.equal(row.reference_fit, undefined)
})

test('a trial coupon lists only its own accounts\' reels, until a regular grant lifts the limit', async () => {
  const { forgetReelScopes, reelScopeFor } = await import('../src/creator-tools/access.js')
  const db = fakeDb()
  const base = { visible: true, views: 600000, posted_at: '2026-10-01T00:00:00Z', thumbnail_path: null, analysis_status: 'none' }
  db.tables.creator_success_reels.set('Aaaaa1', { ...base, shortcode: 'Aaaaa1', username: 'jini_chaldduk' })
  db.tables.creator_success_reels.set('Bbbbb2', { ...base, shortcode: 'Bbbbb2', username: 'someone_else', recommended: true })
  db.tables.creator_success_reels.set('Ccccc3', { ...base, shortcode: 'Ccccc3', username: 'suntree_77', analysis_status: 'ready' })
  db.tables.coupons.set('trial', { id: 'trial', reel_accounts: ['Jini_Chaldduk', 'suntree_77'] })
  db.tables.coupons.set('full', { id: 'full', reel_accounts: null })
  const grant = (id, user, coupon) => db.tables.user_entitlements.set(id, { user_id: user, coupon_id: coupon, status: 'active', starts_at: '2026-01-01T00:00:00Z', ends_at: null })
  const codes = async (user, filters = {}) => (await listSuccessReels(db, filters, user)).reels.map(r => r.shortcode).sort()
  forgetReelScopes()
  grant('g1', 'trial-user', 'trial')
  assert.deepEqual(await reelScopeFor(db, 'trial-user'), ['jini_chaldduk', 'suntree_77'])
  // Every way of listing (the default order's groups, a sort, a search) stays inside the coupon's accounts.
  assert.deepEqual(await codes('trial-user'), ['Aaaaa1', 'Ccccc3'])
  assert.deepEqual(await codes('trial-user', { sort: 'views' }), ['Aaaaa1', 'Ccccc3'])
  assert.deepEqual(await codes('trial-user', { recommended: '1' }), [])
  // A student, a member with no coupon row at all (paid), and someone signed out of the check see everything.
  grant('g2', 'student', 'full')
  db.tables.user_entitlements.set('g3', { user_id: 'paid', coupon_id: null, status: 'active', starts_at: '2026-01-01T00:00:00Z', ends_at: null })
  for (const user of ['student', 'paid', null]) assert.deepEqual(await codes(user), ['Aaaaa1', 'Bbbbb2', 'Ccccc3'])
  // The trial user later registers a regular coupon: the limit is gone (after the minute the answer is kept).
  grant('g4', 'trial-user', 'full')
  forgetReelScopes()
  assert.deepEqual(await codes('trial-user'), ['Aaaaa1', 'Bbbbb2', 'Ccccc3'])
  // An expired regular grant does not lift it.
  forgetReelScopes()
  db.tables.user_entitlements.get('g4').ends_at = '2026-02-01T00:00:00Z'
  assert.deepEqual(await codes('trial-user'), ['Aaaaa1', 'Ccccc3'])
  forgetReelScopes()
})

test('before the coupon column exists nobody is limited, however the missing column is reported; any other failure stops', async () => {
  const { forgetReelScopes, reelScopeFor } = await import('../src/creator-tools/access.js')
  const grants = [{ coupon_id: 'c1', starts_at: '2026-01-01T00:00:00Z', ends_at: null }]
  const dbWith = error => ({ from: table => ({ select: () => table === 'user_entitlements'
    ? { eq: () => ({ eq: async () => ({ data: grants, error: null }) }) }
    : { in: async () => ({ data: null, error }) } }) })
  for (const error of [{ code: '42703', message: 'column coupons.reel_accounts does not exist' }, { code: 'PGRST204', message: 'Could not find the column' }, { code: '', message: "Could not find the 'reel_accounts' column of 'coupons' in the schema cache" }]) {
    forgetReelScopes()
    assert.equal(await reelScopeFor(dbWith(error), 'student'), null)
  }
  forgetReelScopes()
  await assert.rejects(reelScopeFor(dbWith({ code: '57014', message: 'canceling statement due to statement timeout' }), 'student'), e => e.status === 503 || e.statusCode === 503)
  forgetReelScopes()
})

// A shortcode whose embedded upload time is the given day (the inverse of shortcodePostedAt).
const codeAt = iso => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
  let id = (BigInt(Date.parse(iso) - 1314220021721) << 23n) + 12345n, out = ''
  while (id > 0n) { out = A[Number(id % 64n)] + out; id /= 64n }
  return out }

test('overseas reels are kept from 3,000,000 plays within 6 months; domestic ones from 500,000 within 3 months', async () => {
  const now = Date.parse('2026-12-19T00:00:00Z')
  const four = codeAt('2026-08-20T00:00:00Z'), fresh = codeAt('2026-12-10T00:00:00Z'), old = codeAt('2026-05-01T00:00:00Z')
  assert.equal(shortcodePostedAt(four).toISOString().slice(0, 10), '2026-08-20')
  const reels = [reel(four, 3500000), reel(fresh, 1200000), reel(old, 9000000)]
  const providers = region => ({ json: async (_op, _p, input) => ({ accountType: 'individual_creator', accountTypeEvidence: [], ordinaryCreator: true, ordinaryCreatorEvidence: [],
    productionLevel: 'personal', productionEvidence: [], monetizationEvidence: [], replicability: 80, replicabilityEvidence: [], category: '요리', region, regionEvidence: [], language: 'en',
    reels: input.successReels.map(r => ({ shortcode: r.shortcode, faceVisibility: 'visible', captionKo: '' })) }) })
  const readImage = async () => 'data:image/jpeg;base64,AA=='
  const abroad = fakeDb()
  await ingestAccount({ db: abroad, providers: providers('overseas'), readImage, now }, body(reels))
  assert.deepEqual([...abroad.tables.creator_success_reels.keys()], [four], 'overseas: 3,000,000+ within 6 months only')
  const home = fakeDb()
  await ingestAccount({ db: home, providers: providers('domestic'), readImage, now }, body(reels))
  assert.deepEqual([...home.tables.creator_success_reels.keys()], [fresh], 'domestic: 500,000+ within 3 months only')
  const byOverseasCollector = fakeDb()
  await ingestAccount({ db: byOverseasCollector, providers: providers('domestic'), readImage, now }, { ...body(reels), role: 'overseas' })
  assert.deepEqual([...byOverseasCollector.tables.creator_success_reels.keys()], [four], 'the overseas collector keeps 3,000,000+ only, even for a domestic account')
})

test('the first page opens with recent 10,000,000+ overseas reels, most played first; the overseas list narrows by play steps', async () => {
  const db = fakeDb()
  const day = d => new Date(Date.now() - d * 86400000).toISOString()
  const add = (shortcode, daysAgo, views, region, extra = {}) => db.tables.creator_success_reels.set(shortcode, { shortcode, visible: true, reference_fit: true, posted_at: day(daysAgo), analysis_status: 'ready', recommended: true, views, region, ...extra })
  add('KoNew1', 1, 900000, 'domestic'); add('Big12', 100, 12000000, 'overseas'); add('Big30', 150, 30000000, 'overseas'); add('BigOld', 250, 50000000, 'overseas')
  add('Mid4', 3, 4000000, 'overseas'); add('Mid6', 30, 6000000, 'overseas'); add('Small1', 2, 1000000, 'overseas')
  const first = (await listSuccessReels(db, {})).reels.map(r => r.shortcode)
  assert.deepEqual(first.slice(0, 2), ['Big30', 'Big12'], 'recent 10,000,000+ overseas reels lead')
  assert.equal(new Set(first).size, 7, 'every reel is listed once')
  const overseas = async minViews => (await listSuccessReels(db, { region: 'overseas', sort: 'views', ...(minViews ? { minViews } : {}) })).reels.map(r => r.shortcode)
  assert.deepEqual(await overseas(), ['BigOld', 'Big30', 'Big12', 'Mid6', 'Mid4'], 'the overseas list starts at 3,000,000')
  assert.deepEqual(await overseas('5000000'), ['BigOld', 'Big30', 'Big12', 'Mid6'])
  assert.deepEqual(await overseas('10000000'), ['BigOld', 'Big30', 'Big12'])
  assert.deepEqual(await overseas('123'), await overseas(), 'an unknown step falls back to 3,000,000')
})

test('the overseas collector searches one overseas seed per category, a different one each run, and marks itself running', async () => {
  const db = fakeDb()
  const store = new Map()
  const redis = { set: async (k, v) => store.set(k, v), incr: async k => { store.set(k, (store.get(k) || 0) + 1); return store.get(k) }, expire: async () => 1 }
  const now = Date.parse('2026-12-19T00:00:00Z')
  const first = await overseasPlan(db, redis, now), second = await overseasPlan(db, redis, now)
  assert.equal(first.role, 'overseas'); assert.ok(first.keywords.length >= 20 && first.keywords.every(k => k.region === 'overseas'))
  assert.equal(new Set(first.keywords.map(k => k.category)).size, first.keywords.length, 'one seed per category')
  assert.notDeepEqual(first.keywords.map(k => k.keyword), second.keywords.map(k => k.keyword), 'the next run of the day searches the other seeds')
  assert.equal(store.get('creator:collector:overseas-seen'), '1')
})

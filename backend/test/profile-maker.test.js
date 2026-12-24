import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { makeProfile, profileProblems, profileInput, bioOf, BIO_MAX } from '../src/creator-tools/studio/profile-maker.js'
import { createProfileMakerRouter, visitorAddress } from '../src/creator-tools/studio/profile-routes.js'
import { operationModel } from '../src/creator-tools/operation-model.js'

const good = () => ({ field: '살림', check: { unprovidedFacts: [] },
  profiles: ['근거', '공감', '결과'].map(label => ({ label, name: '흥주부 | 18년차 주부의 살림템 추천', nameMade: false, nameWhy: '검색어', lines: ['🏠 18년차 주부가 직접 써보고 남긴 살림템만', '🙌 부지런하지 않아도 따라 하는 쉬운 살림', '✅ 써보고 괜찮은 것만 골라 공구로 열어요', '👇 지금 진행 중인 공구는 여기서'], lineWhys: ['a', 'b', 'c', 'd'], why: '믿을 만해서' })),
  titles: [{ title: '살림 귀찮은 사람만 보세요..', principle: '대상 콕 집기', why: '나 얘기' }, { title: '18년차 주부가 정착한 살림템', principle: '증거 보여주기', why: '믿음' }, { title: '귀찮은 날에도 되는 쉬운 살림법', principle: '핵심 한 줄', why: '쓸모' }] })
const material = { successProfiles: {}, successCovers: {}, coverLessons: null }

test('a profile within Instagram limits passes; a long bio, a long name, a missing line or an unprovided fact does not', () => {
  assert.deepEqual(profileProblems(good()), [])
  const long = good(); long.profiles[0].lines[0] = '🏠 ' + '가'.repeat(140)
  assert.ok(profileProblems(long).some(p => p.includes('150')))
  const name = good(); name.profiles[1].name = '흥주부 | ' + '살림'.repeat(20)
  assert.ok(profileProblems(name).some(p => p.includes('30')))
  const three = good(); three.profiles[2].lines.pop()
  assert.ok(profileProblems(three).length > 0)
  const why = good(); why.profiles[0].lineWhys.pop()
  assert.ok(profileProblems(why).some(p => p.includes('설명')))
  const fact = good(); fact.check.unprovidedFacts = ['누적 판매 1만 개']
  assert.ok(profileProblems(fact).some(p => p.includes('누적 판매')))
  assert.ok(bioOf(['🏠 가']).length <= BIO_MAX)
})

test('input is trimmed and capped', () => {
  const v = profileInput({ about: ' 18년차 주부 '.padEnd(900, '가'), topic: '살림', nickname: '', goal: '  ' })
  assert.ok(v.about.length <= 600)
  assert.equal(v.nickname, undefined)
  assert.equal(v.goal, undefined)
})

test('one call when the draft is fine, one rewrite with the problems when it is not', async () => {
  const asked = []
  let first = true
  const json = async (operation, instructions, input, _f, _s, shared) => {
    asked.push({ operation, instructions, input, shared })
    if (first) { first = false; const v = good(); v.check.unprovidedFacts = ['수강생 300명']; return v }
    return good()
  }
  const value = await makeProfile({ db: null, makeProviders: () => ({ json }), material }, { about: '18년차 주부예요', topic: '살림' })
  assert.equal(asked.length, 2)
  assert.equal(asked[0].operation, 'studio-profile')
  assert.match(asked[1].instructions, /수강생 300명/)
  assert.equal(value.profiles.length, 3)
  assert.equal(value.titles.length, 3)
  assert.equal(value.check, undefined)
})

test('프로필 만들기 runs on Opus while the other studio stages keep the studio model', () => {
  const env = { ANTHROPIC_API_KEY: 'k', CREATOR_STUDIO_MODEL: 'claude-sonnet-5-5' }
  assert.equal(operationModel('studio-profile', 'x', env), 'claude-opus-5-5')
  assert.equal(operationModel('studio-script', 'x', env), 'claude-sonnet-5-5')
  assert.equal(operationModel('studio-profile', 'x', { ...env, CREATOR_MODEL_STUDIO_PROFILE: 'claude-fable-5-2' }), 'claude-fable-5-2')
})

test("the visitor's address is the edge's, not one the sender put in front", () => {
  assert.equal(visitorAddress({ headers: { 'x-forwarded-for': '1.1.1.1, 9.9.9.9' } }), '9.9.9.9')
  assert.equal(visitorAddress({ headers: { 'x-real-ip': '8.8.8.8', 'x-forwarded-for': '1.1.1.1' } }), '8.8.8.8')
})

// A Redis stand-in with just the counting calls the route uses.
const memoryRedis = () => { const m = new Map(); return { m,
  async get(k) { return m.has(k) ? String(m.get(k)) : null }, async incr(k) { m.set(k, (m.get(k) || 0) + 1); return m.get(k) },
  async decr(k) { m.set(k, (m.get(k) || 0) - 1); return m.get(k) }, async expire() { return 1 } } }
const serve = async (options) => {
  const app = express(); app.use(express.json()); app.use('/api/profile-maker', createProfileMakerRouter(options))
  app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ error: { code: error.code, message: error.message } }))
  const server = await new Promise(done => { const s = app.listen(0, () => done(s)) })
  const url = `http://127.0.0.1:${server.address().port}/api/profile-maker`
  return { url, close: () => new Promise(done => server.close(done)) }
}
const post = (url, body, ip = '5.5.5.5') => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': ip }, body: JSON.stringify(body) })
const body = { about: '18년차 주부예요. 살림템 공구해요', topic: '살림템 추천' }

test('a visitor without an account gets the guest count a day; a failure gives its count back; the daily ceiling holds for everyone', async () => {
  const redis = memoryRedis()
  let fails = 1
  const make = async () => { if (fails > 0) { fails -= 1; throw new Error('model down') } return { field: '살림', profiles: [], titles: [], limits: {} } }
  const env = { ANTHROPIC_API_KEY: 'k', PROFILE_MAKER_GUEST_PER_DAY: '2', PROFILE_MAKER_DAILY_CAP: '3', CREATOR_PROFILE_MAKER_IDS: 'all' }
  const { url, close } = await serve({ redis, db: {}, make, env })
  try {
    assert.equal((await post(url, body)).status, 500)                     // failed: count given back
    assert.equal((await (await fetch(url, { headers: { 'x-real-ip': '5.5.5.5' } })).json()).left, 2)
    assert.equal((await post(url, body)).status, 200)
    const second = await post(url, body)
    assert.equal(second.status, 200); assert.equal((await second.json()).left, 0)
    const third = await post(url, body)
    assert.equal(third.status, 429); assert.equal((await third.json()).error.code, 'PROFILE_LIMIT')
    assert.equal((await post(url, body, '6.6.6.6')).status, 200)        // another visitor: total now 3
    const capped = await post(url, body, '7.7.7.7')
    assert.equal(capped.status, 429); assert.equal((await capped.json()).error.code, 'PROFILE_DAILY_CAP')
    assert.equal((await post(url, { about: '', topic: '살림' }, '8.8.8.8')).status, 400)
  } finally { await close() }
})

test('a member (student or any studio account) makes without counts, past the daily ceiling', async () => {
  const redis = memoryRedis()
  const make = async () => ({ field: '살림', profiles: [], titles: [], limits: {} })
  const env = { ANTHROPIC_API_KEY: 'k', PROFILE_MAKER_GUEST_PER_DAY: '1', PROFILE_MAKER_DAILY_CAP: '1', CREATOR_PROFILE_MAKER_IDS: 'all' }
  const { url, close } = await serve({ redis, db: {}, make, env, isMember: async () => true })
  try {
    for (let i = 0; i < 4; i += 1) { const r = await post(url, body); assert.equal(r.status, 200); assert.equal((await r.json()).unlimited, true) }
    assert.equal((await (await fetch(url)).json()).unlimited, true)
    assert.equal(redis.m.size, 0)
  } finally { await close() }
})

test('before it opens, only the listed accounts get it; visitors and other accounts are told it opens soon', async () => {
  const make = async () => ({ field: '살림', profiles: [], titles: [], limits: {} })
  const { url, close } = await serve({ redis: memoryRedis(), db: {}, make, env: { ANTHROPIC_API_KEY: 'k' } })
  try {
    assert.equal((await (await fetch(url)).json()).enabled, false)
    const r = await post(url, body)
    assert.equal(r.status, 404); assert.equal((await r.json()).error.code, 'PROFILE_NOT_OPEN')
  } finally { await close() }
})

test('every result is kept with its input; a visitor is kept without a user or address; a failed save never costs the result', async () => {
  const rows = []; let broken = false
  const db = { from: table => ({ insert: async row => { if (broken) return { error: new Error('db down') }; rows.push({ table, ...row }); return { error: null } } }) }
  const value = { field: '살림', profiles: [{ name: 'a' }], titles: [], limits: {} }
  const env = { ANTHROPIC_API_KEY: 'k', PROFILE_MAKER_GUEST_PER_DAY: '5', CREATOR_PROFILE_MAKER_IDS: 'all' }
  const guest = await serve({ redis: memoryRedis(), db, make: async () => value, env, isMember: async () => false })
  const member = await serve({ redis: memoryRedis(), db, make: async () => value, env, isMember: async () => true })
  try {
    assert.equal((await post(guest.url, { ...body, secret: 'x' })).status, 200)
    assert.deepEqual(rows, [{ table: 'creator_profile_results', user_id: null, input: body, result: value }])
    assert.ok(!JSON.stringify(rows).includes('5.5.5.5'))
    assert.equal((await post(member.url, body)).status, 200)
    assert.equal(rows.length, 2)
    broken = true
    const r = await post(guest.url, body)
    assert.equal(r.status, 200); assert.equal((await r.json()).field, '살림')
    assert.equal(rows.length, 2)
  } finally { await guest.close(); await member.close() }
})

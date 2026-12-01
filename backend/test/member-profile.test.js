import test from 'node:test'
import assert from 'node:assert/strict'
import { registerMemberProfileRoutes, normalizeName, normalizePhone, CONSENT_VERSION } from '../src/creator-tools/member-profile.js'
import { setDemoUsers } from '../src/creator-tools/demo-access.js'

// The two routes with a table of our own behind them: rows by user id, or an error for every call.
function setup({ rows = {}, error = null } = {}) {
  const handlers = {}, writes = []
  const router = { get: (path, h) => { handlers[`GET ${path}`] = h }, put: (path, h) => { handlers[`PUT ${path}`] = h } }
  const db = () => ({ from: table => { assert.equal(table, 'member_profiles'); let id
    const api = { select: () => api, eq: (_k, v) => { id = v; return api }, maybeSingle: async () => ({ data: error ? null : rows[id] || null, error }),
      upsert: async (row, options) => { writes.push({ row, options }); if (!error) rows[row.user_id] = { name: row.name, phone: row.phone }; return { error } } }
    return api } })
  registerMemberProfileRoutes(router, { db })
  const call = (key, auth, body) => new Promise((resolve, reject) => handlers[key]({ auth, body }, { json: resolve }, reject))
  return { call, writes, rows }
}
const member = { userId: 'u1', email: 'someone@gmail.com' }

test('이름·전화번호: a member with nothing saved is asked once; saving it ends the asking', async () => {
  const { call, writes } = setup()
  assert.deepEqual(await call('GET /member-profile', member), { required: true, profile: null })
  const saved = await call('PUT /member-profile', member, { name: '  홍  길동 ', phone: '010-1234-5678', consent: true })
  assert.deepEqual(saved, { required: false, profile: { name: '홍 길동', phone: '01012345678' } })
  assert.equal(writes[0].row.user_id, 'u1')
  assert.equal(writes[0].row.consent_version, CONSENT_VERSION)
  assert.ok(Date.parse(writes[0].row.consented_at) > 0)
  assert.deepEqual(writes[0].options, { onConflict: 'user_id' })
  assert.deepEqual(await call('GET /member-profile', member), { required: false, profile: { name: '홍 길동', phone: '01012345678' } })
})

test('nothing is saved without a real-looking name, a phone number and the consent', async () => {
  const { call, writes } = setup()
  const good = { name: '홍길동', phone: '01012345678', consent: true }
  await assert.rejects(call('PUT /member-profile', member, { ...good, name: '홍' }), { code: 'INVALID_NAME' })
  await assert.rejects(call('PUT /member-profile', member, { ...good, name: 'user1234' }), { code: 'INVALID_NAME' })
  await assert.rejects(call('PUT /member-profile', member, { ...good, phone: '1234' }), { code: 'INVALID_PHONE' })
  await assert.rejects(call('PUT /member-profile', member, { ...good, consent: 'yes' }), { code: 'CONSENT_REQUIRED' })
  assert.equal(writes.length, 0)
  assert.equal(normalizeName('Kim Min-ji'), 'Kim Min-ji')
  assert.equal(normalizePhone('010 1234 5678'), '01012345678')
  assert.equal(normalizePhone('011-234-5678'), '0112345678')
  assert.equal(normalizePhone('+82 10-1234-5678'), '01012345678')
  assert.equal(normalizePhone('+1 (415) 555-0100'), '+14155550100')
  assert.throws(() => normalizePhone('02-123-4567'), { code: 'INVALID_PHONE' }, 'a mobile number, not a landline')
})

test('nobody is held at the door: a table that cannot be read asks nothing, and a trial account is never asked', async () => {
  const down = setup({ error: { message: 'relation "member_profiles" does not exist' } })
  assert.deepEqual(await down.call('GET /member-profile', member), { required: false, profile: null, unavailable: true })
  await assert.rejects(down.call('PUT /member-profile', member, { name: '홍길동', phone: '01012345678', consent: true }), { code: 'PROFILE_UNAVAILABLE' })
  const { call, writes } = setup()
  assert.deepEqual(await call('GET /member-profile', { userId: 't1', email: 'trial-abc@trial.hookai.kr' }), { required: false, profile: null })
  setDemoUsers([{ user_id: 't2', expires_at: new Date(Date.now() + 86400000).toISOString(), revoked_at: null }])
  assert.deepEqual(await call('GET /member-profile', { userId: 't2', email: '' }), { required: false, profile: null })
  await assert.rejects(call('PUT /member-profile', { userId: 't2', email: '' }, { name: '홍길동', phone: '01012345678', consent: true }), { code: 'PROFILE_NOT_NEEDED' })
  setDemoUsers([])
  assert.equal(writes.length, 0)
})

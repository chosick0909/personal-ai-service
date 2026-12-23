import test from 'node:test'
import assert from 'node:assert/strict'
import { profileOnlyFor, forgetProfileOnly, profileOnlyCoupons } from '../src/creator-tools/access.js'

// A database stand-in answering the two reads profileOnlyFor makes.
const dbWith = (grants, coupons) => ({ from(table) {
  const rows = table === 'user_entitlements' ? grants : coupons
  const api = { select: () => api, eq: () => api, in: (_k, ids) => ({ then: done => done({ data: rows.filter(c => ids.includes(c.id)), error: null }) }),
    then: done => done({ data: rows, error: null }) }
  return api } })
const now = Date.parse('2026-12-24T12:00:00Z')
const grant = (coupon_id, ends = '2026-12-31T00:00:00Z') => ({ coupon_id, plan_type: 'open_beta', starts_at: '2026-12-24T00:00:00Z', ends_at: ends })
const coupons = [{ id: 'h', code: 'HYENIM' }, { id: 's', code: 'WELCOME2INSTACAMPUS_1216' }]

test("an account on the 'hyenim' coupon alone is held to 프로필 만들기", async () => {
  forgetProfileOnly()
  assert.equal(await profileOnlyFor(dbWith([grant('h')], coupons), 'u1', now), true)
})

test('a regular coupon or a paid grant next to it lifts the lock', async () => {
  forgetProfileOnly()
  assert.equal(await profileOnlyFor(dbWith([grant('h'), grant('s')], coupons), 'u2', now), false)
  assert.equal(await profileOnlyFor(dbWith([grant('h'), { ...grant(null), plan_type: 'paid', ends_at: null }], coupons), 'u3', now), false)
})

test('an ended hyenim grant does not count, and other accounts are not held', async () => {
  forgetProfileOnly()
  assert.equal(await profileOnlyFor(dbWith([grant('s')], coupons), 'u4', now), false)
  assert.equal(await profileOnlyFor(dbWith([grant('h', '2026-12-20T00:00:00Z'), grant('s')], coupons), 'u5', now), false)
})

test('the codes come from CREATOR_PROFILE_ONLY_COUPONS, HYENIM by default, in any case', () => {
  assert.deepEqual([...profileOnlyCoupons({})], ['HYENIM'])
  assert.deepEqual([...profileOnlyCoupons({ CREATOR_PROFILE_ONLY_COUPONS: 'hyenim, abc' })], ['HYENIM', 'ABC'])
  assert.equal(profileOnlyCoupons({ CREATOR_PROFILE_ONLY_COUPONS: '' }).size, 0)
})

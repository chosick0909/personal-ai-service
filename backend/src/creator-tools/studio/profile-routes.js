// 프로필 만들기 for anyone, signed in or not (/api/profile-maker).  The page is the free taste of 훅ai, so its cost is
// held by counts kept in Redis: a visitor's address a few times a day, a signed-in account a few more, and every use
// together a ceiling a day (3 a day each, signed in or not; 2026-12-24).  A failed attempt gives its count back.
import { createHash } from 'node:crypto'
import { Router } from 'express'
import Redis from 'ioredis'
import { asyncHandler } from '../../lib/errors.js'
import { verifyAccessToken } from '../../lib/auth.js'
import { getSupabaseAdmin, hasSupabaseAdminConfig } from '../../lib/supabase.js'
import { hasAnthropicConfig } from '../../lib/anthropic.js'
import { redisConnection } from '../queue.js'
import { createProviders } from '../providers.js'
import { database } from '../store.js'
import { fail } from '../domain.js'
import { makeProfile, profileInput } from './profile-maker.js'
import { assertCreatorCoupon, profileOnlyFor } from '../access.js'
import { profileMakerEnabled } from './access.js'

const number = (value, fallback) => { const n = Number.parseInt(value, 10); return Number.isFinite(n) && n >= 0 ? n : fallback }
export const profileLimits = (env = process.env) => ({ guest: number(env.PROFILE_MAKER_GUEST_PER_DAY, 3), member: number(env.PROFILE_MAKER_MEMBER_PER_DAY, 3), total: number(env.PROFILE_MAKER_DAILY_CAP, 500) })
// The visitor's own address: the one Railway's edge adds last (a sender can put anything in front of it).
export function visitorAddress(req) {
  const real = String(req.headers['x-real-ip'] || '').trim()
  if (real) return real
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',').map(v => v.trim()).filter(Boolean)
  return forwarded.at(-1) || req.ip || 'unknown'
}
const day = (now = Date.now()) => new Date(now + 9 * 3600000).toISOString().slice(0, 10)   // KST
const hash = value => createHash('sha256').update(String(value)).digest('hex').slice(0, 24)

let shared = null
const sharedRedis = () => { if (!shared) { shared = new Redis({ ...redisConnection(), maxRetriesPerRequest: 1 }); shared.on('error', () => {}) } return shared }

async function signedIn(req) {
  const header = String(req.headers.authorization || '')
  if (!header.startsWith('Bearer ') || !hasSupabaseAdminConfig()) return null
  try { return (await verifyAccessToken(getSupabaseAdmin(), header.slice(7).trim())).userId } catch { return null }
}

// A member (a student or any account with the studio, not one on a 프로필 만들기 coupon) makes as many as it likes
// (지영 2026-12-24) and is not held by the daily ceiling either; the counts are for visitors and coupon accounts.
async function studioMember(db, userId) {
  if (!userId) return false
  try { await assertCreatorCoupon(db, userId) } catch { return false }
  return !(await profileOnlyFor(db, userId).catch(() => true))
}

// Every result is kept with what was written in, so the copy can be reviewed later (지영 2026-12-24).  A visitor without
// an account is kept without a user or address.  A failed save is logged and never takes the result from its maker.
async function keepResult(db, userId, input, result) {
  try {
    const { error } = await db.from('creator_profile_results').insert({ user_id: userId || null, input, result })
    if (error) throw error
  } catch (error) { console.error('[profile-maker] result not saved:', error?.message || error) }
}

export function createProfileMakerRouter({ redis: givenRedis, db: givenDb, make = makeProfile, env = process.env, isMember = studioMember } = {}) {
  const router = Router()
  // How many uses are left today, for the page to show before anyone writes.
  router.get('/', asyncHandler(async (req, res) => {
    const r = givenRedis || sharedRedis(), limits = profileLimits(env), userId = await signedIn(req), today = day()
    if (!profileMakerEnabled(userId, env)) return res.json({ enabled: false, signedIn: Boolean(userId), left: 0, max: 0 })
    if (await isMember(givenDb || database(), userId)) return res.json({ signedIn: true, unlimited: true, left: null, max: null })
    const used = Number(await r.get(`hookai:profile:${today}:${userId ? `u:${userId}` : `ip:${hash(visitorAddress(req))}`}`).catch(() => 0)) || 0
    const max = userId ? limits.member : limits.guest
    res.json({ signedIn: Boolean(userId), left: Math.max(0, max - used), max })
  }))
  router.post('/', asyncHandler(async (req, res) => {
    const input = profileInput(req.body)
    if (input.about.length < 2) fail('PROFILE_ABOUT_REQUIRED', '나를 소개하는 말을 한두 문장 적어 주세요.')
    if (input.topic.length < 2) fail('PROFILE_TOPIC_REQUIRED', '어떤 콘텐츠를 올리는지 적어 주세요.')
    if (!hasAnthropicConfig(env)) fail('PROFILE_NOT_READY', '지금은 프로필을 만들 수 없어요. 잠시 후 다시 시도해 주세요.', 503)
    const r = givenRedis || sharedRedis(), limits = profileLimits(env), userId = await signedIn(req), today = day()
    if (!profileMakerEnabled(userId, env)) fail('PROFILE_NOT_OPEN', '프로필 만들기는 곧 열려요.', 404)
    const db = givenDb || database()
    if (await isMember(db, userId)) {
      const value = await make({ db, makeProviders: signal => createProviders({ db, redis: r, job: { id: null, user_id: userId }, signal }) }, input)
      await keepResult(db, userId, input, value)
      return res.json({ ...value, left: null, unlimited: true })
    }
    const mine = `hookai:profile:${today}:${userId ? `u:${userId}` : `ip:${hash(visitorAddress(req))}`}`, all = `hookai:profile:${today}:all`
    const [used, total] = [await r.incr(mine), await r.incr(all)]
    if (used === 1) await r.expire(mine, 2 * 86400)
    if (total === 1) await r.expire(all, 2 * 86400)
    const giveBack = () => Promise.all([r.decr(mine), r.decr(all)]).catch(() => {})
    if (total > limits.total) { await giveBack(); fail('PROFILE_DAILY_CAP', '오늘 준비한 프로필 만들기가 모두 끝났어요. 내일 다시 찾아 주세요.', 429) }
    if (used > (userId ? limits.member : limits.guest)) {
      await giveBack()
      fail('PROFILE_LIMIT', '오늘 만들 수 있는 3번을 다 썼어요. 내일 다시 만들어 주세요.', 429)
    }
    try {
      const value = await make({ db, makeProviders: signal => createProviders({ db, redis: r, job: { id: null, user_id: userId }, signal }) }, input)
      await keepResult(db, userId, input, value)
      res.json({ ...value, left: Math.max(0, (userId ? limits.member : limits.guest) - used) })
    } catch (error) { await giveBack(); throw error }
  }))
  return router
}

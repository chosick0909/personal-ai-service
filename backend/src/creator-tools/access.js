import { fail } from './domain.js'
import { isDemoUser, demoEndsAt } from './demo-access.js'

// Use the redeemed entitlement's period, not the coupon's redemption deadline.
// Check all active grants. Legacy paid grants may have no coupon_id: the
// existing entitlement system uses this shape for directly granted access.
// Do not confuse a coupon registration link with the validity of the grant.
export async function assertCreatorCoupon(db, userId, now = Date.now()) {
  if (!userId) fail('UNAUTHORIZED', '로그인이 필요합니다.', 401)
  // A client trial account needs no coupon until its link expires.
  if (isDemoUser(userId, now)) return { id: 'trial', coupon_id: null, plan_type: 'trial', status: 'active', starts_at: new Date(now).toISOString(), ends_at: demoEndsAt(userId) }
  const nowIso = new Date(now).toISOString()
  const { data, error } = await db.from('user_entitlements')
    .select('id,coupon_id,plan_type,status,starts_at,ends_at')
    .eq('user_id', userId)
    .eq('status', 'active')
    .lte('starts_at', nowIso)
    .or(`ends_at.is.null,ends_at.gt.${nowIso}`)
  if (error) fail('CREATOR_ACCESS_UNAVAILABLE', '쿠폰 이용기간을 확인하지 못했습니다. 잠시 후 다시 확인해주세요.', 503)
  const grants = (data || []).filter((row) =>
    (row.coupon_id || row.plan_type === 'paid') && row.status === 'active' && Date.parse(row.starts_at) <= now
    && (row.ends_at === null || Date.parse(row.ends_at) > now))
  // Longest valid grant controls the UI expiry; every API still checks the DB.
  grants.sort((a, b) => (b.ends_at === null ? Infinity : Date.parse(b.ends_at))
    - (a.ends_at === null ? Infinity : Date.parse(a.ends_at)))
  if (!grants.length) fail('CREATOR_COUPON_REQUIRED', '크리에이터스튜디오는 유효한 쿠폰 또는 지급 이용권이 있는 로그인 사용자만 이용할 수 있습니다.', 403)
  return grants[0]
}

// A trial coupon may open only some accounts' reels in 영감 찾기 (coupons.reel_accounts). The limit holds while every
// active grant of the account comes from such a coupon: any regular coupon or paid plan lifts it. Returns the accounts
// (lower case) or null for no limit. Asked on every reel a page shows, so the answer is kept for a minute.
const scopes = new Map()
export async function reelScopeFor(db, userId, now = Date.now()) {
  if (!userId || isDemoUser(userId, now)) return null
  const kept = scopes.get(userId)
  if (kept && kept.until > now) return kept.scope
  const grants = await db.from('user_entitlements').select('coupon_id,starts_at,ends_at').eq('user_id', userId).eq('status', 'active')
  if (grants.error) fail('CREATOR_ACCESS_UNAVAILABLE', '쿠폰 이용기간을 확인하지 못했습니다. 잠시 후 다시 확인해주세요.', 503)
  const live = (grants.data || []).filter(g => Date.parse(g.starts_at) <= now && (g.ends_at === null || Date.parse(g.ends_at) > now))
  const ids = [...new Set(live.map(g => g.coupon_id ?? null))]
  let scope = null
  if (ids.length && !ids.includes(null)) {
    const coupons = await db.from('coupons').select('id,reel_accounts').in('id', ids)
    // The column is not there yet (the migration has not run), so no coupon can carry a limit. The database says
    // 42703, the API in front of it PGRST204 when it answers from its own picture of the tables; either names the column.
    const noColumn = coupons.error && (['42703', 'PGRST204'].includes(coupons.error.code) || /reel_accounts/.test(String(coupons.error.message || '')))
    if (coupons.error && !noColumn) fail('CREATOR_ACCESS_UNAVAILABLE', '쿠폰 이용기간을 확인하지 못했습니다. 잠시 후 다시 확인해주세요.', 503)
    const rows = coupons.data || []
    if (rows.length === ids.length && rows.every(c => Array.isArray(c.reel_accounts) && c.reel_accounts.length))
      scope = [...new Set(rows.flatMap(c => c.reel_accounts.map(name => String(name).trim().toLowerCase()).filter(Boolean)))]
  }
  if (scopes.size > 5000) scopes.clear()
  scopes.set(userId, { scope, until: now + 60000 })
  return scope
}
export const forgetReelScopes = () => scopes.clear()

// A coupon may open only 프로필 만들기 (지영 2026-12-24: the 'hyenim' coupon, 7 days). Its accounts see the studio's
// menu but every other page is locked. As with reel_accounts above, the lock holds while every active grant of the
// account comes from such a coupon: any regular coupon or paid plan lifts it. The codes are CREATOR_PROFILE_ONLY_COUPONS
// (comma separated), HYENIM by default. Asked on every studio request, so the answer is kept for a minute.
export const profileOnlyCoupons = (env = process.env) => new Set(String(env.CREATOR_PROFILE_ONLY_COUPONS ?? 'HYENIM')
  .split(',').map(code => code.trim().toUpperCase()).filter(Boolean))
const profileOnly = new Map()
export async function profileOnlyFor(db, userId, now = Date.now(), env = process.env) {
  if (!userId || isDemoUser(userId, now)) return false
  const codes = profileOnlyCoupons(env)
  if (!codes.size) return false
  const kept = profileOnly.get(userId)
  if (kept && kept.until > now) return kept.value
  const grants = await db.from('user_entitlements').select('coupon_id,plan_type,starts_at,ends_at').eq('user_id', userId).eq('status', 'active')
  if (grants.error) fail('CREATOR_ACCESS_UNAVAILABLE', '쿠폰 이용기간을 확인하지 못했습니다. 잠시 후 다시 확인해주세요.', 503)
  const live = (grants.data || []).filter(g => Date.parse(g.starts_at) <= now && (g.ends_at === null || Date.parse(g.ends_at) > now))
  const ids = [...new Set(live.map(g => g.coupon_id ?? null))]
  let value = false
  if (ids.length && !ids.includes(null)) {
    const coupons = await db.from('coupons').select('id,code').in('id', ids)
    if (coupons.error) fail('CREATOR_ACCESS_UNAVAILABLE', '쿠폰 이용기간을 확인하지 못했습니다. 잠시 후 다시 확인해주세요.', 503)
    const rows = coupons.data || []
    value = rows.length === ids.length && rows.every(c => codes.has(String(c.code || '').trim().toUpperCase()))
  }
  if (profileOnly.size > 5000) profileOnly.clear()
  profileOnly.set(userId, { value, until: now + 60000 })
  return value
}
export const forgetProfileOnly = () => profileOnly.clear()

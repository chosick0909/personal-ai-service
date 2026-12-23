import { isDemoUser } from '../demo-access.js'

// Creator Studio 2 is open to every student (2026-10-27); the coupon check in front of /creator-tools still decides
// who may use it. CREATOR_STUDIO2_ENABLED=false closes it again to the listed users and client trial accounts.
const DEFAULT_PREVIEW_USER_IDS = ['15c6e788-7d77-4954-be5d-200c2c410dad'] // pizzab4@g.hongik.ac.kr

export function studio2Enabled(userId, env = process.env) {
  if (env.CREATOR_STUDIO2_ENABLED !== 'false' || isDemoUser(userId)) return true
  const listed = String(env.CREATOR_STUDIO2_USER_IDS || '').split(',').map(id => id.trim()).filter(Boolean)
  return (listed.length ? listed : DEFAULT_PREVIEW_USER_IDS).includes(userId)
}

// Who may mark reels as 추천 (links 지영 or the client hand over). Defaults to 지영's account.
export function canRecommend(userId, env = process.env) {
  const listed = String(env.CREATOR_RECOMMENDER_IDS || '').split(',').map(id => id.trim()).filter(Boolean)
  return (listed.length ? listed : DEFAULT_PREVIEW_USER_IDS).includes(userId)
}

// 캐러셀 만들기 is used inside the team first (quality is tuned before students see it): 지영's account by default,
// the client's trial accounts (trial links are made for the client, never for students), and the accounts listed in
// CREATOR_CAROUSEL_MAKER_IDS. 'all' opens it to everyone who has the studio.
export function carouselMakerEnabled(userId, env = process.env) {
  if (isDemoUser(userId)) return true
  const value = String(env.CREATOR_CAROUSEL_MAKER_IDS || '').trim()
  if (value === 'all') return studio2Enabled(userId, env)
  const listed = value.split(',').map(id => id.trim()).filter(Boolean)
  return [...DEFAULT_PREVIEW_USER_IDS, ...listed].includes(userId)
}

// 편집 틀 (the 110 subtitle·infographic frames in 영상 편집) starts the same way: 지영's account, the client's trial
// accounts and the accounts listed in CREATOR_EDIT_FRAMES_IDS; 'all' opens it to everyone who has the studio.
export function editFramesEnabled(userId, env = process.env) {
  if (isDemoUser(userId)) return true
  const value = String(env.CREATOR_EDIT_FRAMES_IDS || '').trim()
  if (value === 'all') return studio2Enabled(userId, env)
  const listed = value.split(',').map(id => id.trim()).filter(Boolean)
  return [...DEFAULT_PREVIEW_USER_IDS, ...listed].includes(userId)
}

// 기획 on the Mac (plan-desk.js: what 훅ai writes while planning is written by Claude Code on a Mac, not by an API
// call) is tried on 지영's account first, then the accounts listed in CREATOR_MAC_PLAN_IDS; 'all' sends every
// account's plans there (지영 decided 2026-12-15: the accounts are hers).  A plan a Mac cannot write goes to the API.
export function macPlanEnabled(userId, env = process.env) {
  if (String(env.CREATOR_MAC_PLAN_IDS || '').trim() === 'all') return Boolean(userId)
  return macPlanListed(userId, env)
}

// Whether a Mac or the API is writing now is shown only to the accounts named (지영's and the list), not to everyone
// 'all' sends there.
export function macPlanListed(userId, env = process.env) {
  const listed = String(env.CREATOR_MAC_PLAN_IDS || '').split(',').map(id => id.trim()).filter(Boolean)
  return Boolean(userId) && [...DEFAULT_PREVIEW_USER_IDS, ...listed].includes(userId)
}

// 통째로 맡기기 on the Mac (edit-desk.js: the edit is made by Claude Code on a Mac, not by an API call) is tried on
// 지영's account first, then the accounts listed in CREATOR_MAC_EDIT_IDS; 'all' opens it to everyone who has the studio
// (지영 2026-12-20: every account, as with 기획 on the Mac).
export function macEditEnabled(userId, env = process.env) {
  const value = String(env.CREATOR_MAC_EDIT_IDS || '').trim()
  if (value === 'all') return Boolean(userId) && studio2Enabled(userId, env)
  const listed = value.split(',').map(id => id.trim()).filter(Boolean)
  return [...DEFAULT_PREVIEW_USER_IDS, ...listed].includes(userId)
}

// 프로필 만들기 is tried on 지영's account first (지영 2026-12-24: deployed to her account only, to try the real service),
// then the accounts listed in CREATOR_PROFILE_MAKER_IDS; 'all' opens it to everyone, visitors without an account too.
export function profileMakerEnabled(userId, env = process.env) {
  const value = String(env.CREATOR_PROFILE_MAKER_IDS || '').trim()
  if (value === 'all') return true
  const listed = value.split(',').map(id => id.trim()).filter(Boolean)
  return Boolean(userId) && [...DEFAULT_PREVIEW_USER_IDS, ...listed].includes(userId)
}

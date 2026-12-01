import { asyncHandler } from '../lib/errors.js'
import { fail } from './domain.js'
import { database } from './store.js'
import { isDemoUser } from './demo-access.js'

// 회원 이름·전화번호: asked once after sign-in, of new and existing members alike. A Google sign-up has no form, and
// the name its profile carries is often not a real one, so the operator could not tell who a member was.
// The version names the consent wording the member agreed to (frontend MemberProfileGate); change both together.
export const CONSENT_VERSION = '2026-12-02'

// A name people are called by: Korean or Latin letters, with spaces between them. No digits or symbols.
export function normalizeName(value) {
  const name = typeof value === 'string' ? value.normalize('NFC').replace(/\s+/g, ' ').trim() : ''
  if (name.length < 2 || name.length > 30 || !/^[\p{L}][\p{L} .'-]*$/u.test(name)) fail('INVALID_NAME', '이름을 2~30자의 한글 또는 영문으로 입력해 주세요.')
  return name
}

// Stored as digits only (a number from abroad keeps its leading +). The number is not verified by text message;
// the shape is all that is checked.
export function normalizePhone(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  const digits = raw.replace(/[\s().-]/g, '')
  if (/^01[016789]\d{7,8}$/.test(digits)) return digits
  if (/^\+82/.test(digits) && /^1[016789]\d{7,8}$/.test(digits.slice(3).replace(/^0/, ''))) return `0${digits.slice(3).replace(/^0/, '')}`
  if (/^\+[1-9]\d{7,14}$/.test(digits)) return digits
  fail('INVALID_PHONE', '전화번호를 확인해 주세요. 예: 010-1234-5678')
}

// A client trial account belongs to no one person: it is never asked.
const exempt = auth => isDemoUser(auth.userId) || /@trial\.hookai\.kr$/i.test(auth.email || '')

export function registerMemberProfileRoutes(router, { db = database } = {}) {
  // required: the screen must ask before anything else. When the table cannot be read (not created yet, or the
  // database is unreachable) nobody is held at the door.
  router.get('/member-profile', asyncHandler(async (req, res) => {
    if (exempt(req.auth)) return res.json({ required: false, profile: null })
    const { data, error } = await db().from('member_profiles').select('name,phone').eq('user_id', req.auth.userId).maybeSingle()
    if (error) return res.json({ required: false, profile: null, unavailable: true })
    res.json({ required: !data, profile: data || null })
  }))
  router.put('/member-profile', asyncHandler(async (req, res) => {
    if (exempt(req.auth)) fail('PROFILE_NOT_NEEDED', '체험 계정은 입력하지 않아도 됩니다.', 400)
    const name = normalizeName(req.body?.name), phone = normalizePhone(req.body?.phone)
    if (req.body?.consent !== true) fail('CONSENT_REQUIRED', '개인정보 수집·이용에 동의해 주세요.')
    const now = new Date().toISOString()
    const { error } = await db().from('member_profiles')
      .upsert({ user_id: req.auth.userId, name, phone, consent_version: CONSENT_VERSION, consented_at: now, updated_at: now }, { onConflict: 'user_id' })
    if (error) fail('PROFILE_UNAVAILABLE', '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', 503)
    res.json({ required: false, profile: { name, phone } })
  }))
}

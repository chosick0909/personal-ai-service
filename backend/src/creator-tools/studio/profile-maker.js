// 프로필 만들기 (2026-12-23, 클라이언트 제안): a free page anyone can open, where a short self-introduction and the
// account's subject become an Instagram profile that makes a visitor follow (the name line + four bio lines) and the
// cover titles of three posts to make first.  It is the taste of 훅ai's copywriting that brings people to the studio,
// so it runs on the API (no Mac queue) with Claude Opus, and is grounded in the profiles of Korean accounts whose reels
// passed 500,000 views (read for the feel of each field, never shown or copied) and the thumbnail stage's cover craft.
import { query } from '../store.js'
import { SUCCESS_REEL_CATEGORIES } from '../categories.js'
import { COVER_PRINCIPLES } from './copy-principles.js'
import { coverKnowledge } from './formula-study.js'

// Instagram's limits: the name line 30 characters, the bio 150 with its line breaks and emoji.  Counted in UTF-16
// units, so an emoji counts as two: a little stricter than Instagram, never longer.
export const NAME_MAX = 30, BIO_MAX = 150, BIO_LINES = 4
export const PROFILE_MODEL = 'claude-opus-5-5'
const clean = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const HANGUL = /[가-힣]/
// What a bio carries that is that account's alone and no use as a pattern: handles, links, mails, phone numbers.
const scrub = bio => String(bio || '').replace(/@[\w.]+/g, '').replace(/https?:\/\/\S+|\b[\w-]+\.(?:com|kr|co|me|io|ly|net|link|site)\b\S*/gi, '')
  .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '').replace(/\d{2,4}-\d{3,4}-\d{4}/g, '').split('\n').map(l => l.trim()).filter(Boolean).join('\n').slice(0, 220)

export const bioOf = lines => lines.join('\n')
export function profileProblems(value) {
  const found = []
  const profiles = Array.isArray(value?.profiles) ? value.profiles : []
  if (profiles.length !== 3) found.push(`프로필이 ${profiles.length}안입니다. 3안을 씁니다`)
  profiles.forEach((p, i) => {
    const lines = Array.isArray(p?.lines) ? p.lines.map(l => String(l ?? '').trim()).filter(Boolean) : []
    if (lines.length !== BIO_LINES) found.push(`${i + 1}안 소개글이 ${lines.length}줄입니다. ${BIO_LINES}줄로 씁니다`)
    const bio = bioOf(lines)
    if (bio.length > BIO_MAX) found.push(`${i + 1}안 소개글이 ${bio.length}자로 ${BIO_MAX}자를 넘습니다(줄바꿈·이모지 포함, 이모지는 2자). 뜻을 지키며 줄입니다`)
    if (String(p?.name ?? '').trim().length > NAME_MAX) found.push(`${i + 1}안 이름 칸이 ${String(p.name).trim().length}자로 ${NAME_MAX}자를 넘습니다. 줄입니다`)
    if (lines.some(l => l.includes('\n'))) found.push(`${i + 1}안의 한 줄 안에 줄바꿈이 있습니다`)
  })
  const titles = Array.isArray(value?.titles) ? value.titles : []
  if (titles.length !== 3) found.push(`콘텐츠 제목이 ${titles.length}개입니다. 3개를 씁니다`)
  for (const f of value?.check?.unprovidedFacts || []) if (clean(f, 200)) found.push(`적히지 않은 사실: ${clean(f, 200)}. 빼거나 적힌 사실로 바꿉니다`)
  return found
}

// The material every call shares, read again every six hours so the cached prompt stays the same between reads.
let material = null
export async function profileMaterial(db, now = Date.now()) {
  if (material && material.at > now - 6 * 3600000) return material.value
  const accounts = await query(db.from('creator_reel_accounts').select('username,profile').eq('eligible', true).limit(3000)).catch(() => [])
  const reels = []
  for (let from = 0; from < 30000; from += 1000) {
    const page = await query(db.from('creator_success_reels').select('username,category,cover_title,recommended').eq('visible', true).order('shortcode', { ascending: true }).range(from, from + 999)).catch(() => [])
    reels.push(...page)
    if (page.length < 1000) break
  }
  // An account's field is the one most of its visible success reels are filed under.
  const fields = new Map()
  for (const r of reels) { if (!r.username || !r.category) continue; const m = fields.get(r.username) || new Map(); m.set(r.category, (m.get(r.category) || 0) + 1); fields.set(r.username, m) }
  const fieldOf = name => [...(fields.get(name) || new Map())].sort((a, b) => b[1] - a[1])[0]?.[0] || null
  const profiles = {}
  for (const a of [...accounts].sort((x, y) => (Number(y.profile?.followers) || 0) - (Number(x.profile?.followers) || 0))) {
    const field = fieldOf(a.username), bio = scrub(a.profile?.biography), name = clean(a.profile?.fullName, 60)
    if (!field || field === '기타' || !HANGUL.test(`${name} ${bio}`) || bio.length < 10) continue
    const list = profiles[field] ||= []
    if (list.length < 12) list.push({ name, bio, followers: Number(a.profile?.followers) || null })
  }
  const covers = {}
  for (const r of reels) {
    if (!r.recommended || !r.cover_title || !r.category) continue
    const list = covers[r.category] ||= []
    if (list.length < 8) list.push(clean(r.cover_title, 80))
  }
  const value = { successProfiles: profiles, successCovers: covers, coverLessons: await coverKnowledge(db).catch(() => null) }
  material = { at: now, value }
  return value
}

const str = { type: 'string' }
const obj = properties => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties })
const arr = items => ({ type: 'array', items })
export const profileSchema = obj({
  field: { type: 'string', enum: SUCCESS_REEL_CATEGORIES },
  profiles: arr(obj({ label: str, name: str, nameMade: { type: 'boolean' }, lines: arr(str), why: str })),
  titles: arr(obj({ title: str, principle: str, why: str })),
  check: obj({ unprovidedFacts: arr(str) }),
})

export const PROFILE_PROMPT = `훅ai의 '프로필 만들기'입니다. 이 계정의 주인이 적은 자기소개(about)와 콘텐츠 주제(topic)로, 넘기다 프로필을 연 사람이 그 자리에서 팔로우를 누르게 만드는 인스타그램 프로필 3안과, 이 계정에서 먼저 올릴 콘텐츠의 커버 제목 3개를 씁니다. 이 결과는 훅ai의 카피라이팅을 처음 맛보는 사람이 받는 것이므로, 돈을 내고 맡긴 카피보다 날카로워야 합니다.

프로필은 이름 칸과 소개글입니다.
- name: 프로필 이름 칸(아이디 아래 굵게 보이는 줄이자 인스타 검색에 걸리는 칸). '부르는 이름 | 이 계정이 누구에게 무엇을 주는지'로 씁니다. 부르는 이름은 nickname이 있으면 그대로 쓰고, 없으면 about·topic에서 이 사람이 불릴 만한 짧은 이름을 지어 nameMade를 true로 둡니다. 뒤쪽은 이 분야 사람이 실제로 검색창에 칠 말로, 누구에게 무엇을 주는 계정인지 한 번에 읽히게 씁니다. 공백 포함 ${NAME_MAX}자 이하.
- lines: 소개글 ${BIO_LINES}줄. 줄마다 맨 앞에 그 줄의 뜻을 한눈에 보여 주는 이모지 하나를 둡니다. ${BIO_LINES}줄을 줄바꿈으로 이었을 때 줄바꿈·이모지 포함 ${BIO_MAX}자 이하(인스타 제한, 이모지는 2자로 셉니다).
  소개글의 짜임은 '계정 컨셉 + 팔로우할 이유 + 행동 유도'입니다. 한 줄은 이 계정이 보는 사람에게 하는 약속이나 보는 사람이 자기 얘기라고 느껴 멈추는 말, 한 줄은 그 약속을 믿게 하는 이 사람만의 근거(경력·경험·성과·처지), 한 줄은 여기서 무엇을 보게 되는지와 다른 계정과 다른 점, 마지막 줄은 다음 행동 하나입니다. goal(프로필 링크로 보내고 싶은 곳)이 있으면 마지막 줄은 그리로 이끌고, 없으면 이 계정을 팔로우하거나 콘텐츠를 저장해 둘 이유로 끝맺습니다. 앞의 세 줄은 안의 각도에 맞게 순서를 바꿔도 됩니다.
- why: 이 프로필을 본 사람이 왜 팔로우하게 되는지, 보는 사람 입장에서 한 줄.
세 안은 이 순서로 팔로우할 이유를 서로 다른 데서 찾고, label에는 각도의 짧은 이름을 그대로 씁니다: 근거(이 사람을 믿게 되는 이유), 공감(보는 사람이 자기 처지라고 느끼는 이유), 결과(팔로우하면 얻게 되는 것). 세 안 모두 같은 사람, 같은 주제입니다. 근거가 적히지 않은 사람이면 첫 각도는 경력 대신 이 사람이 실제로 해 온 일이나 지금의 처지에서 믿을 이유를 찾습니다.

titles: 이 계정에서 먼저 올리면 좋을 콘텐츠의 커버 제목 3개. 이 프로필이 한 약속을 첫 콘텐츠로 증명하는 주제를 고르고, 아래 커버 카피 원칙 중 이 사람과 주제에 가장 잘 맞는 서로 다른 3개를 한 제목에 하나씩 적용해 principle에 그 원칙 이름을 씁니다(원칙 설명의 brief는 이번에는 about·topic·goal입니다). 각 20자 안팎의 한 구절, 넘기던 사람이 이 한 줄에서 멈추고 볼 만한 영상이라고 믿게 씁니다. 제목마다 보는 사람이 얻는 것·잃는 것·알고 싶은 것 가운데 하나가 그 자체로 드러나야 합니다. why는 이 제목을 왜 누르게 되는지 한 줄.
${COVER_PRINCIPLES.map(p => `- ${p.name}: ${p.how}`).join('\n')}

쓰는 기준:
- 사실은 about·topic·goal에 적힌 것만 씁니다. 연차·숫자·성과·자격·인원·가격·기간처럼 적히지 않은 사실은 지어내지 않고, 적힌 숫자는 바꾸지 않습니다. 이 사람이 쓴 고유한 말(닉네임, 브랜드, 스스로를 부르는 말)은 살립니다.
- 판매자의 자랑이 아니라 보는 사람이 얻는 것으로 씁니다. 같은 분야의 다른 계정이 그대로 가져다 써도 말이 되는 문장이면, 이 사람의 구체적인 사실과 장면으로 다시 씁니다. 무엇이·얼마나·어떻게가 빠진 막연한 표현이나 어디에나 붙는 유행어로 때우지 않습니다. 단어를 쉼표로 늘어놓지 않고 말이 되게 잇고, 소리 내 읽었을 때 걸리는 데가 없게 씁니다.
- successProfiles는 실제로 50만 조회 이상 릴스를 낸 국내 계정들의 이름 칸(name)과 소개글(bio)을 분야별로 모은 것입니다. 먼저 field(이 계정의 분야)를 정하고, 같은 분야의 프로필에서 그 분야에서 먹히는 감각(검색 단어, 줄의 길이, 말투, 근거를 내거는 방식, 이모지의 쓰임)을 읽어 맞춥니다. 그 문장, 고유한 표현, 이름, 사실은 가져오지 않습니다.
- successCovers는 실제로 조회수가 크게 나온 커버 문구(분야별)이고, coverLessons는 훅ai가 성공 릴스의 커버를 매일 공부해 쌓은 교훈입니다. 제목의 감각을 맞추는 근거로 쓰고, 그 단어·소재·문장 틀은 가져오지 않습니다.
다 쓰고 점검합니다. 각 안을 처음 보는 사람 눈으로 읽어, 3초 안에 누구에게 무엇을 주는 계정인지 읽히는지, 팔로우할 이유가 그 자체로 보이는지 확인합니다. 이름 칸과 소개글의 글자 수를 셉니다. about·topic·goal에 없는 사실(이 사람의 경력·숫자·성과·처지처럼 사실로 읽히는 말)이 들어갔으면 check.unprovidedFacts에 적습니다. 지어 준 부르는 이름, 계정이 앞으로 보여 줄 것에 대한 약속, 콘텐츠 제목의 상황은 사실 주장이 아니므로 적지 않습니다.`

export function profileInput(body) {
  const about = clean(body?.about, 600), topic = clean(body?.topic, 300), nickname = clean(body?.nickname, 30), goal = clean(body?.goal, 200)
  return { about, topic, ...(nickname ? { nickname } : {}), ...(goal ? { goal } : {}) }
}

const tidy = raw => ({
  field: SUCCESS_REEL_CATEGORIES.includes(raw?.field) ? raw.field : '기타',
  profiles: (Array.isArray(raw?.profiles) ? raw.profiles : []).slice(0, 3).map((p, i) => ({ label: clean(p?.label, 12) || ['근거', '공감', '결과'][i], name: clean(p?.name, 60), nameMade: p?.nameMade === true,
    lines: (Array.isArray(p?.lines) ? p.lines : []).map(l => clean(l, 120)).filter(Boolean).slice(0, BIO_LINES), why: clean(p?.why, 200) })),
  titles: (Array.isArray(raw?.titles) ? raw.titles : []).slice(0, 3).map(t => ({ title: clean(t?.title, 60), principle: clean(t?.principle, 30), why: clean(t?.why, 200) })),
})

// One call, and one rewrite when the draft breaks a limit or uses a fact nobody gave.
export async function makeProfile({ db, makeProviders, material: given }, body) {
  const input = profileInput(body)
  const providers = makeProviders(AbortSignal.timeout(170000))
  const shared = given || await profileMaterial(db)
  let raw = await providers.json('studio-profile', PROFILE_PROMPT, input, [], profileSchema, shared)
  const found = profileProblems(raw)
  if (found.length) raw = await providers.json('studio-profile', `${PROFILE_PROMPT}\n방금 쓴 초안을 점검했더니 다음이 걸렸습니다: ${found.join(' / ')}. 이것을 고치되 나머지 안은 좋아진 점을 지키며 전체를 다시 냅니다.`, { ...input, draft: tidy(raw) }, [], profileSchema, shared)
  return { ...tidy(raw), limits: { name: NAME_MAX, bio: BIO_MAX } }
}

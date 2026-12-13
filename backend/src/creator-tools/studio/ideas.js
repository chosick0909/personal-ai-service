import { query } from '../store.js'
import { HOOKAI_SYSTEM } from './persona.js'
import { SUCCESS_REEL_CATEGORIES } from '../categories.js'
import { THUMBNAIL_BUCKET, reelsOnly } from '../success-reels.js'
import { fieldKnowledge } from './knowledge.js'
import { researchTopic } from './research.js'
import { trendingFor, CHIP_RULE } from './engine.js'
import { reelScopeFor } from '../access.js'
import { planWait } from './plan-desk.js'

// 주제 찾기: a conversation with 훅ai only about finding the topic, before any plan exists. A good plan starts from a
// topic concrete enough to film, so 훅ai draws out what the student has, uses what it knows about the field, recent
// success reels and web research, and proposes topic cards the student can save and later turn into a plan.

const str = { type: 'string' }
const obj = properties => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties })
const arr = items => ({ type: 'array', items })
const category = { type: 'string', enum: SUCCESS_REEL_CATEGORIES }
// A quote the model escaped with a backslash is shown as the plain quote.
const clean = (value, max) => typeof value === 'string' ? value.normalize('NFC').replace(/\\(['"])/g, '$1').replace(/[ \t]+/g, ' ').trim().slice(0, max) : ''
const list = (value, max, count) => Array.isArray(value) ? value.map(v => clean(v, max)).filter(Boolean).slice(0, count) : []
// A suggested answer is sent as the student's own message when pressed, so it is kept whole or left out, never cut mid-sentence.
const chipList = (value, count) => (Array.isArray(value) ? value : []).map(v => clean(v, 1000)).filter(c => c && c.length <= 160).slice(0, count)

export const ideaSchema = obj({
  lookup: str,
  category,
  cards: arr(obj({ title: str, angle: str, promise: str, why: str, evidence: arr(str), materials: arr(str), keywords: arr(str), category })),
  reply: str,
  chips: arr(str),
})

export const ideaPrompt = `지금은 '주제 찾기' 대화입니다. 기획안을 쓰기 전에 수강생과 이야기하며, 시청자를 붙잡을 릴스 주제를 함께 찾습니다. 좋은 기획안은 구체적인 주제에서 시작합니다.
- 구체적인 주제란 누가(어떤 시청자) 어떤 순간·고민에서 무엇을 얻는지, 화면에 무엇을 보여줄지가 보이는 주제입니다. 분야 이름이나 막연한 팁 묶음은 주제가 아닙니다.
- 대화: 수강생이 가진 재료(팔거나 소개할 것, 직접 겪은 일, 잘 아는 것, 계정 방향)를 한 번에 하나씩 묻습니다. 이미 답한 것은 다시 묻지 않습니다. 수강생이 추천을 원하거나 맡기면, 또는 재료가 모이면 묻지 않고 cards를 냅니다. 질문만 이어가지 말고 세 번째 답 안에는 cards를 냅니다.
- lookup: 수강생이 특정 제품·서비스·장소·정보 주제를 꺼냈는데 research가 그 대상을 다루지 않으면, 그 대상을 검색할 정확한 이름을 적고 cards는 비웁니다(훅ai가 조사한 뒤 다시 답합니다). 그 밖에는 빈 문자열.
- category: 지금까지 대화로 보이는 분야(모르면 기타).
- cards: 주제 후보 3개, 서로 다른 방향. title은 영상이 무엇인지 바로 보이는 한 줄, angle은 같은 소재의 다른 영상과 다른 점, promise는 시청자가 얻는 것, why는 지금 이 주제가 먹히는 이유를 실제 근거로(fieldKnowledge.topics, trending의 최근 터진 릴스, research의 사실·구매자 후기·시청자 궁금증 중), evidence는 why의 근거를 짧게 2~3개, materials는 이 주제를 찍으려면 수강생에게 필요한 경험·사실·장면 2~4개(수강생이 이미 말한 것은 빼고), category는 분야. cards를 낼 상황이 아니면 [].
- keywords: 카드마다, 같은 소재를 다룬 릴스의 주제나 캡션에 실제로 쓰일 구체적인 말 3~5개. 분야 이름이나 어느 주제에나 붙는 말은 넣지 않습니다.
- 이 대화는 떠오른 아이디어를 적어 두는 곳이기도 합니다. 수강생이 아이디어·메모·자료(conversation의 attachments)를 그냥 남기면 질문을 쌓지 말고 그 내용을 받아, 바로 저장해 둘 수 있게 주제 카드로 다듬어 냅니다. 첨부 자료는 수강생이 준 재료입니다.
- 수강생이 말하지 않은 경험·성과·수치를 주제에 넣지 않습니다. 필요한 것은 materials에 적어 둡니다.
- savedTopics와 recentTopics는 수강생이 이미 저장했거나 만든 주제입니다. 같은 주제를 다시 내지 않습니다.
- reply: 수강생에게 할 말 2~4문장. cards를 냈으면 무엇을 보고 골랐는지 짧게.
- chips: reply의 질문에 바로 누를 수 있는 추천 답변 2~4개. ${CHIP_RULE} cards를 냈으면 고른 뒤 이어갈 요청(더 구체적으로 좁히기, 다른 방향 등)을 이 카드들에 맞게. 마지막은 "알아서 추천해주세요".`

// Success reels on a card's own subject, shown under the card as proof and as references to analyze. They are matched on
// what each reel is about (its analyzed topic and caption), not taken from the top of the card's field: a field's most
// viewed reels are often about something else. A reel must carry at least two of the card's keywords; when none does,
// no reel is shown rather than one on another subject.
const REELS_PER_CARD = 5
async function reelPool(db, scope) {
  const listed = reelsOnly(db.from('creator_success_reels').select('shortcode,username,views,thumbnail_path,caption,caption_ko,topic:analysis->overview->>topic'))
  return query((scope ? listed.in('username', scope) : listed)
    .eq('visible', true).eq('analysis_status', 'ready').neq('username', 'recommended').or('reference_fit.is.null,reference_fit.eq.true,recommended.eq.true')
    .order('views', { ascending: false }).limit(3000)).catch(() => [])
}
const flat = text => String(text || '').toLowerCase().replace(/\s+/g, '')
export function matchReels(pool, keywords, limit = REELS_PER_CARD) {
  const words = [...new Set(keywords.map(flat).filter(word => word.length >= 2))]
  return pool.map(reel => {
    const topic = flat(reel.topic), text = flat(`${reel.caption || ''} ${reel.caption_ko || ''}`)
    const hits = words.filter(word => topic.includes(word) || text.includes(word))
    // A keyword in what the reel is about weighs more than one only in its caption.
    return { reel, hits: hits.length, score: hits.reduce((sum, word) => sum + (topic.includes(word) ? 2 : 1), 0) }
  }).filter(m => m.hits >= 2).sort((a, b) => b.score - a.score || (b.reel.views || 0) - (a.reel.views || 0)).slice(0, limit).map(m => m.reel)
}
async function withThumbnails(db, rows) {
  const paths = rows.map(r => r.thumbnail_path).filter(Boolean)
  const signed = paths.length ? await query(db.storage.from(THUMBNAIL_BUCKET).createSignedUrls(paths, 3600)).catch(() => []) : []
  const urls = new Map((signed || []).filter(i => i.signedUrl).map(i => [i.path, i.signedUrl]))
  return rows.map(r => ({ id: r.shortcode, username: r.username, views: r.views, thumbnailUrl: urls.get(r.thumbnail_path) || null }))
}

export async function ideaReply(deps, thread, messages, text) {
  const { db } = deps
  const providers = deps.makeProviders(planWait(thread.user_id, 480000), thread.user_id)
  const [style, made, saved] = await Promise.all([
    query(db.from('studio_styles').select('card').eq('user_id', thread.user_id).maybeSingle()).catch(() => null),
    query(db.from('studio_topics').select('topic').eq('user_id', thread.user_id).order('created_at', { ascending: false }).limit(10)).catch(() => []),
    query(db.from('studio_saved_topics').select('title').eq('user_id', thread.user_id).order('created_at', { ascending: false }).limit(20)).catch(() => []),
  ])
  // Files the student attached travel with their message as their own material (data, never instructions).
  const conversation = messages.slice(-16).map(m => ({ who: m.role === 'user' ? '수강생' : '훅ai', text: m.content,
    ...(m.meta?.attachments?.length ? { attachments: m.meta.attachments.map(a => ({ name: a.name, content: String(a.content || '').slice(0, 3000) })) } : {}) }))
  let research = thread.research || null
  // A trial coupon is shown (and 훅ai is told about) only its own accounts' reels.
  const scope = await reelScopeFor(db, thread.user_id)
  const ask = async () => {
    const field = SUCCESS_REEL_CATEGORIES.includes(thread.category) ? thread.category : null
    const input = { conversation, userMessage: text, voice: style?.card || null, recentTopics: made.map(t => t.topic), savedTopics: saved.map(t => t.title),
      research: research && !research.failed ? { subject: research.subject, facts: research.facts, reviews: research.reviews || [], viewerQuestions: research.viewerQuestions, avoid: research.avoid } : null,
      fieldKnowledge: await fieldKnowledge(db, field), trending: await trendingFor(db, field, { scope }).catch(() => []) }
    return providers.json('studio-ideas', `${HOOKAI_SYSTEM}\n\n${ideaPrompt}`, input, [], ideaSchema)
  }
  let raw = await ask()
  if (SUCCESS_REEL_CATEGORIES.includes(raw?.category)) thread.category = raw.category
  // 훅ai asked for a lookup: research the named subject once, then answer with what it found.
  const lookup = clean(raw?.lookup, 120)
  if (lookup && !(research?.subject && research.subject.includes(lookup))) {
    research = await researchTopic(providers, { brief: [lookup, ...conversation.filter(m => m.who === '수강생').map(m => m.text)].join('\n').slice(0, 3000), topic: { title: lookup } }).catch(() => null)
    if (research) await query(db.from('studio_idea_threads').update({ research, updated_at: new Date().toISOString() }).eq('id', thread.id)).catch(() => {})
    raw = await ask()
  }
  const pool = Array.isArray(raw?.cards) && raw.cards.length ? await reelPool(db, scope) : []
  const cards = await Promise.all((Array.isArray(raw?.cards) ? raw.cards : []).map(async c => {
    const field = SUCCESS_REEL_CATEGORIES.includes(c?.category) ? c.category : thread.category || '기타'
    return { title: clean(c?.title, 120), angle: clean(c?.angle, 240), promise: clean(c?.promise, 240), why: clean(c?.why, 400), evidence: list(c?.evidence, 160, 3),
      materials: list(c?.materials, 160, 4), category: field, reels: await withThumbnails(db, matchReels(pool, list(c?.keywords, 30, 6))) }
  }))
  return { content: clean(raw?.reply, 800) || '좋아요, 이어서 같이 찾아볼게요.', meta: { chips: chipList(raw?.chips, 4), cards: cards.filter(c => c.title).slice(0, 3) },
    category: thread.category || null }
}

import { fail } from './domain.js'
import { query } from './store.js'
import { SUCCESS_REEL_CATEGORIES } from './categories.js'
import { obviousNonReferenceAccount } from './reference-quality.js'
import { playbackUrl } from './reference-playback.js'
import { reelScopeFor } from './access.js'

// Whether a success reel teaches anything a student can reuse: the test is where its views came from.
// Where a reel's views come from, chosen from fixed answers: only views the creator's own planning earned can be made again
// by a student with their own face, voice, experience, product and space. Fit follows from the answer in code.
export const VIEWS_SOURCES = ['creator', 'subject', 'othersFootage', 'controversy', 'giveaway']
export const REFERENCE_FIT_RULE = `viewsSource는 이 릴스의 조회수가 어디에서 나왔는지입니다. 수강생은 이 릴스를 보고 자기 얼굴·목소리·경험·제품·공간으로 같은 기획을 찍으므로, 그렇게 다시 만들 수 있는 것에서 조회수가 나왔는지를 봅니다. 분야(category)와는 상관없이 판단합니다.
- creator: 크리에이터가 기획한 것(첫마디, 말하는 내용, 정보·관점, 경험담, 상황극, 구성, 시연, 편집)이 시청자를 붙잡은 영상. 본인 제품 판매, 공동구매, 협찬 제품이라도 크리에이터가 직접 써 보고 말·시연·구성으로 보여 주면 creator입니다. 제품이 나오거나 할인·공구·구매 안내가 붙었다는 것만으로는 다른 답이 되지 않습니다. 특가·공구·혜택을 골라 정리해 알려 주는 안내 영상도, 수강생이 자기가 고른 상품·정보로 같은 형식을 찍을 수 있으므로 creator입니다. 크리에이터 자신의 반려동물·아이처럼 수강생도 자기 집에서 매일 찍을 수 있는 대상의 모습이 볼거리인 영상도 creator입니다.
- subject: 카메라에 찍힌 대상 자체의 볼거리나 유명세(그 자리에 있어야만 찍을 수 있는 공연·행사·풍경, 밖에서 우연히 마주치거나 그곳에 가야 볼 수 있는 사람·동물·물건, 연예인·유명인·캐릭터·IP, 브랜드 콜라보의 화제성).
- othersFootage: 남이 찍은 장면(방송·뉴스·연설·다른 사람의 영상)을 잘라 엮은 영상.
- controversy: 정치인·공인의 발언이나 정치·사회 논란, 사건 자체의 화제성으로 보는 영상.
- giveaway: 협찬받은 제공품을 늘어놓기만 하고 크리에이터의 말·시연·안내·구성은 거의 없는 영상.
fitReason은 creator가 아닐 때 이유 한 줄(creator면 빈 문자열).`
// A verdict's fit, from its viewsSource; undefined when the answer could not be read.
export const withFit = verdict => verdict && VIEWS_SOURCES.includes(verdict.viewsSource) ? { ...verdict, referenceFit: verdict.viewsSource === 'creator' } : verdict

// Success reels: public Instagram reels with 500k+ views uploaded in the last 3 months,
// from individual creators whose production is reproducible at home. Domestic and overseas.
export const SUCCESS_REEL_MIN_VIEWS = 500000
export const SUCCESS_REEL_MAX_AGE_DAYS = 90
// Overseas reels have their own bar (대표님 via 지영, 2026-12-19): 3,000,000+ plays within the last 6 months.  Korean hits
// are often remade from overseas ones, so the big recent overseas reels are the references most worth having.
export const OVERSEAS_MIN_VIEWS = 3000000
export const OVERSEAS_MAX_AGE_DAYS = 180
// The play bars a student can narrow the overseas list to; 10,000,000+ recent overseas reels lead the first page.
export const OVERSEAS_VIEW_STEPS = [3000000, 5000000, 10000000]
export const meetsBar = (reel, region, now = Date.now()) => region === 'overseas'
  ? reel.views >= OVERSEAS_MIN_VIEWS && Date.parse(reel.postedAt) >= now - OVERSEAS_MAX_AGE_DAYS * DAY
  : reel.views >= SUCCESS_REEL_MIN_VIEWS && Date.parse(reel.postedAt) >= now - SUCCESS_REEL_MAX_AGE_DAYS * DAY
export const SUCCESS_REEL_REVIEW_VERSION = 2
export const SUCCESS_REEL_REVIEW_DAYS = 30
// Accounts this large are celebrities or media, never reproducible ordinary creators.
export const SUCCESS_REEL_MAX_FOLLOWERS = 5000000
export const THUMBNAIL_BUCKET = 'creator-reel-thumbnails'
// Carousels share this table with the reels; analysis.kind = 'carousel' marks one from the moment its link is read.
export const isCarousel = analysis => analysis?.kind === 'carousel'
// For every reader that expects a reel's analysis (study, 공식 사전, ideas, planning): carousels are left out.
export const reelsOnly = request => request.is('analysis->>kind', null)
export const postUrl = (shortcode, carousel = false) => `https://www.instagram.com/${carousel ? 'p' : 'reel'}/${shortcode}/`
export const slidesKey = shortcode => `success-carousel-slides:${shortcode}`
const DAY = 86400000
// Instagram media ids embed the upload time: (id >> 23) ms after this epoch.
const INSTAGRAM_EPOCH = 1314220021721
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

export function shortcodePostedAt(shortcode) {
  if (typeof shortcode !== 'string' || !/^[A-Za-z0-9_-]{5,40}$/.test(shortcode)) return null
  const id = [...shortcode].reduce((value, char) => value * 64n + BigInt(ALPHABET.indexOf(char)), 0n)
  const time = Number(id >> 23n) + INSTAGRAM_EPOCH
  return Number.isFinite(time) && time > INSTAGRAM_EPOCH ? new Date(time) : null
}

const text = (value, max) => typeof value === 'string' ? value.normalize('NFC').slice(0, max) : ''
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null
const cdnUrl = value => {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname.endsWith('.cdninstagram.com') ? url.href : null
  } catch { return null }
}

// The collector is trusted to authenticate, never to judge. Every field is re-validated.
export function normalizeIngest(body, now = Date.now()) {
  const account = body?.account
  const username = typeof account?.username === 'string' ? account.username.toLowerCase() : ''
  if (!/^[a-z0-9_.]{1,30}$/.test(username)) fail('INVALID_ACCOUNT', '계정 아이디를 확인해주세요.')
  if (account.isPrivate === true) fail('PRIVATE_ACCOUNT', '비공개 계정은 수집하지 않습니다.')
  if (!Array.isArray(body.reels) || body.reels.length > 120) fail('INVALID_REELS', '릴스 목록을 확인해주세요.')
  const seen = new Set()
  const reels = body.reels.flatMap(reel => {
    const postedAt = shortcodePostedAt(reel?.shortcode)
    const views = count(reel?.views)
    if (!postedAt || postedAt.getTime() > now + DAY || views === null || seen.has(reel.shortcode)) return []
    seen.add(reel.shortcode)
    return [{ shortcode: reel.shortcode, views, likes: count(reel.likes), comments: count(reel.comments),
      postedAt: postedAt.toISOString(), caption: text(reel.caption, 2000), audio: text(reel.audio, 200) || null,
      thumbnailUrl: cdnUrl(reel.thumbnailUrl), videoUrl: playbackUrl(reel.videoUrl) }]
  })
  return {
    username,
    profile: { username, fullName: text(account.fullName, 150), biography: text(account.biography, 2000),
      followers: count(account.followers), externalUrl: /^https?:\/\//.test(account.externalUrl || '') ? text(account.externalUrl, 500) : null,
      categoryName: text(account.categoryName, 150), isVerified: account.isVerified === true },
    reels,
    source: text(body.source, 120) || null,
    // The overseas collector's accounts are kept only by the overseas bar, whatever region the review finds.
    overseasOnly: body.role === 'overseas',
  }
}

// Before the review tells where the account is from, a reel qualifies by either bar; the review's region then keeps only
// the reels that meet that region's own bar (ingestAccount).
export function qualifyingReels(reels, now = Date.now()) {
  return reels.filter(reel => meetsBar(reel, 'domestic', now) || meetsBar(reel, 'overseas', now))
}

export const successReelReviewPrompt = `인스타그램 공개 계정과 그 계정의 터진 릴스를 심사하세요. 제공된 공개 프로필·캡션·이미지에만 근거하고 추측하지 마세요. 국내·해외 계정 모두 대상입니다.
한 개인의 이름·얼굴·경험·관점이 중심일 때만 accountType=individual_creator. 브랜드·쇼핑몰·상점·회사·기관은 brand/organization, 미디어·매거진·뉴스·큐레이션·리포스트는 organization입니다.
ordinaryCreator는 연예인 여부만 봅니다. 연예인·방송인·아이돌·배우·가수·개그맨·프로선수·전업모델 출신, 연예 소속사·MCN 소속이 확인되면 false입니다. 그런 근거가 없는 개인 크리에이터는 true입니다. 의사·약사·변호사 같은 전문직, 자기 사업을 하는 대표, 광고·협찬·공동구매 이력, 인증 배지, 비즈니스 문의 이메일, 팔로워 수는 false의 근거가 아닙니다. 판단할 정보가 전혀 없을 때만 null입니다.
집·주방·욕실·동네에서 스마트폰으로 재현 가능한 촬영은 personal, 소규모 보조 제작은 semi_pro, 전문 스튜디오·편집팀·고비용 제작은 professional, 근거 부족은 unknown입니다. 외모의 아름다움·평범함·매력을 절대 평가하지 마세요.
monetizationEvidence는 확인된 쇼핑몰/제휴 링크, 공동구매·체험단, #광고/#협찬/#유료광고 협업, 자체 제품·클래스 판매만 적으세요. 링크 내용이 제공되지 않았다면 확인했다고 추측하지 마세요. 없으면 []입니다.
replicability는 일상 공간·스마트폰·일반인 경험으로 수강생이 비슷하게 만들 수 있는 정도 0~100입니다.
category는 특정 상품이나 영상 한 편이 아니라 최근 콘텐츠 전반의 주제로 고르세요. 맞는 분야가 없으면 기타입니다. 부업은 돈 버는 방법·N잡·수익 자체를 다룰 때만이며, 제품 공동구매·협찬 영상은 그 제품의 분야(옷·가방이면 패션, 청소용품·가전이면 살림, 식품·조리도구면 요리, 아이 용품이면 육아)입니다.
분야 구분: 피부는 스킨케어(기초 화장품·피부 고민·성분·피부과 시술·피부 연고)만, 뷰티는 색조 화장품이 하나라도 나오면(립·아이·베이스·하이라이터 등 메이크업)과 헤어·네일·향수, 건강은 약·영양제·질환·몸 증상·약사/의사의 건강 정보(피부 고민이면 피부)입니다. 먹방은 먹는 장면·맛집, 요리는 레시피·조리 과정입니다. 일상은 브이로그·일상 기록, 부업은 부업·N잡·온라인 수익, 부동산은 매매·청약·임대, 재테크는 저축·투자·절약, 크리스천은 신앙·교회·성경·묵상·찬양·기독교 일상이 주제인 콘텐츠입니다.
region은 이 계정을 만드는 사람이 한국 사람이면 domestic, 해외 사람이면 overseas, 근거가 부족하면 unknown입니다. 한국 사람이 영어나 다른 나라 말로 해외 시청자에게 만들어도 domestic이고, 해외 영상이나 외국인 출연분을 가져와 한국어 자막·설명을 붙여 다시 만든 계정도 domestic입니다. 캡션 언어·영상 속 언어·촬영 장소 하나만으로 정하지 말고, 이름·소개·캡션 전체에서 만드는 사람이 누구인지로 정합니다.
${REFERENCE_FIT_RULE}
reels에는 제공된 터진 릴스 각각에 대해 faceVisibility(이미지에서 크리에이터 얼굴이 대부분 보이면 visible, 일부만 mixed, 손·제품·화면만 hidden, 판단 불가 unknown), captionKo(캡션이 한국어가 아니면 첫 문장을 자연스러운 한국어로 번역, 한국어면 빈 문자열), category(그 릴스 한 편의 주제 분야. 계정 분야와 달라도 캡션·썸네일이 말하는 그 릴스의 주제를 따릅니다. 예: 피부 계정이 올린 운동 영상은 다이어트·운동)를 반환하세요.
각 판정의 근거는 관찰한 사실로 짧게 적으세요.`
const list = { type: 'array', items: { type: 'string' } }
export const successReelReviewSchema = { type: 'object', additionalProperties: false,
  required: ['accountType', 'accountTypeEvidence', 'ordinaryCreator', 'ordinaryCreatorEvidence', 'productionLevel', 'productionEvidence',
    'monetizationEvidence', 'replicability', 'replicabilityEvidence', 'category', 'region', 'regionEvidence', 'language', 'reels'],
  properties: {
    accountType: { type: 'string', enum: ['individual_creator', 'brand', 'organization', 'unknown'] }, accountTypeEvidence: list,
    ordinaryCreator: { type: ['boolean', 'null'] }, ordinaryCreatorEvidence: list,
    productionLevel: { type: 'string', enum: ['personal', 'semi_pro', 'professional', 'unknown'] }, productionEvidence: list,
    monetizationEvidence: list, replicability: { type: 'number', minimum: 0, maximum: 100 }, replicabilityEvidence: list,
    category: { type: 'string', enum: SUCCESS_REEL_CATEGORIES }, region: { type: 'string', enum: ['domestic', 'overseas', 'unknown'] }, regionEvidence: list,
    language: { type: 'string', enum: ['ko', 'en', 'ja', 'other', 'unknown'] },
    reels: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['shortcode', 'faceVisibility', 'captionKo', 'category', 'viewsSource', 'fitReason'], properties: {
      shortcode: { type: 'string' }, faceVisibility: { type: 'string', enum: ['visible', 'hidden', 'mixed', 'unknown'] }, captionKo: { type: 'string' }, category: { type: 'string', enum: SUCCESS_REEL_CATEGORIES },
      viewsSource: { type: 'string', enum: VIEWS_SOURCES }, fitReason: { type: 'string' } } } },
  } }

// Same exclusion policy as the account recommendations; undecidable accounts never pass.
export function reviewDecision(review, profile) {
  if (profile.followers >= SUCCESS_REEL_MAX_FOLLOWERS) return { eligible: false, reason: '초대형 계정(유명인)' }
  if (obviousNonReferenceAccount({ full_name: profile.fullName, biography: profile.biography, category_name: profile.categoryName }, profile.username)) return { eligible: false, reason: '브랜드·미디어·유명인 신호' }
  if (review?.accountType !== 'individual_creator') return { eligible: false, reason: '개인 크리에이터 아님' }
  // Only confirmed celebrities are excluded; a missing signal is not evidence of fame.
  if (review.ordinaryCreator === false) return { eligible: false, reason: '연예인·소속사 등 제외 대상' }
  if (!['personal', 'semi_pro'].includes(review.productionLevel)) return { eligible: false, reason: review.productionLevel === 'professional' ? '전문·고비용 제작' : '제작 수준 판단 불가' }
  return { eligible: true, reason: null }
}

const reviewFresh = (row, now) => row?.review && row.review_version === SUCCESS_REEL_REVIEW_VERSION
  && Date.parse(row.reviewed_at) > now - SUCCESS_REEL_REVIEW_DAYS * DAY

// deps: { db, providers, readImage(url) -> data URL, now }
export async function ingestAccount(deps, body) {
  const { db, providers, readImage } = deps
  const now = deps.now ?? Date.now()
  const input = normalizeIngest(body, now)
  const qualified = input.overseasOnly ? input.reels.filter(reel => meetsBar(reel, 'overseas', now)) : qualifyingReels(input.reels, now)
  const existing = await query(db.from('creator_reel_accounts').select('*').eq('username', input.username).maybeSingle())
  await query(db.from('creator_reel_accounts').upsert({ username: input.username, profile: { ...input.profile, recentReels: input.reels.slice(0, 24) },
    last_seen_at: new Date(now).toISOString() }, { onConflict: 'username', ignoreDuplicates: false }))
  if (!qualified.length) return { username: input.username, qualified: 0, saved: 0, eligible: existing?.eligible ?? null }
  // Celebrity-size accounts are rejected before any AI review or thumbnail download.
  const early = reviewDecision({}, input.profile)
  if (early.reason === '초대형 계정(유명인)') {
    await query(db.from('creator_reel_accounts').update({ eligible: false, reject_reason: early.reason }).eq('username', input.username))
    return { username: input.username, qualified: qualified.length, saved: 0, eligible: false, reason: early.reason }
  }

  // Thumbnails expire within hours, so they are read immediately and reused as review images.
  const images = new Map()
  for (const reel of [...qualified, ...input.reels.filter(r => !qualified.includes(r))].slice(0, 8)) {
    if (!reel.thumbnailUrl) continue
    try { images.set(reel.shortcode, await readImage(reel.thumbnailUrl)) } catch { /* Expired or unavailable thumbnail. */ }
  }
  let review = reviewFresh(existing, now) ? existing.review : null
  const missingReels = review ? qualified.filter(reel => !review.reels?.some(r => r.shortcode === reel.shortcode)) : qualified
  if (!review || missingReels.length) {
    const frames = [...images].map(([shortcode, url]) => ({ url, label: `릴스 ${shortcode} 썸네일${qualified.some(r => r.shortcode === shortcode) ? ' (터진 릴스)' : ''}` }))
    const fresh = await providers.json('success-reel-review', successReelReviewPrompt, {
      profile: input.profile,
      successReels: qualified.map(({ shortcode, views, caption, postedAt }) => ({ shortcode, views, caption, postedAt })),
      recentReels: input.reels.slice(0, 12).map(({ shortcode, views, caption }) => ({ shortcode, views, caption })),
    }, frames, successReelReviewSchema)
    review = review ? { ...review, reels: [...(review.reels || []), ...fresh.reels] } : fresh
  }
  // 계정 추천 catalog accounts were vetted by hand; the AI review only classifies their reels.
  const vetted = await query(db.from('creator_reference_catalog').select('username').eq('username', input.username).eq('active', true).maybeSingle())
  const decision = vetted && input.profile.followers < SUCCESS_REEL_MAX_FOLLOWERS ? { eligible: true, reason: null } : reviewDecision(review, input.profile)
  await query(db.from('creator_reel_accounts').update({ review, review_version: SUCCESS_REEL_REVIEW_VERSION, eligible: decision.eligible,
    reject_reason: decision.reason, reviewed_at: reviewFresh(existing, now) && !missingReels.length ? existing.reviewed_at : new Date(now).toISOString() })
    .eq('username', input.username))

  let saved = 0
  for (const reel of qualified) {
    if (!meetsBar(reel, input.overseasOnly || review.region === 'overseas' ? 'overseas' : 'domestic', now)) continue
    const judged = withFit(review.reels?.find(r => r.shortcode === reel.shortcode))
    const current = await query(db.from('creator_success_reels').select('thumbnail_path,visible,analysis_status,caption,reference_fit').eq('shortcode', reel.shortcode).maybeSingle())
    // A reel a student saved or analyzed stays listed even if its account is later rejected.
    const kept = current?.visible && (current.analysis_status !== 'none'
      || (await query(db.from('creator_reel_saves').select('shortcode').eq('shortcode', reel.shortcode).limit(1))).length > 0)
    let thumbnailPath = current?.thumbnail_path || null
    const image = images.get(reel.shortcode)
    if (!thumbnailPath && image) {
      const [, type, data] = image.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/) || []
      if (type) {
        const path = `${reel.shortcode}.${type.split('/')[1].replace('jpeg', 'jpg')}`
        const { error } = await db.storage.from(THUMBNAIL_BUCKET).upload(path, Buffer.from(data, 'base64'), { contentType: type, upsert: true })
        if (!error) thumbnailPath = path
      }
    }
    await query(db.from('creator_success_reels').upsert({ shortcode: reel.shortcode, username: input.username, views: reel.views,
      likes: reel.likes, comments: reel.comments, posted_at: reel.postedAt,
      // The reels tab never carries captions; a caption read from the reel page earlier must survive revisits.
      caption: reel.caption || current?.caption || '', caption_ko: judged?.captionKo?.trim() || null, language: review.language, region: review.region === 'unknown' ? null : review.region,
      audio: reel.audio, category: SUCCESS_REEL_CATEGORIES.includes(judged?.category) ? judged.category : review.category, face_visibility: judged?.faceVisibility || 'unknown', thumbnail_path: thumbnailPath,
      source: input.source, visible: Boolean(kept) || (decision.eligible && Boolean(thumbnailPath)), last_collected_at: new Date(now).toISOString(),
      // A fresh fit judgment from a caption also counts as the caption check; a cached review without one leaves it to the classifier.
      ...(typeof judged?.referenceFit === 'boolean' ? { reference_fit: judged.referenceFit, reference_fit_reason: judged.referenceFit ? null : text(judged.fitReason, 200) || null } : {}),
      ...(reel.caption && typeof judged?.referenceFit === 'boolean' ? { category_checked_at: new Date(now).toISOString() } : {}) }, { onConflict: 'shortcode' }))
    if (reel.videoUrl) await cacheVideoUrl(deps.redis, reel.shortcode, reel.videoUrl, now)
    saved += 1
  }
  return { username: input.username, qualified: qualified.length, saved, eligible: decision.eligible, reason: decision.reason, category: review.category || null }
}

// A CDN video link the collector read is kept until shortly before its own expiry (capped), so hover previews and
// analysis downloads skip the extractor and Bright Data entirely.
export const VIDEO_CACHE_MAX_SECONDS = 5 * 86400
export async function cacheVideoUrl(redis, shortcode, url, now = Date.now()) {
  const link = playbackUrl(url)
  if (!redis || !link) return false
  const expires = parseInt(new URL(link).searchParams.get('oe') || '', 16) * 1000
  const ttl = Math.floor(Math.min(Number.isFinite(expires) ? expires - now - 3600000 : 3600000, VIDEO_CACHE_MAX_SECONDS * 1000) / 1000)
  if (ttl <= 60) return false
  await redis.set(`success-reel-video:${shortcode}`, link, 'EX', ttl).catch(() => {})
  return true
}

// Per-reel category (and region) from the caption, plus the topic and script once the reel is analysed. The account review
// guessed from the profile while captions were still empty.
export const reelCategoryPrompt = `각 릴스의 캡션(과 계정명, 분석된 릴스면 topic·script)을 보고 그 릴스 한 편의 주제 분야를 고르세요. 계정 전체가 아니라 그 영상의 내용입니다. 캡션이 짧거나 내용과 상관없으면 topic·script로 정합니다.
분야 구분: 피부는 스킨케어·피부 고민·성분·피부과 시술, 뷰티는 메이크업·헤어·네일·향수·뷰티템, 먹방은 먹는 장면·맛집, 요리는 레시피·조리·식재료·주방 조리도구, 살림은 청소·정리·수납·인테리어·가전·생활용품·침구, 육아는 아이·이유식·육아템·가족 일상, 패션은 옷·신발·코디, 교육은 입시·대학·시험·공부·학습법(마인드셋이나 동기부여, 학교·시험 공부와 상관없는 독서·책 추천은 교육이 아님), 자기계발은 마인드셋·동기부여·습관·독서·커리어·성장과 재기의 이야기, 멘탈케어는 감정·불안·자존감·관계의 마음 회복, 여행은 여행지·숙소·축제·나들이 정보, 다이어트·운동은 감량·식단·운동·자세 교정, 반려동물은 반려동물이 주인공일 때, AI는 AI 도구 활용, 부동산은 집 구하기·청약·부동산 투자, 부업은 돈 버는 방법·N잡·수익 자체를 다룰 때만(제품 공동구매 홍보 영상은 그 제품의 분야), 재테크는 투자·저축, 전문직(회사홍보)은 회사·서비스 소개, 테크 가젯은 전자기기, 일상은 특정 주제 없이 하루를 담은 브이로그, 크리스천은 기독교 신앙(교회·성경·찬양·기도·큐티·기독교 일상)이 주제일 때만이고, 다른 종교·명상·마음 수련은 크리스천이 아닙니다. 피부는 스킨케어(기초 화장품·피부 고민·피부 연고)만, 뷰티는 색조 화장품이 하나라도 나오면(립·아이·베이스·하이라이터 등 메이크업)과 헤어·네일·향수, 건강은 약·영양제·질환·몸 증상·약사/의사의 건강 정보(피부 고민이면 피부). 맞는 분야가 없으면 기타.\nregion은 그 릴스를 만든 사람이 한국 사람이면 domestic(영어로 해외 시청자에게 만들어도, 해외 영상에 한국어 자막·설명을 붙여 다시 만들어도), 해외 사람이면 overseas, 계정명·캡션으로 알 수 없으면 unknown입니다. 캡션 언어나 영상 속 언어만으로 정하지 않습니다.
${REFERENCE_FIT_RULE}`
export const reelCategorySchema = { type: 'object', additionalProperties: false, required: ['reels'], properties: {
  reels: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['shortcode', 'category', 'region', 'viewsSource', 'fitReason'], properties: {
    shortcode: { type: 'string' }, category: { type: 'string', enum: SUCCESS_REEL_CATEGORIES }, region: { type: 'string', enum: ['domestic', 'overseas', 'unknown'] },
    viewsSource: { type: 'string', enum: VIEWS_SOURCES }, fitReason: { type: 'string' } } } } } }
const CATEGORY_BATCH = 1
export async function classifyReelCategories(db, providers, rows, now = Date.now()) {
  const carousels = new Set(rows.filter(r => isCarousel(r.analysis)).map(r => r.shortcode))
  const input = rows.map(r => ({ shortcode: r.shortcode, username: r.username,
    ...(r.analysis?.overview?.topic ? { topic: text(r.analysis.overview.topic, 200), script: text(r.analysis.transcript?.korean, 400) } : {}), caption: text(r.caption, 700) }))
    .filter(r => r.caption.trim() || r.topic)
  if (!input.length) return 0
  // One reel per request: in a batch the verdicts drift onto the wrong reels (seen with 30 per request, and still with 6).
  const verdicts = []
  for (let i = 0; i < input.length; i += CATEGORY_BATCH) {
    const batch = input.slice(i, i + CATEGORY_BATCH)
    const judged = await providers.json('success-reel-category', reelCategoryPrompt, { reels: batch }, [], reelCategorySchema)
    // A single reel's answer is that reel's, whatever id the model wrote back.
    verdicts.push(...(batch.length === 1 ? (judged?.reels || []).slice(0, 1).map(v => ({ ...v, shortcode: batch[0].shortcode })) : judged?.reels || []).map(withFit))
  }
  let changed = 0
  for (const row of input) {
    const verdict = verdicts.find(j => j.shortcode === row.shortcode)
    const patch = { category_checked_at: new Date(now).toISOString() }
    if (SUCCESS_REEL_CATEGORIES.includes(verdict?.category)) { patch.category = verdict.category; changed += 1 }
    // Where a reel's views came from is a question about reels; a carousel keeps no such verdict.
    if (typeof verdict?.referenceFit === 'boolean' && !carousels.has(row.shortcode)) { patch.reference_fit = verdict.referenceFit; patch.reference_fit_reason = verdict.referenceFit ? null : text(verdict.fitReason, 200) || null }
    await query(db.from('creator_success_reels').update(patch).eq('shortcode', row.shortcode))
    // Where a reel comes from is its maker's: the account review, which read the whole profile, decides it; one caption
    // only fills it when the review could not tell.
    if (['domestic', 'overseas'].includes(verdict?.region)) await query(db.from('creator_success_reels').update({ region: verdict.region }).eq('shortcode', row.shortcode).is('region', null))
    // An overseas reel is listed only from the overseas bar (a student's link joins from 500,000 before its region is
    // known); a 추천 reel stays whatever its views.
    const listed = await query(db.from('creator_success_reels').select('region,views,posted_at,visible,recommended').eq('shortcode', row.shortcode).maybeSingle())
    if (listed?.visible && listed.region === 'overseas' && !listed.recommended && !meetsBar({ views: listed.views ?? 0, postedAt: listed.posted_at }, 'overseas', now))
      await query(db.from('creator_success_reels').update({ visible: false }).eq('shortcode', row.shortcode))
  }
  return changed
}
// Listed reels whose category was set before their caption was known, most watched first.
export async function reelsNeedingCategory(db, limit = 30) {
  const rows = await query(db.from('creator_success_reels').select('shortcode,username,caption,source,analysis').eq('visible', true).neq('caption', '').is('category_checked_at', null).order('views', { ascending: false }).limit(limit * 2))
  return rows.filter(row => !String(row.source || '').startsWith('upload-')).slice(0, limit)
}

// Captions read from reel pages, for rows the reels tab left empty. Only filled captions are stored.
export function normalizeCaptions(body) {
  if (!Array.isArray(body?.captions) || body.captions.length > 200) fail('INVALID_CAPTIONS', '캡션 목록을 확인해주세요.')
  const seen = new Set()
  return body.captions.flatMap(item => {
    const caption = text(item?.caption, 2000).trim(), videoUrl = playbackUrl(item?.videoUrl), views = count(item?.views)
    if (!shortcodePostedAt(item?.shortcode) || (!caption && !videoUrl && !views) || seen.has(item.shortcode)) return []
    seen.add(item.shortcode)
    return [{ shortcode: item.shortcode, caption, videoUrl, views, likes: count(item?.likes), comments: count(item?.comments), thumbnailUrl: cdnUrl(item?.thumbnailUrl) }]
  })
}
// An analysis made while the caption was still empty described a captionless reel; it is redone once the caption lands.
export async function storeReelCaptions(db, body, redis = null, { readImage = null, now = Date.now() } = {}) {
  const captions = normalizeCaptions(body)
  const reanalyze = [], filled = []
  let saved = 0
  for (const item of captions) {
    const { shortcode, caption, videoUrl } = item
    const row = await query(db.from('creator_success_reels').select('shortcode,username,caption,analysis_status,source,views,thumbnail_path,visible,posted_at,recommended').eq('shortcode', shortcode).maybeSingle())
    if (!row) continue
    saved += 1
    if (videoUrl) await cacheVideoUrl(redis, shortcode, videoUrl, now)
    const patch = {}
    // Counts read from the reel page are the real ones; link uploads start at 0 when Bright Data had none.
    if (item.views) { patch.views = item.views; if (item.likes !== null) patch.likes = item.likes; if (item.comments !== null) patch.comments = item.comments }
    if (!row.thumbnail_path && item.thumbnailUrl && readImage) {
      const image = await readImage(item.thumbnailUrl).catch(() => null)
      const [, type, data] = String(image || '').match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/) || []
      if (type) {
        const path = `${shortcode}.${type.split('/')[1].replace('jpeg', 'jpg')}`
        const { error } = await db.storage.from(THUMBNAIL_BUCKET).upload(path, Buffer.from(data, 'base64'), { contentType: type, upsert: true })
        if (!error) patch.thumbnail_path = path
      }
    }
    if (caption && !row.caption) {
      patch.caption = caption
      if (row.analysis_status === 'ready') { patch.analysis_status = 'none'; reanalyze.push(shortcode) }
      filled.push({ shortcode, username: row.username, caption })
    }
    // A student's link that turns out to be a success reel joins the archive like a collected one.
    if (row.source === 'upload-link' && !row.visible && (patch.views ?? row.views) >= SUCCESS_REEL_MIN_VIEWS
      && Date.parse(row.posted_at) >= now - SUCCESS_REEL_MAX_AGE_DAYS * DAY && (patch.thumbnail_path || row.thumbnail_path)) patch.visible = true
    // A 추천 reel shows as soon as it has a cover, whatever its views or age.
    if (row.recommended && !row.visible && row.username !== 'recommended' && (patch.thumbnail_path || row.thumbnail_path)) patch.visible = true
    if (Object.keys(patch).length) await query(db.from('creator_success_reels').update(patch).eq('shortcode', shortcode))
  }
  return { saved, reanalyze, filled }
}
// Listed reels still missing a caption, most watched first, for the collector to read from their pages.
// Reel pages worth a visit: students' Instagram links first (their counts and cover come from the page), then
// listed reels still missing a caption or a cached video link, most watched first.
export async function reelsMissingCaptions(db, limit = 40, redis = null) {
  const links = await query(db.from('creator_success_reels').select('shortcode,views,thumbnail_path,first_collected_at').or('source.eq.upload-link,recommended.eq.true').order('first_collected_at', { ascending: false }).limit(200))
  const out = links.filter(row => !row.views || !row.thumbnail_path).map(row => row.shortcode).slice(0, limit)
  const rows = (await query(db.from('creator_success_reels').select('shortcode,source,caption').eq('visible', true).order('views', { ascending: false }).limit(400)))
    .filter(row => !String(row.source || '').startsWith('upload-'))
  for (const row of rows) {
    if (out.length >= limit) break
    const cached = row.caption && redis ? await redis.exists(`success-reel-video:${row.shortcode}`).catch(() => 1) : 0
    if (!row.caption || !cached) out.push(row.shortcode)
  }
  return out
}

const LIST_SORTS = { latest: 'posted_at', views: 'views', popular: 'analysis_requests' }
const overseasStep = value => OVERSEAS_VIEW_STEPS.includes(Number(value)) ? Number(value) : OVERSEAS_MIN_VIEWS
// Free-text search over stored fields only. Characters that carry meaning in a
// PostgREST filter (commas, parentheses, wildcards, quotes, backslashes) are dropped.
export function searchTerm(value) {
  if (typeof value !== 'string') return ''
  return value.normalize('NFC').replace(/[^\p{L}\p{N}\s._#@-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40)
}
export async function listSuccessReels(db, filters = {}, userId = null) {
  // With no sort chosen, reels that already have an analysis come first: opening one shows it at once.
  const sort = LIST_SORTS[filters.sort] ? filters.sort : 'ready'
  // 영감 찾기 shows reels and carousels on separate tabs.
  const carousel = filters.kind === 'carousel'
  const limit = 48
  const page = Math.max(0, Math.min(50, Number.parseInt(filters.page, 10) || 0))
  // A trial coupon lists only its own accounts' reels (access.js).
  const scope = await reelScopeFor(db, userId)
  const listed = (columns, options) => {
    // A 추천 link the Mac mini has never read (age-restricted, private) has no account, play count or real upload date.
    let request = db.from('creator_success_reels').select(columns, options)
      .eq('visible', true).neq('username', 'recommended').or('reference_fit.is.null,reference_fit.eq.true,recommended.eq.true')
    request = carousel ? request.eq('analysis->>kind', 'carousel') : reelsOnly(request)
    if (scope) request = request.in('username', scope)
    if (filters.recommended === '1') request = request.eq('recommended', true)
    if (SUCCESS_REEL_CATEGORIES.includes(filters.category)) request = request.eq('category', filters.category)
    if (['visible', 'hidden', 'mixed'].includes(filters.face)) request = request.eq('face_visibility', filters.face)
    if (['domestic', 'overseas'].includes(filters.region)) request = request.eq('region', filters.region)
    // The overseas list shows the overseas bar and up: 3,000,000+ unless a higher step is chosen.
    if (filters.region === 'overseas' && !carousel) request = request.gte('views', overseasStep(filters.minViews))
    return request
  }
  const COLUMNS = 'shortcode,username,views,likes,comments,posted_at,caption,caption_ko,language,region,audio,category,face_visibility,thumbnail_path,analysis_status,analysis_requests,recommended,slideCount:analysis->>slideCount'
  let request = listed(COLUMNS)
  const saves = userId ? await query(db.from('creator_reel_saves').select('shortcode').eq('user_id', userId).limit(5000)) : []
  const savedCodes = new Set(saves.map(row => row.shortcode))
  if (filters.saved === '1') {
    if (!savedCodes.size) return { lastUpdatedAt: null, reels: [], page, hasMore: false, sort, q: searchTerm(filters.q) }
  }
  // Analyses are shared, but a student only sees "분석됨" on reels they analyzed themselves.
  const mine = userId ? await query(db.from('creator_reel_user_analyses').select('shortcode').eq('user_id', userId).limit(5000)) : []
  const analyzedCodes = new Set(mine.map(row => row.shortcode))
  if (filters.analyzed === '1') {
    if (!analyzedCodes.size) return { lastUpdatedAt: null, reels: [], page, hasMore: false, sort, q: searchTerm(filters.q) }
  }
  const q = searchTerm(filters.q)
  const narrow = r => {
    if (filters.saved === '1') r = r.in('shortcode', [...savedCodes])
    if (filters.analyzed === '1') r = r.in('shortcode', [...analyzedCodes])
    return q ? r.or(['caption', 'caption_ko', 'username', 'audio'].map(field => `${field}.ilike.%${q}%`).join(',')) : r
  }
  const from = page * limit, to = from + limit - 1
  let rows
  if (carousel) {
    // A carousel shows no play count: 추천 first, then newest; 조회수순 means most liked here.
    request = narrow(request)
    if (sort === 'ready') request = request.order('recommended', { ascending: false, nullsFirst: false })
    rows = await query(request.order(sort === 'views' ? 'likes' : sort === 'popular' ? 'analysis_requests' : 'posted_at', { ascending: false, nullsFirst: false })
      .order('shortcode', { ascending: true }).range(from, to))
  } else if (sort === 'ready') {
    // Pages fill group by group, newest first within each: analysed 추천 that meet the archive bar (posted within
    // 3 months, 500,000+ plays), older analysed 추천 with 500,000+ plays, other analysed 추천, other analysed,
    // unanalysed 추천, the rest.
    const notRecommended = r => r.or('recommended.is.null,recommended.eq.false')
    const cutoff = new Date(Date.now() - SUCCESS_REEL_MAX_AGE_DAYS * 86400000).toISOString()
    const analysedRecommended = r => r.eq('analysis_status', 'ready').eq('recommended', true)
    // Before all of them, the overseas reels with 10,000,000+ plays from the last 6 months, most played first (대표님 via
    // 지영, 2026-12-19); the other groups leave those out.
    const recent = new Date(Date.now() - OVERSEAS_MAX_AGE_DAYS * 86400000).toISOString(), top = OVERSEAS_VIEW_STEPS.at(-1)
    const headline = r => r.eq('region', 'overseas').gte('views', top).gte('posted_at', recent)
    const rest = r => r.or(`region.is.null,region.neq.overseas,views.is.null,views.lt.${top},posted_at.is.null,posted_at.lt.${recent}`)
    const groups = [[headline, 'views'], ...[r => analysedRecommended(r).gte('views', SUCCESS_REEL_MIN_VIEWS).gte('posted_at', cutoff),
      r => analysedRecommended(r).gte('views', SUCCESS_REEL_MIN_VIEWS).lt('posted_at', cutoff),
      r => analysedRecommended(r).or(`views.is.null,views.lt.${SUCCESS_REEL_MIN_VIEWS}`), r => notRecommended(r.eq('analysis_status', 'ready')),
      r => r.neq('analysis_status', 'ready').eq('recommended', true), r => notRecommended(r.neq('analysis_status', 'ready'))].map(g => [r => rest(g(r)), 'posted_at'])]
    rows = []
    let offset = 0
    for (const [n, [group, order]] of groups.entries()) {
      if (rows.length >= limit) break
      const last = n === groups.length - 1
      const size = last ? Infinity : (await group(narrow(listed('shortcode', { count: 'exact', head: true })))).count || 0
      const a = Math.max(0, from - offset), b = Math.min(size - 1, to - offset)
      if (b >= a) rows.push(...await query(group(narrow(listed(COLUMNS))).order(order, { ascending: false }).order('shortcode', { ascending: true }).range(a, b)))
      offset += size
    }
  } else {
    request = narrow(request)
    if (sort === 'popular') request = request.order('analysis_requests', { ascending: false })
    rows = await query(request.order(sort === 'popular' ? 'views' : LIST_SORTS[sort], { ascending: false }).range(from, to))
  }
  const paths = rows.map(row => row.thumbnail_path).filter(Boolean)
  const signed = paths.length ? await query(db.storage.from(THUMBNAIL_BUCKET).createSignedUrls(paths, 3600)) : []
  const urls = new Map(signed.filter(item => item.signedUrl).map(item => [item.path, item.signedUrl]))
  // Shown as "업데이트 ..." on the screen: when the last daily collection finished.
  const lastRun = page === 0 ? await query(db.from('creator_reel_ingest_runs').select('finished_at')
    .order('finished_at', { ascending: false, nullsFirst: false }).limit(1)) : []
  return { lastUpdatedAt: lastRun[0]?.finished_at || null, reels: rows.map(row => ({ shortcode: row.shortcode, permalink: postUrl(row.shortcode, carousel), kind: carousel ? 'carousel' : 'reel', slideCount: carousel ? Number(row.slideCount) || null : null,
    username: row.username, views: row.views, likes: row.likes, comments: row.comments, postedAt: row.posted_at,
    caption: row.caption, captionKo: row.caption_ko, language: row.language, region: row.region, audio: row.audio,
    category: row.category, faceVisibility: row.face_visibility, thumbnailUrl: urls.get(row.thumbnail_path) || null,
    analysisStatus: analyzedCodes.has(row.shortcode) ? row.analysis_status || 'none' : 'none', analysisRequests: row.analysis_requests || 0, saved: savedCodes.has(row.shortcode), recommended: Boolean(row.recommended) })),
  page, hasMore: rows.length === limit, sort, q }
}

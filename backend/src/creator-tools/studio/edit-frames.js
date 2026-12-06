import { readFile } from 'node:fs/promises'
import { asyncHandler } from '../../lib/errors.js'
import { fail, uuid, keepRanges, projectSubtitles } from '../domain.js'
import { database, query, ownedMedia } from '../store.js'
import { editFramesEnabled } from './access.js'
import { HOOKAI_SYSTEM } from './persona.js'
import { setupCanvas } from '../frame-render.js'
import { frameById, frameLabel, applyWriting, plainText, closingKinds } from '../../../../shared/infotext/index.mjs'

// 편집 틀 글쓰기: a frame decides where the title, emphasis, cards and closing sit and how they look; 훅ai writes what
// goes there for this video. Each frame's writing rules come from the kit it was made in (edit-styles/<id>.md, built
// by tools/infotext/build.mjs): the kit's author measured real accounts for them, so they are passed on whole.
const rulesCache = new Map()
const rulesOf = name => { if (!rulesCache.has(name)) rulesCache.set(name, readFile(new URL(`./edit-styles/${name}.md`, import.meta.url), 'utf8')); return rulesCache.get(name) }

const str = { type: 'string' }, num = { type: 'number' }
const obj = properties => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties })
const arr = items => ({ type: 'array', items })
export const writingSchema = obj({
  title: obj({ top: str, main: str, tag: str, s: num, e: num, s2: num, e2: num }),
  hook: obj({ text: str, sub: str, kind: str, s: num, e: num }),
  sections: arr(obj({ s: num, e: num, t: str })),
  marks: arr(obj({ i: num, t: str, note: str })),
  cards: arr(obj({ s: num, e: num, kind: str, layout: str, big: str, text: str, need: str, left: str, right: str, label: str, status: str, theme: str })),
  cta: obj({ kind: str, keyword: str, handle: str, text: str, sub: str, s: num }),
  extras: obj({ mode: str, labels: arr(str), theme: str }),
  caption: str,
})

// closings: the kinds of closing this frame draws (closingKinds), so 훅ai does not write one that would never show.
export const writingPrompt = (frame, format, rules, closings = ['follow', 'comment', 'end']) => `지금은 수강생이 찍은 영상에 '편집 틀'을 입히는 일입니다. 틀은 화면에 놓이는 글(제목, 첫 화면 글자, 자막 강조, 카드, 마무리)의 자리와 모양을 정해 둔 것이고, 훅ai는 그 자리에 들어갈 글과 나오는 시각만 정합니다. 이번 틀은 '${frame.name} ${frameLabel(frame)}'입니다.

입력
- lines: 완성 영상의 자막. i(번호), s·e(초), t(수강생이 실제로 한 말). 이 틀의 길이에 맞게 이미 나눠져 있고, 시각도 정해져 있습니다.
- duration: 완성 영상 길이(초).
- plan: 수강생이 이 영상을 찍기 전에 만든 기획안(있을 때만). caption: 수강생이 올리려는 캡션(있을 때만). 제목·마무리·캡션이 기획과 어긋나지 않게 하는 데 씁니다.

출력
- marks: 강조하거나 보조 글자를 붙일 자막만 넣습니다. i는 lines의 번호이고, t는 그 자막의 글자를 한 글자도 바꾸지 않은 채 강조 표시([ ] { } < >)와 줄바꿈(|)만 넣은 것입니다. note는 자막 아래에 작게 붙는 보조 글자이고, 없으면 빈 문자열입니다. 글자가 달라진 t는 버려집니다.
- title, hook, sections, cards, cta, extras, caption: 아래 '계획 형식'의 같은 이름 칸입니다(extras의 mode·labels·theme은 그 칸을 쓰는 틀에서만). 쓰지 않는 칸은 빈 문자열, 빈 배열, 0으로 둡니다. cta.kind는 follow, comment, end 중 하나이거나 빈 문자열입니다.
- 모든 시각은 lines의 s·e에서 가져온 완성 영상 기준 초입니다. 끝 시각이 없는 칸(e)은 0으로 둡니다.

지킬 것
- '이 틀의 규칙'은 이 틀을 만든 사람이 실제 계정의 영상을 재서 적은 것입니다. 무엇을 어느 칸에 얼마나 쓰는지는 이 규칙이 정합니다. 다만 자막을 나누는 일과 파일·명령·화면 확인 같은 작업 절차는 이미 끝났으니 따르지 않습니다.
- 수강생이 말하지 않은 사실, 숫자, 효과, 후기는 어느 칸에도 쓰지 않습니다. 제목·첫 화면 글자·마무리는 lines와 plan 안에서만 씁니다.
- 카드에 들어갈 그림은 아직 없습니다. 영상에 나오는 카드는 숫자나 짧은 글(big·text·left·right)이 있는 카드뿐입니다. 화면 캡처나 사진이 있어야 하는 카드는 need에 어떤 장면인지만 적습니다. 그런 카드는 영상에 나오지 않고, 수강생에게 '이 순간에 이런 사진을 넣으면 좋다'는 안내로만 보입니다. 어느 카드든 말과 맞는 순간에만 둡니다.
- 마무리는 수강생의 말과 맞아야 합니다. 말에 없는 요청(댓글, 팔로우)을 화면에 만들지 않습니다. 이 틀이 화면에 그리는 마무리(cta.kind)는 ${closings.length ? closings.join(', ') : '없음'}뿐입니다. 수강생의 말이 그 가운데 어느 것과도 맞지 않으면 cta는 비워 둡니다. comment는 수강생이 말한 댓글 단어(keyword)가 있어야 하고, 계정 이름(handle)은 plan이나 caption에 적혀 있을 때만 씁니다.

# 계획 형식
${format}

# 이 틀의 규칙
${rules}`

// lines: the subtitles that are in the finished video, on its time.
export function linesFor(manifest, duration) {
  const kept = manifest.clips || keepRanges(duration, manifest.cuts || [])
  const lines = projectSubtitles(manifest.subtitles || [], kept).map((cue, i) => ({ i, id: cue.id, s: Math.round(cue.start * 100) / 100, e: Math.round(cue.end * 100) / 100, t: plainText(cue.text) }))
  return { kept, lines, length: kept.reduce((n, r) => n + r.end - r.start, 0) }
}

export async function writeFrame(providers, { frame, manifest, duration, plan = null, caption = '' }) {
  const { kept, lines, length } = linesFor(manifest, duration)
  if (!lines.length) fail('FRAME_NO_SPEECH', '자막이 없는 영상에는 훅ai가 글을 써 드릴 수 없어요. 자막을 먼저 넣어주세요.', 422)
  const [format, rules] = await Promise.all([rulesOf('_format'), rulesOf(frame.id)])
  setupCanvas()   // closingKinds asks the frame by drawing it
  const written = await providers.json('studio-edit-frame', `${HOOKAI_SYSTEM}\n\n${writingPrompt(frame, format, rules, closingKinds(frame))}`,
    { lines: lines.map(({ i, s, e, t }) => ({ i, s, e, t })), duration: Math.round(length * 100) / 100, ...(plan ? { plan } : {}), ...(caption ? { caption } : {}) }, [], writingSchema)
  // The subtitles go back without the marks an earlier frame left, then take this frame's.
  const clean = (manifest.subtitles || []).map(cue => ({ ...cue, text: plainText(cue.text) }))
  return applyWriting({ cues: clean, lines, written, clips: kept, duration })
}

// ---------- how much one student may use ----------
// 훅ai's writing is what costs: one video a day gets it (the frames themselves, the preview and the finished video
// are free). The same video may be rewritten a few times, to try another frame or ask again.
export const dailyVideos = (env = process.env) => { const n = Number(env.CREATOR_EDIT_FRAME_DAILY); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 1 }
export const rewritesPerVideo = (env = process.env) => { const n = Number(env.CREATOR_EDIT_FRAME_REWRITES); return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 5 }
const today = (now = Date.now()) => new Date(now + 9 * 3600000).toISOString().slice(0, 10)
const dayKey = (userId, now) => `edit-frame:day:${userId}:${today(now)}`
const videoKey = projectId => `edit-frame:video:${projectId}`
export async function quotaFor(redis, userId, projectId, { now = Date.now(), env = process.env } = {}) {
  const [videos, written] = await Promise.all([redis.smembers(dayKey(userId, now)).catch(() => []), redis.get(videoKey(projectId)).catch(() => 0)])
  const daily = dailyVideos(env), rewrites = rewritesPerVideo(env), opened = videos.includes(projectId)
  return { daily, usedToday: videos.length, opened, rewritesLeft: Math.max(0, rewrites - (Number(written) || 0)),
    allowed: (opened || videos.length < daily) && (Number(written) || 0) < rewrites }
}
export async function countWriting(redis, userId, projectId, now = Date.now()) {
  await redis.multi().sadd(dayKey(userId, now), projectId).expire(dayKey(userId, now), 3 * 86400).incr(videoKey(projectId)).expire(videoKey(projectId), 10 * 86400).exec().catch(() => {})
}

export function registerEditFrameRoutes(router, deps) {
  const enabled = req => { if (!editFramesEnabled(req.auth.userId)) fail('FEATURE_DISABLED', '아직 공개되지 않은 기능입니다.', 404) }
  router.get('/creator-tools/studio/media/:id/frame-quota', asyncHandler(async (req, res) => {
    enabled(req)
    const media = await ownedMedia(database(), uuid(req.params.id), req.auth.userId)
    res.set('Cache-Control', 'private, no-store').json({ quota: await quotaFor(deps().redis, req.auth.userId, media.id) })
  }))
  // 훅ai writes one frame's words for this video. The page saves its edit first and names the version, so the
  // subtitles 훅ai reads are the ones on screen; the result goes back to the page, which applies and saves it.
  router.post('/creator-tools/studio/media/:id/frame-writing', asyncHandler(async (req, res) => {
    enabled(req)
    const d = deps(), db = database(), media = await ownedMedia(db, uuid(req.params.id), req.auth.userId)
    const frame = frameById(req.body?.frame)
    if (!frame) fail('INVALID_FRAME', '편집 틀을 다시 골라주세요.')
    if (!['ready', 'completed'].includes(media.status)) fail('MEDIA_NOT_READY', '영상 분석이 끝난 뒤에 쓸 수 있어요.', 409)
    if (req.body?.revision !== media.revision) fail('EDIT_CONFLICT', '다른 화면에서 편집한 내용이 있어요. 다시 불러와주세요.', 409)
    const quota = await quotaFor(d.redis, req.auth.userId, media.id)
    if (!quota.allowed) {
      if (quota.rewritesLeft <= 0) fail('FRAME_REWRITE_LIMIT', `이 영상은 훅ai가 ${rewritesPerVideo()}번 다시 써 드렸어요. 지금 글을 직접 고쳐서 완성해 주세요.`, 429)
      fail('FRAME_DAILY_LIMIT', `훅ai의 편집 틀 글쓰기는 하루에 영상 ${quota.daily}개까지예요. 내일 다시 쓸 수 있고, 틀만 입혀서 영상을 받는 건 지금도 돼요.`, 429)
    }
    const analyzed = await query(db.from('creator_jobs').select('input').eq('user_id', req.auth.userId).eq('kind', 'media-analyze').eq('input->>projectId', media.id).order('created_at', { ascending: false }).limit(1).maybeSingle())
    const result = await writeFrame(d.makeProviders(AbortSignal.timeout(240000)), { frame, manifest: media.manifest, duration: Number(media.duration_seconds),
      plan: analyzed?.input?.plan || null, caption: analyzed?.input?.feedbackCaption || '' })
    await countWriting(d.redis, req.auth.userId, media.id)
    res.json({ frame: frame.id, ...result, quota: await quotaFor(d.redis, req.auth.userId, media.id) })
  }))
}

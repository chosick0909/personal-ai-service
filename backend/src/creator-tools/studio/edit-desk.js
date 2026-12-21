import { Router } from 'express'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import Redis from 'ioredis'
import { asyncHandler } from '../../lib/errors.js'
import { fail, uuid } from '../domain.js'
import { database, query, ownedMedia, signedDownload, BUCKET, OUTPUT_BUCKET } from '../store.js'
import { redisConnection } from '../queue.js'
import { reelMedia } from '../success-reel-analysis.js'
import { LOOKUP_PRIORITY } from '../instagram-lookup.js'
import { createProviders } from '../providers.js'
import { macEditEnabled, canRecommend } from './access.js'
import { registerThinkRoutes, markPlanner } from './plan-desk.js'

// 통째로 맡기기 on the Mac: the edit is made by Claude Code signed in with a subscription on a Mac ("the desk"), not by an
// API call here.  This server only keeps the line of work and the talk.  A student hands a video over (words, a main
// colour, reference reels, their own subtitles); a Mac claims the job, edits, uploads the result and what can be changed
// by hand (edit.json: subtitle lines, the other words on screen, graphics to switch off ...).  Changes by hand go back
// to the same Mac, which only draws again - no editor, no model.

const DAY = 86400, KEEP = 14 * DAY, STALE_MS = 15 * 60000
// 영상 여러 개 한 번에: how many videos one edit may join (the first and the ones after it).
export const MAX_CLIPS = 10
const key = id => `hookai:desk:${id}`, LINE = 'hookai:desk:line', lineOf = name => `hookai:desk:line:${name}`
const WORKERS = 'hookai:desk:workers', seenKey = name => `hookai:desk:seen:${name}`, sceneKey = id => `hookai:desk:scene:${id}`
const HEAVY = new Set(['make', 'revise'])
// Pictures sent with a change asked in words: a capture of the finished video at a moment, or a picture of the student's own.
// The page shrinks each to a JPEG; it waits here an hour for its message, then lives as long as the talk.
const shotKey = (id, shot) => `hookai:desk:shot:${id}:${shot}`, SHOT_BYTES = 500000, SHOTS = 4
const shotId = v => /^[0-9a-f]{16}$/.test(String(v || '')) ? String(v) : null
export function jpegData(raw) {
  if (typeof raw !== 'string' || raw.length > SHOT_BYTES * 1.4 || !/^[A-Za-z0-9+/]+=*$/.test(raw)) return null
  const bytes = Buffer.from(raw, 'base64')
  return bytes.length >= 200 && bytes.length <= SHOT_BYTES && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? bytes.toString('base64') : null
}
// What was asked after a result, oldest first.  An entry was once only its words.
const asked = f => typeof f === 'string' ? { text: f, shots: [], n: null } : { text: f?.text || '', shots: Array.isArray(f?.shots) ? f.shots : [], n: f?.n || null }
let redis
const sharedDatabase = database
const sharedRedis = () => { if (!redis) { redis = new Redis({ ...redisConnection(), maxRetriesPerRequest: 1 }); redis.on('error', () => {}) } return redis }
const sha = token => createHash('sha256').update(token).digest('hex')
const text = (v, max) => typeof v === 'string' ? v.normalize('NFC').replace(/\u0000/g, '').trim().slice(0, max) : ''
// What a Mac reports of the editor at work: a few short lines, each something it did ('do') or said ('say').
export const progressNotes = list => list.slice(-14).map(n => ({ t: Number.isFinite(Number(n?.t)) ? Math.round(Number(n.t)) : Date.now(), kind: n?.kind === 'say' ? 'say' : 'do', text: text(n?.text, 220) })).filter(n => n.text)
const num = (v, lo, hi, fallback) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback }
const round = v => Math.round(v * 100) / 100
export const hexColor = v => /^#[0-9a-fA-F]{6}$/.test(String(v || '')) ? String(v).toUpperCase() : null

async function load(r, id) { try { const raw = await r.get(key(id)); const s = raw ? JSON.parse(raw) : null; return s?.messages ? s : { messages: [], run: null, ask: null, result: null } } catch { return { messages: [], run: null, ask: null, result: null } } }
const save = (r, id, s) => r.set(key(id), JSON.stringify({ ...s, messages: s.messages.slice(-60) }), 'EX', KEEP)
const active = run => run && (run.status === 'queued' || run.status === 'running')
const lost = (run, now = Date.now()) => run?.status === 'running' && now - (run.beat || 0) > STALE_MS

// ---------- what the student may change by hand ----------
// The editor wrote edit.json; the page sends back the same shape.  Only what a hand may change is taken from the page:
// the lines, each text's words (never past its room), each graphic's on/off, the colour, the subtitle's size and height,
// the cover's second.  Labels, room and the rest stay as the editor left them.
export function mergeEdit(old, incoming, seconds) {
  const inc = incoming && typeof incoming === 'object' ? incoming : {}
  const cues = (Array.isArray(inc.cues) ? inc.cues : old.cues || []).slice(0, 400).map((c, i) => {
    const s = round(num(c?.s, 0, seconds, 0)), e = round(num(c?.e, s + 0.1, seconds + 2, s + 1.5))
    return { id: text(c?.id, 24) || `h${i + 1}`, s, e, text: text(c?.text, 200) }
  }).filter(c => c.text).sort((a, b) => a.s - b.s)
  const said = new Map((Array.isArray(inc.texts) ? inc.texts : []).map(t => [String(t?.id), t?.text]))
  const texts = (old.texts || []).map(t => said.has(t.id) ? { ...t, text: text(said.get(t.id), Math.max(1, Number(t.max) || 40)) } : t)
  const flips = new Map((Array.isArray(inc.parts) ? inc.parts : []).map(p => [String(p?.id), p?.on !== false]))
  const parts = (old.parts || []).map(p => flips.has(p.id) ? { ...p, on: flips.get(p.id) } : p)
  return { ...old, cues, texts, parts, color: hexColor(inc.color) || old.color,
    subtitle: { ...(old.subtitle || {}), scale: round(num(inc.subtitle?.scale, 0.6, 1.6, old.subtitle?.scale ?? 1)), y: Math.round(num(inc.subtitle?.y, 200, 1600, old.subtitle?.y ?? 1290)) },
    cover: inc.cover === undefined ? old.cover : round(num(inc.cover, 0, seconds, old.cover ?? 0)) }
}
// Kept stretches of the original, as the page sends them after a sentence is taken out or put back.
export function cleanSpans(list, seconds) {
  const out = (Array.isArray(list) ? list : []).slice(0, 600).filter(p => Number.isFinite(Number(p?.[0])) && Number.isFinite(Number(p?.[1]))).map(p => [round(num(p?.[0], 0, seconds, 0)), round(num(p?.[1], 0, seconds, 0))]).filter(([a, b]) => b - a >= 0.1).sort((x, y) => x[0] - y[0])
  const joined = []
  for (const [a, b] of out) { if (joined.length && a <= joined.at(-1)[1]) joined.at(-1)[1] = Math.max(joined.at(-1)[1], b); else joined.push([a, b]) }
  return joined
}
// How the Mac cuts (pads around speech, the fade at the end ...): numbers and switches the editor chose, kept so another Mac cuts the same way.
const cutOptions = (raw, old = {}) => raw && typeof raw === 'object' && !Array.isArray(raw)
  ? Object.fromEntries(Object.entries(raw).filter(([k, v]) => /^[a-z]{2,12}$/.test(k) && k !== 'spans' && (typeof v === 'boolean' || Number.isFinite(v) || /^[a-z]{1,12}$/.test(v))).slice(0, 12)) : old
// Subtitles the student brings: plain lines, or an .srt with times.
export function givenSubtitles(raw) {
  const body = text(raw, 20000); if (!body) return null
  return { kind: /\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->/.test(body) ? 'srt' : 'txt', text: body }
}

// How big the subtitle's letters are drawn at 100% (stage pixels, 1080 wide), read from the scene the editor made: the
// page shows a new size and height over the video before it is drawn again.  null when the scene says it another way.
export const subtitleBase = scene => { const m = /fontSize\s*=\s*([\d.]+)\s*\*\s*EDIT\.subtitle\.scale/.exec(String(scene || '')), n = m ? Number(m[1]) : NaN; return n >= 20 && n <= 240 ? n : null }
async function publicState(db, r, s, mediaId, now = Date.now()) {
  const run = lost(s.run, now) ? { ...s.run, status: 'failed', error: '편집이 중간에 끊겼어요. 다시 맡겨 주세요.' } : s.run
  let ahead = 0
  if (run?.status === 'queued') { const line = await r.lrange(run.worker && !HEAVY.has(run.kind) ? lineOf(run.worker) : LINE, 0, -1).catch(() => []); const at = line.lastIndexOf(mediaId); ahead = at < 0 ? 0 : line.length - 1 - at }
  const res = s.result, sign = (p, download) => p ? query(db.storage.from(OUTPUT_BUCKET).createSignedUrl(p, 6 * 3600, download ? { download } : undefined)).then(v => v.signedUrl).catch(() => null) : null
  return { messages: s.messages.map(({ role, text: t, at, shots }) => ({ role, text: t, at, ...(shots?.length ? { shots } : {}) })),
    run: run ? { id: run.id, kind: run.kind, status: run.status, step: run.step || '', error: run.error || '', ahead, ...(run.status === 'running' && run.notes?.length ? { notes: run.notes } : {}) } : null,
    // Videos joined after this one into one edit (영상 여러 개 한 번에), in order.
    ...(s.clips?.length ? { joined: s.clips.length } : {}),
    ask: s.ask ? { color: s.ask.color || null, refs: (s.ask.refs || []).map(({ id, title }) => ({ id, title })), subtitles: Boolean(s.ask.subtitles) } : null,
    result: res ? { n: res.n, videoUrl: await sign(res.videoPath), downloadUrl: await sign(res.videoPath, 'edited.mp4'), seconds: res.seconds, edit: res.edit, spans: res.spans, clips: res.clips || [], lines: res.lines || [], caption: res.caption || '', subtitleBase: res.subtitleBase || null,
      versions: (res.versions || []).map(({ n, why, at }) => ({ n, why, at })) } : null }
}

const referenceUrl = async (r, ref, db = database()) => ref.path ? signedDownload(db, ref.path, BUCKET)
  : (await reelMedia({ providers: createProviders({ db, redis: r, job: { id: null, user_id: null }, signal: AbortSignal.timeout(120000) }), redis: r, lookupPriority: LOOKUP_PRIORITY.student }, ref.id)).url
const anyOnline = async r => { for (const raw of Object.values(await r.hgetall(WORKERS).catch(() => ({})))) if (await r.exists(seenKey(JSON.parse(raw).name)).catch(() => 0)) return true; return false }

async function enqueue(r, mediaId, s, run) {
  s.run = { id: randomUUID(), status: 'queued', step: '', beat: Date.now(), ...run }
  await save(r, mediaId, s)
  // A change by hand goes to the Mac that holds this video's working files; a new edit goes to whichever Mac is free.
  const own = !HEAVY.has(run.kind) && s.worker && await r.exists(seenKey(s.worker)).catch(() => 0)
  await r.lpush(own ? lineOf(s.worker) : LINE, mediaId)
}

export function registerEditDeskRoutes(router, deps) {
  const enabled = req => { if (!macEditEnabled(req.auth.userId)) fail('FEATURE_DISABLED', '아직 공개되지 않은 기능입니다.', 404) }
  const open = async req => { enabled(req); const d = deps(), media = await ownedMedia(d.db, uuid(req.params.id), req.auth.userId); return { db: d.db, media, r: d.redis } }
  const ready = async (media, r) => {
    if (!(await anyOnline(r))) fail('DESK_OFFLINE', '편집을 맡는 컴퓨터가 지금 꺼져 있어요. 잠시 뒤 다시 맡겨 주세요.', 503)
    if (Date.parse(media.original_expires_at) <= Date.now() || !media.original_path) fail('MEDIA_EXPIRED', '원본 보관 기간이 지나 편집할 수 없어요. 영상을 다시 올려주세요.', 410)
  }
  // A video is handed over as it was uploaded: 훅ai's own check of it (the older editor's first step) is not needed,
  // only the file itself.  One that was never checked is looked up in storage, so a half-sent upload is not handed over.
  const analysed = media => ['ready', 'completed'].includes(media.status)
  const uploaded = async (db, media) => analysed(media) || Boolean(await query(db.storage.from(BUCKET).createSignedUrl(media.original_path, 60)).then(v => v?.signedUrl, () => null))

  router.get('/creator-tools/studio/media/:id/desk', asyncHandler(async (req, res) => {
    const { db, media, r } = await open(req)
    const state = await publicState(db, r, await load(r, media.id), media.id)
    // (An edit finished before the size was kept: read it from the scene when the page opens.)
    if (req.query.source === '1' && state.result && !state.result.subtitleBase) state.result.subtitleBase = subtitleBase(await r.get(sceneKey(media.id)).catch(() => null))
    // ?source=1 (the page asks once, on opening): the uploaded video itself, to play before there is an edit of it.
    if (req.query.source === '1' && !state.result && media.original_path && Date.parse(media.original_expires_at) > Date.now())
      state.sourceUrl = await query(db.storage.from(BUCKET).createSignedUrl(media.original_path, 6 * 3600)).then(v => v?.signedUrl || null, () => null)
    res.set('Cache-Control', 'private, no-store').json(state)
  }))

  // The videos this account uploaded lately and where each stands, for the list on the page (newest first).
  router.get('/creator-tools/studio/edit-desk/videos', asyncHandler(async (req, res) => {
    enabled(req); const d = deps()
    const rows = await query(d.db.from('creator_media_projects').select('id,original_name,created_at,original_expires_at').eq('user_id', req.auth.userId).order('created_at', { ascending: false }).limit(20))
    const videos = []
    for (const m of rows || []) {
      const s = await load(d.redis, m.id), live = Date.parse(m.original_expires_at) > Date.now()
      if (!s.messages.length && !live) continue      // never handed over and gone: nothing to open
      if (s.partOf) continue                           // a later clip of a video handed over with others: it opens as that video
      const run = s.run && lost(s.run) ? null : s.run
      videos.push({ id: m.id, name: m.original_name, createdAt: m.created_at, n: s.result?.n || 0, ...(s.clips?.length ? { joined: s.clips.length } : {}),
        state: run && ['queued', 'running'].includes(run.status) ? 'working' : s.result ? 'done' : run?.status === 'failed' ? 'failed' : 'new' })
    }
    res.set('Cache-Control', 'private, no-store').json({ videos })
  }))

  // 영상 여러 개 한 번에: the videos uploaded after this one, in order, to be joined into one before it is edited.
  // Set once, before the video is handed over; each later clip then opens as this video.  { ids: [media id, ...] }
  router.post('/creator-tools/studio/media/:id/desk/clips', asyncHandler(async (req, res) => {
    const { db, media, r } = await open(req)
    const s = await load(r, media.id)
    if (s.result || s.messages.length || s.partOf) fail('DESK_CLIPS', '이미 맡긴 영상에는 영상을 더 붙일 수 없어요.', 409)
    const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(v => uuid(v)))].filter(id => id !== media.id)
    if (!ids.length || ids.length > MAX_CLIPS - 1) fail('DESK_CLIPS', `영상은 한 번에 ${MAX_CLIPS}개까지 맡길 수 있어요.`)
    for (const id of ids) {
      const clip = await ownedMedia(db, id, req.auth.userId)
      if (!clip.original_path || Date.parse(clip.original_expires_at) <= Date.now()) fail('MEDIA_EXPIRED', '원본 보관 기간이 지난 영상이 있어요. 영상을 다시 올려주세요.', 410)
      const part = await load(r, id)
      if (part.messages.length || part.result || part.clips?.length || (part.partOf && part.partOf !== media.id)) fail('DESK_CLIPS', '이미 맡긴 영상은 다른 영상에 붙일 수 없어요.', 409)
      await save(r, id, { ...part, partOf: media.id })
    }
    s.clips = ids
    await save(r, media.id, s)
    res.json(await publicState(db, r, s, media.id))
  }))

  // Hand the video over (first time) or ask for a change in words (after a result).
  router.post('/creator-tools/studio/media/:id/desk', asyncHandler(async (req, res) => {
    const { db, media, r } = await open(req); await ready(media, r)
    if (!(await uploaded(db, media))) fail('MEDIA_NOT_READY', '영상이 아직 다 올라오지 않았어요. 올리기가 끝난 뒤에 맡겨 주세요.', 409)
    const s = await load(r, media.id), first = !s.result
    if (first) for (const id of s.clips || []) {
      const clip = await ownedMedia(db, id, req.auth.userId)
      if (!clip.original_path || Date.parse(clip.original_expires_at) <= Date.now()) fail('MEDIA_EXPIRED', '원본 보관 기간이 지난 영상이 있어요. 영상을 다시 올려주세요.', 410)
      if (!(await uploaded(db, clip))) fail('MEDIA_NOT_READY', '영상이 아직 다 올라오지 않았어요. 올리기가 끝난 뒤에 맡겨 주세요.', 409)
    }
    if (active(s.run) && !lost(s.run)) fail('DESK_BUSY', '훅ai가 아직 편집하는 중이에요. 끝난 뒤에 말씀해 주세요.', 409)
    const words = text(req.body?.message, 1000), retry = first && Boolean(s.ask) && req.body?.retry === true      // a first try that failed is handed over again as it was
    if (!first && !words) fail('INVALID_INPUT', '고칠 곳을 말로 알려 주세요.')
    if (s.messages.filter(m => m.role === 'user' && Date.now() - m.at < DAY * 1000).length >= 30) fail('DESK_DAILY_LIMIT', '이 영상은 오늘 훅ai에게 30번 말씀하셨어요. 내일 이어서 맡길 수 있어요.', 429)
    if (first && !retry) {
      const subtitles = givenSubtitles(req.body?.subtitles)
      if (analysed(media) && !(media.manifest?.words || []).length && !subtitles) fail('DESK_NO_WORDS', '말소리가 없는 영상이에요. 넣을 자막을 함께 적어 주세요.', 422)
      // Reference reels: from 내 레퍼런스 (a link is added there first, by the page).  The video address is read now; it lasts hours.
      const picked = [...new Set((Array.isArray(req.body?.references) ? req.body.references : []).map(v => text(v, 40)).filter(Boolean))].slice(0, 2)
      const mine = picked.length ? await query(db.from('creator_reel_user_analyses').select('shortcode').eq('user_id', req.auth.userId).in('shortcode', picked)) : []
      const refs = []
      for (const { shortcode } of mine) {
        const reel = await query(db.from('creator_success_reels').select('shortcode,username,title,analysis,source,source_path').eq('shortcode', shortcode).maybeSingle())
        if (!reel || reel.analysis?.kind === 'carousel' || reel.source === 'upload-text') fail('DESK_REFERENCE', '영상이 있는 레퍼런스만 편집 레퍼런스로 쓸 수 있어요.', 422)
        const stored = ['upload-video', 'upload-youtube'].includes(reel.source) ? reel.source_path : null
        // An Instagram reel's video address is read now, so a reel that cannot be read is known before the wait; it is read again when a Mac takes the job.
        if (!stored) await referenceUrl(r, { id: shortcode }, db).catch(() => fail('DESK_REFERENCE', '레퍼런스 영상을 불러오지 못했어요. 잠시 뒤 다시 맡기거나 다른 영상을 골라 주세요.', 422))
        refs.push({ id: shortcode, title: reel.title || `@${reel.username}`, ...(stored ? { path: stored } : {}) })
      }
      s.ask = { request: words, color: hexColor(req.body?.color), refs, subtitles }; s.feedback = []
    }
    // Pictures sent along (already put up one by one): only those of this video that are still waiting are taken.
    const shots = []
    if (!first) for (const raw of (Array.isArray(req.body?.shots) ? req.body.shots : []).slice(0, SHOTS)) {
      const id = shotId(raw?.id), data = id ? await r.get(shotKey(media.id, id)) : null
      if (!data) fail('DESK_SHOT', '첨부한 이미지를 찾지 못했어요. 다시 첨부해 주세요.', 422)
      await r.set(shotKey(media.id, id), data, 'EX', KEEP)
      shots.push({ id, t: raw?.t === null || raw?.t === undefined ? null : round(num(raw.t, 0, 3600, 0)) })
    }
    if (!first) s.feedback = [...(s.feedback || []), { text: words, shots, n: s.result.n }].slice(-30)
    if (!retry) s.messages.push({ role: 'user', text: words || '이 영상을 통째로 맡길게요.', at: Date.now(), ...(shots.length ? { shots } : {}) })
    await enqueue(r, media.id, s, { kind: first ? 'make' : 'revise', userId: req.auth.userId })
    res.status(202).json(await publicState(db, r, s, media.id))
  }))

  // A picture to send with the next message: a capture of the finished video, or the student's own.  { data: JPEG in base64 }
  router.post('/creator-tools/studio/media/:id/desk/shots', asyncHandler(async (req, res) => {
    const { media, r } = await open(req), s = await load(r, media.id)
    if (!s.result) fail('DESK_NO_RESULT', '아직 편집된 영상이 없어요.', 409)
    const data = jpegData(req.body?.data); if (!data) fail('INVALID_INPUT', '이 이미지는 첨부할 수 없어요. 다른 이미지로 해 주세요.')
    const id = randomBytes(8).toString('hex')
    await r.set(shotKey(media.id, id), data, 'EX', 3600)
    res.status(201).json({ id })
  }))
  router.get('/creator-tools/studio/media/:id/desk/shots/:shot', asyncHandler(async (req, res) => {
    const { media, r } = await open(req), id = shotId(req.params.shot), data = id ? await r.get(shotKey(media.id, id)) : null
    if (!data) fail('NOT_FOUND', '이미지를 찾지 못했어요.', 404)
    res.set('Cache-Control', 'private, max-age=3600').json({ data })
  }))

  // A change by hand: lines, words, graphics on/off, colour, subtitle size/height, cover, sentences in or out, caption.
  router.post('/creator-tools/studio/media/:id/desk/edit', asyncHandler(async (req, res) => {
    const { db, media, r } = await open(req); await ready(media, r)
    const s = await load(r, media.id)
    if (!s.result) fail('DESK_NO_RESULT', '아직 편집된 영상이 없어요.', 409)
    if (active(s.run) && !lost(s.run)) fail('DESK_BUSY', '지금 영상을 만들고 있어요. 끝난 뒤에 고쳐 주세요.', 409)
    if (Number(req.body?.n) !== s.result.n) fail('EDIT_CONFLICT', '다른 화면에서 고친 내용이 있어요. 다시 불러와주세요.', 409)
    const seconds = Number(media.duration_seconds) || 600
    const edit = mergeEdit(s.result.edit, req.body?.edit, seconds), spans = req.body?.spans === undefined ? s.result.spans : cleanSpans(req.body.spans, seconds)
    if (!spans.length) fail('INVALID_INPUT', '남길 문장이 하나는 있어야 해요.')
    const caption = req.body?.caption === undefined ? s.result.caption : text(req.body.caption, 2200)
    const drawn = JSON.stringify([{ ...edit, cover: 0 }, spans]) !== JSON.stringify([{ ...s.result.edit, cover: 0 }, s.result.spans])
    if (!drawn) { s.result = { ...s.result, edit, caption }; await save(r, media.id, s) }      // the caption and the cover's second need no drawing
    else { s.pending = { edit, spans, caption }; await enqueue(r, media.id, s, { kind: 'redo', userId: req.auth.userId }) }
    res.status(drawn ? 202 : 200).json(await publicState(db, r, s, media.id))
  }))

  router.post('/creator-tools/studio/media/:id/desk/back', asyncHandler(async (req, res) => {
    const { db, media, r } = await open(req); await ready(media, r)
    const s = await load(r, media.id), n = Number(req.body?.n)
    if (!s.result?.versions?.some(v => v.n === n)) fail('DESK_NO_VERSION', '그 편집본을 찾지 못했어요.', 404)
    if (active(s.run) && !lost(s.run)) fail('DESK_BUSY', '지금 영상을 만들고 있어요. 끝난 뒤에 되돌려 주세요.', 409)
    s.pending = { back: n }
    await enqueue(r, media.id, s, { kind: 'back', userId: req.auth.userId })
    res.status(202).json(await publicState(db, r, s, media.id))
  }))

  // A Mac is connected with a code made here once (only its SHA-256 is kept).  The code goes into the Mac by hand.
  const owner = req => { if (!canRecommend(req.auth.userId)) fail('FEATURE_DISABLED', '아직 공개되지 않은 기능입니다.', 404) }
  router.get('/creator-tools/studio/edit-desk/workers', asyncHandler(async (req, res) => {
    owner(req); const r = deps().redis, all = await r.hgetall(WORKERS)
    const list = await Promise.all(Object.values(all).map(async raw => { const w = JSON.parse(raw); return { name: w.name, at: w.at, online: Boolean(await r.exists(seenKey(w.name))) } }))
    res.set('Cache-Control', 'private, no-store').json({ workers: list.sort((a, b) => a.name.localeCompare(b.name)), waiting: await r.llen(LINE) })
  }))
  router.post('/creator-tools/studio/edit-desk/workers', asyncHandler(async (req, res) => {
    owner(req); const r = deps().redis, name = text(req.body?.name, 30).replace(/[^\w가-힣-]/g, '')
    if (!name) fail('INVALID_INPUT', '맥의 이름을 적어 주세요. (예: mini-1)')
    const all = await r.hgetall(WORKERS)
    for (const [hash, raw] of Object.entries(all)) if (JSON.parse(raw).name === name) await r.hdel(WORKERS, hash)      // a new code replaces the old one
    const token = randomBytes(32).toString('base64url')
    await r.hset(WORKERS, sha(token), JSON.stringify({ name, at: Date.now(), by: req.auth.userId }))
    res.set('Cache-Control', 'private, no-store').status(201).json({ name, code: token })
  }))
  router.delete('/creator-tools/studio/edit-desk/workers/:name', asyncHandler(async (req, res) => {
    owner(req); const r = deps().redis, all = await r.hgetall(WORKERS)
    for (const [hash, raw] of Object.entries(all)) if (JSON.parse(raw).name === req.params.name) await r.hdel(WORKERS, hash)
    res.status(204).end()
  }))
}

// ---------- the Mac's side: mounted before user sign-in, each request carries the Mac's own code ----------
export function createEditDeskWorkerRouter({ sleep = ms => new Promise(done => setTimeout(done, ms)), redis: givenRedis, db: givenDb } = {}) {
  const router = Router(), shared = () => givenRedis || sharedRedis(), database = () => givenDb || sharedDatabase()
  router.use(asyncHandler(async (req, _res, next) => {
    const token = /^Bearer (\S{32,200})$/.exec(req.headers.authorization || '')?.[1]
    const raw = token ? await shared().hget(WORKERS, sha(token)) : null
    if (!raw) fail('UNAUTHORIZED', '맥 인증에 실패했습니다.', 401)
    req.worker = JSON.parse(raw).name
    await shared().set(seenKey(req.worker), String(Date.now()), 'EX', 90)
    next()
  }))
  // 기획 on the Mac shares the Macs and their codes (plan-desk.js).
  registerThinkRoutes(router, { shared, sleep })
  // The job in hand, checked on every report: a Mac may only report the run it claimed.
  const mine = async req => {
    const r = shared(), id = uuid(req.params.id), s = await load(r, id)
    if (s.run?.id !== req.body?.runId || s.run.worker !== req.worker || !active(s.run)) fail('DESK_NOT_YOURS', '이 작업은 이 맥의 것이 아닙니다.', 409)
    return { r, id, s }
  }

  // Asks for work.  free = how many more new edits this Mac can take; changes by hand for its own videos always come first.
  router.post('/claim', asyncHandler(async (req, res) => {
    const r = shared(), db = database(), free = Number(req.body?.free) > 0
    if (req.body?.plans === true) await markPlanner(r, req.worker)      // this Mac writes plans too (plan-desk.js)
    for (let tries = 0; tries < 20; tries++) {
      const id = await r.rpop(lineOf(req.worker)) || (free ? await r.rpop(LINE) : null)
      if (!id) { await sleep(1000); continue }
      const s = await load(r, id)
      if (s.run?.status !== 'queued') continue
      const media = await query(db.from('creator_media_projects').select('id,user_id,original_path,original_name,duration_seconds,original_expires_at').eq('id', id).maybeSingle())
      if (!media?.original_path || Date.parse(media.original_expires_at) <= Date.now()) { s.run = { ...s.run, status: 'failed', error: '원본 보관 기간이 지나 편집할 수 없어요. 영상을 다시 올려주세요.' }; await save(r, id, s); continue }
      const references = []
      if (s.run.kind === 'make') for (const [i, f] of (s.ask?.refs || []).entries()) { const url = await referenceUrl(r, f, db).catch(() => null); if (url) references.push({ file: `ref${i + 1}.mp4`, url }) }
      if (s.run.kind === 'make' && references.length < (s.ask?.refs || []).length) { s.run = { ...s.run, status: 'failed', error: '레퍼런스 영상을 불러오지 못했어요. 잠시 뒤 다시 맡기거나 다른 영상을 골라 주세요.' }; await save(r, id, s); continue }
      // The clips joined after this video: each is read at once, and a job whose clip is gone fails here rather than on the Mac.
      const moreSources = []
      for (const clipId of s.clips || []) {
        const clip = await query(db.from('creator_media_projects').select('original_path,original_expires_at').eq('id', clipId).maybeSingle())
        const url = clip?.original_path && Date.parse(clip.original_expires_at) > Date.now() ? await signedDownload(db, clip.original_path, BUCKET).catch(() => null) : null
        if (url) moreSources.push(url)
      }
      if (moreSources.length < (s.clips || []).length) { s.run = { ...s.run, status: 'failed', error: '함께 올린 영상의 원본 보관 기간이 지나 편집할 수 없어요. 영상을 다시 올려주세요.' }; await save(r, id, s); continue }
      s.run = { ...s.run, status: 'running', worker: req.worker, step: '영상을 받는 중', beat: Date.now() }; s.worker = req.worker
      await save(r, id, s)
      return res.json({ job: { id, runId: s.run.id, kind: s.run.kind, seconds: Number(media.duration_seconds) || null, sourceUrl: await signedDownload(db, media.original_path, BUCKET),
        request: s.ask?.request || '', feedback: s.run.kind === 'revise' ? (s.feedback || []).map(asked) : [], color: s.ask?.color || null,
        references, subtitles: s.ask?.subtitles || null, ...(moreSources.length ? { moreSources } : {}),
        // What the Mac needs to rebuild the working files if it no longer has them (another Mac made the edit, or they were cleared).
        state: s.result ? { n: s.result.n, edit: s.result.edit, spans: s.result.spans, cut: s.result.cut || {}, scene: await r.get(sceneKey(id)).catch(() => null) } : null,
        pending: s.pending || null } })
    }
    res.json({ job: null })
  }))

  // A picture that came with a change asked in words (the job names them; the Mac asks for the ones it does not have).
  router.post('/jobs/:id/shot', asyncHandler(async (req, res) => {
    const { r, id } = await mine(req), shot = shotId(req.body?.shot), data = shot ? await r.get(shotKey(id, shot)) : null
    if (!data) fail('NOT_FOUND', '이미지를 찾지 못했습니다.', 404)
    res.json({ data })
  }))

  router.post('/jobs/:id/step', asyncHandler(async (req, res) => {
    const { r, id, s } = await mine(req)
    // notes: what the editor is doing and saying as it works, shown to the person waiting (the newest few).
    const notes = Array.isArray(req.body?.notes) ? progressNotes(req.body.notes) : s.run.notes
    s.run = { ...s.run, step: text(req.body?.step, 60) || s.run.step, beat: Date.now(), ...(notes?.length ? { notes } : {}) }
    await save(r, id, s); res.status(204).end()
  }))

  // Where to put the finished video: the Mac uploads it straight to storage, and it is cleared with the other exports.
  router.post('/jobs/:id/upload', asyncHandler(async (req, res) => {
    const { s, id } = await mine(req), db = database(), path = `${s.run.userId}/${id}/desk-${Date.now()}-${randomBytes(4).toString('hex')}.mp4`
    await query(db.from('creator_media_artifacts').upsert({ path, bucket: OUTPUT_BUCKET, project_id: id, expires_at: new Date(Date.now() + KEEP * 1000).toISOString() }))
    const up = await query(db.storage.from(OUTPUT_BUCKET).createSignedUploadUrl(path))
    res.json({ path, url: up.signedUrl })
  }))

  router.post('/jobs/:id/done', asyncHandler(async (req, res) => {
    const { r, id, s } = await mine(req), b = req.body || {}, mineOnly = p => typeof p === 'string' && p.startsWith(`${s.run.userId}/${id}/desk-`) && !p.includes('..') ? p : null
    const videoPath = mineOnly(b.videoPath); if (!videoPath) fail('INVALID_INPUT', '완성 영상의 자리가 올바르지 않습니다.')
    const versions = (Array.isArray(b.versions) ? b.versions : []).slice(-30).map(v => ({ n: Number(v?.n), why: text(v?.why, 40), at: text(v?.at, 40) })).filter(v => Number.isInteger(v.n))
    const reply = text(b.reply, 1500)
    s.result = { n: Number(b.n) || (s.result?.n || 0) + 1, videoPath, seconds: round(num(b.seconds, 0, 3600, 0)),
      edit: b.edit && typeof b.edit === 'object' ? b.edit : s.result?.edit || {}, spans: cleanSpans(b.spans, 36000), cut: cutOptions(b.cut, s.result?.cut), caption: b.caption === undefined ? s.pending?.caption ?? s.result?.caption ?? '' : text(b.caption, 2200),
      clips: Array.isArray(b.clips) ? b.clips.slice(0, 600).map(c => ({ a: round(num(c?.a, 0, 36000, 0)), b: round(num(c?.b, 0, 36000, 0)), at: round(num(c?.at, 0, 36000, 0)) })) : s.result?.clips || [],
      lines: Array.isArray(b.lines) ? b.lines.slice(0, 600).map(l => ({ a: round(num(l?.a, 0, 36000, 0)), b: round(num(l?.b, 0, 36000, 0)), text: text(l?.text, 500) })) : s.result?.lines || [], versions,
      subtitleBase: typeof b.scene === 'string' ? subtitleBase(b.scene) : s.result?.subtitleBase || null }
    if (typeof b.scene === 'string' && b.scene.length < 400000) await r.set(sceneKey(id), b.scene, 'EX', KEEP)
    if (HEAVY.has(s.run.kind) && reply) s.messages.push({ role: 'assistant', text: reply, at: Date.now() })
    s.run = { id: s.run.id, kind: s.run.kind, status: 'done', worker: req.worker, beat: Date.now() }; s.pending = null
    await save(r, id, s); res.status(204).end()
  }))

  router.post('/jobs/:id/fail', asyncHandler(async (req, res) => {
    const { r, id, s } = await mine(req)
    s.run = { id: s.run.id, kind: s.run.kind, status: 'failed', worker: req.worker, beat: Date.now(), error: HEAVY.has(s.run.kind) ? '훅ai가 편집을 끝내지 못했어요. 잠시 뒤 다시 맡겨 주세요.' : '영상을 다시 만들지 못했어요. 잠시 뒤 다시 해 주세요.', detail: text(req.body?.error, 500) }
    s.pending = null
    await save(r, id, s); res.status(204).end()
  }))
  return router
}

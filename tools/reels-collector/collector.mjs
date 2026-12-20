#!/usr/bin/env node
// HookAI success-reels collector for the client's Mac mini.
// Uses its own Chrome data folder, separate from every personal Chrome profile.
// Read-only on Instagram: it only opens pages and asks the read-only requests Instagram's own page makes. It never
// follows, likes, comments or downloads Instagram videos. A YouTube link a student adds is downloaded for analysis.
import { chromium } from 'playwright-core'
import { mkdir, writeFile, readFile, appendFile, rm } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { homedir } from 'node:os'
import { join } from 'node:path'

const HOME = join(homedir(), 'hookai-collector')
const PROFILE = join(HOME, 'chrome-profile')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const pause = (min, max) => sleep(min + Math.random() * (max - min))
const BLOCKED = /\/(challenge|checkpoint|accounts\/suspended|accounts\/login)/

async function openBrowser() {
  await mkdir(PROFILE, { recursive: true })
  return chromium.launchPersistentContext(PROFILE, {
    channel: 'chrome', headless: false, chromiumSandbox: true, locale: 'ko-KR', viewport: { width: 1280, height: 900 },
  })
}
const loggedIn = async context => (await context.cookies('https://www.instagram.com'))
  .some(cookie => cookie.name === 'sessionid' && cookie.value)

async function login() {
  const context = await openBrowser()
  const page = context.pages()[0] || await context.newPage()
  await page.goto('https://www.instagram.com/accounts/login/')
  console.log('열린 Chrome 창에서 인스타 수집 계정으로 로그인하세요. 로그인이 확인되면 창이 자동으로 닫힙니다. (최대 10분)')
  for (let i = 0; i < 120; i += 1) {
    if (await loggedIn(context)) {
      console.log('✅ 로그인 확인됨')
      await sleep(3000)
      await context.close()
      return
    }
    await sleep(5000)
  }
  console.log('❌ 10분 안에 로그인이 확인되지 않았습니다. 다시 실행해주세요.')
  await context.close()
  process.exitCode = 1
}

// Fields we need for the archive. The probe reports where each one appears.
const FIELDS = new Set(['play_count', 'ig_play_count', 'view_count', 'video_view_count', 'video_play_count',
  'taken_at', 'taken_at_timestamp', 'like_count', 'comment_count', 'code', 'shortcode', 'image_versions2',
  'display_url', 'thumbnail_src', 'music_info', 'original_sound_info', 'follower_count', 'edge_followed_by',
  'biography', 'external_url', 'is_private', 'category_name', 'product_type', 'media_type', 'carousel_media', 'carousel_media_count',
  'edge_sidecar_to_children'])
function scan(value, found, path = '', depth = 0) {
  if (depth > 10 || value === null || typeof value !== 'object') return
  if (Array.isArray(value)) { value.slice(0, 3).forEach(item => scan(item, found, `${path}[]`, depth + 1)); return }
  for (const [key, child] of Object.entries(value)) {
    if (FIELDS.has(key) && !found[key]) found[key] = `${path}.${key}`
    scan(child, found, `${path}.${key}`, depth + 1)
  }
}
function viralCount(value, depth = 0) {
  if (depth > 10 || value === null || typeof value !== 'object') return 0
  if (Array.isArray(value)) return value.reduce((sum, item) => sum + viralCount(item, depth + 1), 0)
  const views = Math.max(...['play_count', 'ig_play_count', 'video_view_count', 'view_count']
    .map(key => Number.isFinite(value[key]) ? value[key] : 0))
  const own = (value.code || value.shortcode) && views >= 500000 ? 1 : 0
  return own + Object.values(value).reduce((sum, child) => sum + viralCount(child, depth + 1), 0)
}

// Instagram GraphQL bodies may be prefixed or streamed as several JSON documents.
function parseBodies(text) {
  const clean = text.replace(/^for \(;;\);/, '').trim()
  try { return [JSON.parse(clean)] } catch { /* Try line-delimited documents. */ }
  return clean.split('\n').flatMap(line => { try { return [JSON.parse(line)] } catch { return [] } })
}
function summarize(body) {
  const found = {}
  scan(body, found)
  const roots = body?.data && typeof body.data === 'object' ? Object.keys(body.data).slice(0, 3) : []
  return { found, roots, viral: viralCount(body) }
}

async function probe(keyword, account) {
  const context = await openBrowser()
  const page = context.pages()[0] || await context.newPage()
  let step = 'home'
  const report = []
  const add = (source, name, body) => {
    const { found, roots, viral } = summarize(body)
    if (Object.keys(found).length) report.push({ step, source, name, roots, viral, fields: Object.keys(found), sample: found })
  }
  page.on('response', async response => {
    const url = response.url()
    if (!/^https:\/\/www\.instagram\.com\/(api\/|graphql)/.test(url)) return
    try {
      const request = response.request()
      const form = new URLSearchParams(request.postData() || '')
      const name = form.get('fb_api_req_friendly_name') || url.split('?')[0].replace('https://www.instagram.com', '')
      for (const body of parseBodies(await response.text())) add('xhr', name, body)
    } catch { /* Body unavailable. */ }
  })
  // Data embedded in the first HTML response never appears as a separate request.
  const inline = async () => {
    const texts = await page.$$eval('script[type="application/json"]', nodes => nodes.map(node => node.textContent || ''))
    for (const text of texts) if (/view_count|play_count|taken_at/.test(text)) for (const body of parseBodies(text)) add('html', 'inline-json', body)
  }
  // The same JSON endpoints Instagram's own web page uses, called from the logged-in page.
  const api = async (name, path, init = {}) => {
    step = name
    const result = await page.evaluate(async ({ path, init }) => {
      const csrf = document.cookie.match(/csrftoken=([^;]+)/)?.[1] || ''
      const response = await fetch(path, { credentials: 'include', ...init,
        headers: { 'x-ig-app-id': '936619743392459', 'x-csrftoken': csrf, 'x-requested-with': 'XMLHttpRequest', ...(init.headers || {}) } })
      return { status: response.status, text: await response.text() }
    }, { path, init })
    if (result.status !== 200) { report.push({ step, error: `HTTP ${result.status}` }); return null }
    const body = parseBodies(result.text)[0]
    if (body) add('api', path.split('?')[0], body)
    return body
  }
  const visit = async (name, url) => {
    step = name
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await pause(6000, 9000)
    if (BLOCKED.test(page.url())) throw new Error(`인스타가 확인 화면으로 보냈습니다: ${page.url()}`)
    await inline()
    for (let i = 0; i < 3; i += 1) { await page.mouse.wheel(0, 2000); await pause(3000, 5000) }
  }
  try {
    await visit('home', 'https://www.instagram.com/')
    if (!(await loggedIn(context))) throw new Error('로그인이 안 돼 있습니다. 먼저 login을 실행하세요.')
    await visit('keyword', `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(keyword)}`)
    await visit('reels-tab', `https://www.instagram.com/${account}/reels/`)
    const profile = await api('api-profile', `/api/v1/users/web_profile_info/?username=${encodeURIComponent(account)}`)
    const userId = profile?.data?.user?.id
    await pause(3000, 5000)
    if (userId) await api('api-clips', '/api/v1/clips/user/', { method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `target_user_id=${userId}&page_size=12&include_feed_video=true` })
    await pause(3000, 5000)
    await api('api-search', `/api/v1/fbsearch/web/top_serp/?enable_metadata=true&query=${encodeURIComponent(keyword)}`)
  } catch (error) {
    report.push({ step, error: error.message })
    console.log(`⚠️ ${error.message}`)
  }
  await context.close()
  await writeFile(join(HOME, 'probe-report.json'), JSON.stringify(report, null, 2))
  console.log('===== HookAI 탐색 결과 v2 (이 아래를 전부 복사해서 보내주세요) =====')
  for (const item of report) {
    if (item.error) { console.log(`[${item.step}] 오류: ${item.error}`); continue }
    console.log(`[${item.step}] ${item.source} ${item.name} | ${item.roots.join(',')} | 50만+ ${item.viral}개 | ${item.fields.join(' ')}`)
  }
  console.log(`===== 끝 (응답 ${report.length}개) =====`)
}

// ---------- Instagram lookups for the server ----------
// The server no longer pays a data service to read a reel: it queues the link, and this Mac reads the reel page in
// its own tab and reports back. Lookups come first: while one runs, the daily collection waits at its next pause.
let lookupBusy = false
const collectPause = async (min, max) => { await pause(min, max); while (lookupBusy) await sleep(1000) }

// When Instagram stops showing reels to this account (logged out, or a temporary limit after many page loads), every
// reel looks deleted. That is reported as blocked, not as a dead link, and lookups rest for a while instead of
// hammering Instagram. Dead links also look like misses, so after 5 misses in a row the last reel that was read is
// opened again: if it still reads, the misses were truly dead links; if not, Instagram is limiting us → 30 minutes of rest.
let misses = 0, restUntil = 0, lastGood = null
// HTTP 429 is Instagram's request limit for this account. Every further page load extends it, so the daily
// collection and the lookups both stop opening pages for an hour, and a student's lookup is answered at once.
const LIMITED = /ERR_HTTP_RESPONSE_CODE_FAILURE|status 429/
const limited = async where => {
  misses = 0; restUntil = Date.now() + 60 * 60000
  await log(`⚠️ 인스타가 요청을 거절했습니다(HTTP 429 요청 제한, ${where}). 1시간 동안 인스타 페이지를 열지 않습니다. 이 창을 닫지 말고 그대로 두세요.`)
}
// A lookup only needs the reel's video file, account and counts, which the media info endpoint Instagram's own page
// uses returns in one short request (about 0.4s instead of about 9s for opening the reel page). It is asked from
// one Instagram tab kept open on a page that loads nothing else; the reel page is opened only when it has no answer.
let infoTab = null
// What a lookup can answer with: a reel's video file, or a carousel's slide images.
const readable = item => Boolean(item?.videoUrl || item?.slides?.length)
async function askInfo(context, shortcode) {
  if (!infoTab || infoTab.isClosed() || !/^https:\/\/www\.instagram\.com\//.test(infoTab.url())) {
    await infoTab?.close().catch(() => {})
    infoTab = await context.newPage()
    const response = await infoTab.goto('https://www.instagram.com/robots.txt', { waitUntil: 'domcontentloaded', timeout: 45000 })
    if (response?.status() === 429) throw new Error('status 429')
  }
  const { status, text } = await infoTab.evaluate(async id => {
    const csrf = document.cookie.match(/csrftoken=([^;]+)/)?.[1] || ''
    const response = await fetch(`/api/v1/media/${id}/info/`, { credentials: 'include', headers: { 'x-ig-app-id': '936619743392459', 'x-csrftoken': csrf, 'x-requested-with': 'XMLHttpRequest' } })
    return { status: response.status, text: await response.text() }
  }, mediaId(shortcode.slice(0, 11)))
  if (status === 429) throw new Error('status 429')
  if (status === 401 || status === 403 || /login_required|checkpoint_required|challenge_required/.test(text)) return { blocked: true }
  if (status !== 200) return {}
  const media = new Map()
  parseBodies(text).forEach(body => collectMedia(body, media))
  const item = media.get(shortcode) || media.get(shortcode.slice(0, 11))
  return readable(item) ? { item } : {}
}

async function openReel(context, shortcode, url) {
  const page = await context.newPage()
  const bodies = []
  page.on('response', async response => {
    if (!/^https:\/\/www\.instagram\.com\/(api\/|graphql)/.test(response.url())) return
    try { bodies.push(...parseBodies(await response.text())) } catch { /* Body unavailable. */ }
  })
  const found = () => { const media = new Map(); bodies.forEach(body => collectMedia(body, media)); return media.get(shortcode) }
  try {
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 })
    if (response?.status() === 429) throw new Error('status 429')
    await pause(3000, 5000)
    if (BLOCKED.test(page.url())) return { blocked: true }
    const inline = await page.$$eval('script[type="application/json"]', nodes => nodes.map(node => node.textContent || '')).catch(() => [])
    for (const text of inline) if (/"code"/.test(text)) bodies.push(...parseBodies(text))
    for (let i = 0; i < 3 && !readable(found()); i += 1) await pause(2000, 3000)
    // A single reel page carries likes but not plays, and some reel pages never list the video file at all;
    // the media info endpoint Instagram's own page uses has both, so it is asked whenever either is missing.
    if (!readable(found()) || (found().videoUrl && !found().views)) {
      const info = await page.evaluate(async id => {
        const csrf = document.cookie.match(/csrftoken=([^;]+)/)?.[1] || ''
        const response = await fetch(`/api/v1/media/${id}/info/`, { credentials: 'include', headers: { 'x-ig-app-id': '936619743392459', 'x-csrftoken': csrf, 'x-requested-with': 'XMLHttpRequest' } })
        return response.ok ? response.text() : null
      }, mediaId(shortcode)).catch(() => null)
      if (info) bodies.push(...parseBodies(info))
    }
    const item = found()
    if (readable(item)) return { item }
    return { gone: await page.getByText(/사용할 수 없|isn.t available|not available/i).count().catch(() => 0) > 0 }
  } finally { await page.close().catch(() => {}) }
}

async function readLookup(context, lookup) {
  if (!(await loggedIn(context))) { await log('⚠️ 수집 전용 크롬의 인스타 로그인이 풀렸습니다. login을 다시 실행해주세요.'); return { error: 'LOOKUP_BLOCKED' } }
  if (Date.now() < restUntil) { await log(`조회 ${lookup.shortcode}: 요청 제한으로 쉬는 중 (${new Date(restUntil).toLocaleTimeString('ko-KR')}까지)`); return { error: 'LOOKUP_BLOCKED' } }
  try {
    // The short request failing for any reason but Instagram's request limit falls back to opening the page.
    const asked = await askInfo(context, lookup.shortcode).catch(error => { if (LIMITED.test(String(error?.message))) throw error; infoTab = null; return {} })
    if (asked.blocked) return { error: 'LOOKUP_BLOCKED' }
    const read = asked.item ? asked : await openReel(context, lookup.shortcode, lookup.url)
    if (read.blocked) return { error: 'LOOKUP_BLOCKED' }
    const item = read.item
    if (!item) {
      if (++misses >= 5) {
        misses = 0
        await pause(3000, 5000)
        const check = lastGood ? await openReel(context, lastGood.shortcode, lastGood.url).catch(() => ({})) : {}
        if (!check.item) {
          restUntil = Date.now() + 30 * 60000
          await log('⚠️ 릴스를 연속 5번 못 읽었고, 전에 읽었던 릴스도 지금은 안 읽힙니다. 인스타가 잠시 막은 것 같아 30분 쉽니다.')
          return { error: 'LOOKUP_BLOCKED' }
        }
        await log('연속 5번 못 읽었지만 전에 읽었던 릴스는 정상이라, 링크 자체가 사라진 것으로 보고 계속 조회합니다.')
      }
      return { error: read.gone ? 'LINK_DELETED' : 'LINK_UNAVAILABLE' }
    }
    misses = 0
    lastGood = { shortcode: lookup.shortcode, url: lookup.url }
    return { result: { videoUrl: item.videoUrl, slides: item.videoUrl ? [] : item.slides, thumbnailUrl: item.thumbnailUrl, caption: item.caption, username: item.owner,
      views: item.views, likes: item.likes, comments: item.comments, postedAt: postedAt(item.code)?.toISOString() || null } }
  } catch (error) {
    const message = String(error?.message || error)
    await log(`조회 ${lookup.shortcode} 오류: ${message.split('\n')[0]}`)
    // Instagram refusing the reel page itself (an HTTP error instead of the page) is its request limit: rest at once.
    if (LIMITED.test(message)) { await limited('조회'); return { error: 'LOOKUP_BLOCKED' } }
    // A page that cannot even be opened means the browser itself is in trouble, not the link.
    if (/newPage|Target page, context or browser has been closed/.test(message)) return { error: 'LOOKUP_BLOCKED' }
    return { error: 'LINK_UNAVAILABLE' }
  }
}

// ---------- YouTube links for the server ----------
// YouTube needs no login and no Chrome: yt-dlp downloads the video and the file itself is sent to the server
// (YouTube refuses many server connections, but not this home connection). Only videos up to 3 minutes.
const YOUTUBE_MAX_SECONDS = 180
const run = promisify(execFile)
// launchd starts this with a bare PATH; yt-dlp and ffmpeg come from Homebrew.
const TOOL_PATH = `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH || '/usr/bin:/bin'}`
const ytdlp = (args, timeout) => run('yt-dlp', ['--ignore-config', '--no-playlist', '--no-warnings', '--socket-timeout', '20', ...args],
  { timeout, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024, env: { ...process.env, PATH: TOOL_PATH } })
const youtubeError = message => /private video|members-only|sign in to confirm your age|age-restricted/i.test(message) ? 'LINK_PRIVATE'
  : /video unavailable|is unavailable|has been removed|no longer available|does not exist|terminated/i.test(message) ? 'LINK_DELETED' : 'LINK_UNAVAILABLE'
async function readYoutube(config, lookup) {
  const file = join(HOME, `youtube-${lookup.shortcode}.mp4`)
  try {
    const info = JSON.parse((await ytdlp(['--skip-download', '--dump-single-json', '--', lookup.url], 60000)).stdout)
    if (info.is_live || !(info.duration > 0)) return { error: 'LINK_UNAVAILABLE' }
    if (info.duration > YOUTUBE_MAX_SECONDS) return { error: 'VIDEO_TOO_LONG' }
    await rm(file, { force: true })
    // Up to 720p is enough to read on-screen subtitles; video and sound are joined into one mp4 by ffmpeg.
    await ytdlp(['-f', 'bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720][ext=mp4]/bv*[height<=720]+ba/b', '--merge-output-format', 'mp4',
      '--max-filesize', '110M', '-o', file, '--', lookup.url], 240000)
    const response = await fetch(`${config.server}/api/creator-ingest/lookups/${lookup.id}/video`, { method: 'POST',
      headers: { authorization: `Bearer ${config.token}`, 'content-type': 'video/mp4' }, body: await readFile(file), signal: AbortSignal.timeout(180000) })
    if (!response.ok) throw new Error(`영상 전송 실패: 서버 ${response.status}`)
    const day = /^\d{8}$/.test(info.upload_date || '') ? `${info.upload_date.slice(0, 4)}-${info.upload_date.slice(4, 6)}-${info.upload_date.slice(6)}T00:00:00Z` : null
    return { result: { title: info.title, caption: info.description, channel: info.channel || info.uploader, duration: info.duration,
      views: info.view_count, likes: info.like_count, comments: info.comment_count, postedAt: info.timestamp ? new Date(info.timestamp * 1000).toISOString() : day,
      thumbnailUrl: info.thumbnail } }
  } catch (error) {
    const message = String(error?.stderr || error?.message || error)
    await log(`유튜브 ${lookup.shortcode} 오류: ${message.split('\n').filter(Boolean).pop()?.slice(0, 200)}`)
    if (error?.code === 'ENOENT') { await log('⚠️ yt-dlp가 설치돼 있지 않습니다. 터미널에서 brew install yt-dlp ffmpeg 를 실행해주세요.'); return { error: 'LINK_UNAVAILABLE' } }
    return { error: youtubeError(message) }
  } finally { await rm(file, { force: true }) }
}

// Answers every queued lookup, most urgent first, until the queue is empty.
async function serveLookups(config, context) {
  for (;;) {
    let lookup = null
    try { lookup = (await api(config, 'POST', '/lookups/claim')).lookup } catch (error) { await log(`조회 요청 확인 실패: ${error.message}`); return }
    if (!lookup) return
    lookupBusy = true
    try {
      const outcome = lookup.shortcode.startsWith('yt_') ? await readYoutube(config, lookup) : await readLookup(context, lookup)
      await api(config, 'POST', `/lookups/${lookup.id}`, outcome).catch(error => log(`조회 결과 전송 실패: ${error.message}`))
      await log(`조회 ${lookup.shortcode}: ${outcome.error || '완료'}`)
    } finally { lookupBusy = false }
    // A student is waiting on their own lookup, so those go quickly (one short request, about one a second at most);
    // 추천 links and the study are read slowly (Instagram limits an account that asks too much in a short time).
    if (lookup.priority > 0 && !lookup.shortcode.startsWith('yt_')) await pause(30000, 45000); else await pause(600, 1200)
  }
}

// Always on (launchd keeps it running): answers lookups every few seconds and runs the daily collection
// once a day after 03:30, sharing one Chrome window.
const LAST_COLLECT = () => join(HOME, 'last-collect.txt')
async function serve() {
  const config = await loadConfig()
  if (!config?.server) throw new Error('config.json이 없습니다. 설치 안내를 확인하세요.')
  const context = await openBrowser()
  // If the Chrome window is closed, every lookup after it would fail; launchd starts the collector again with a new window.
  context.on('close', () => { void log('수집 전용 크롬 창이 닫혀 수집기를 다시 시작합니다').finally(() => process.exit(1)) })
  // The overseas collector (Mac Studio) only collects; students' links are read by the Mac mini.
  if (config.role === 'overseas') await log('해외 수집 전용으로 시작')
  else {
    await log('인스타 조회 대기 시작')
    ;(async () => { for (;;) { await serveLookups(config, context); await sleep(1500) } })()
  }
  for (;;) {
    const now = new Date(), day = now.toLocaleDateString('sv-SE')
    const last = await readFile(LAST_COLLECT(), 'utf8').catch(() => '')
    // The day is recorded when the collection starts: a restart must not run the whole collection again the same
    // day, because repeated runs are what push Instagram into its request limit.
    if (last.trim() !== day && now.getHours() * 60 + now.getMinutes() >= 3 * 60 + 30) {
      await writeFile(LAST_COLLECT(), day)
      await collectUntilDone(false, [], context).catch(error => log(`수집 오류: ${error.message}`))
    }
    await sleep(60000)
  }
}

// ---------- Daily collection ----------
const MIN_VIEWS = 500000
// Same as SUCCESS_REEL_MAX_FOLLOWERS on the server.
const MAX_FOLLOWERS = 5000000
const HANGUL = /[\uAC00-\uD7A3]/
const MAX_AGE_DAYS = 90
// Overseas reels count from 3,000,000 plays within 6 months (2026-12-19); the server keeps each reel by its account's region.
const OVERSEAS_MIN_VIEWS = 3000000
const OVERSEAS_MAX_AGE_DAYS = 180
// The overseas collector keeps only the overseas bar; the server applies the same bar to what it sends (role).
const overseasHit = reel => reel.views >= OVERSEAS_MIN_VIEWS && (postedAt(reel.shortcode)?.getTime() || 0) >= Date.now() - OVERSEAS_MAX_AGE_DAYS * 86400000
const hitOf = reel => { const at = postedAt(reel.shortcode)?.getTime() || 0
  return (reel.views >= MIN_VIEWS && at >= Date.now() - MAX_AGE_DAYS * 86400000) || (reel.views >= OVERSEAS_MIN_VIEWS && at >= Date.now() - OVERSEAS_MAX_AGE_DAYS * 86400000) }
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
// Instagram media ids embed the upload time, so no extra page is opened for dates.
function postedAt(code) {
  if (!/^[A-Za-z0-9_-]{5,40}$/.test(code || '')) return null
  const id = [...code].reduce((value, char) => value * 64n + BigInt(ALPHABET.indexOf(char)), 0n)
  return new Date(Number(id >> 23n) + 1314220021721)
}
// The numeric media id is the shortcode read as base-64 digits.
const mediaId = code => [...code].reduce((value, char) => value * 64n + BigInt(ALPHABET.indexOf(char)), 0n).toString()
const num = value => Number.isSafeInteger(value) && value >= 0 ? value : null
// The widest image Instagram lists for one media item, up to 1440px: the text on a carousel slide has to stay readable.
const largestImage = item => {
  const candidates = (item?.image_versions2?.candidates || []).filter(c => typeof c?.url === 'string')
  const fitting = candidates.filter(c => (c.width || 0) <= 1440)
  return [...(fitting.length ? fitting : candidates)].sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url || (typeof item?.display_url === 'string' ? item.display_url : null)
}
// A carousel's slides in order (a video slide gives its cover image); a single photo post is a carousel of one.
function slidesOf(value) {
  const children = Array.isArray(value.carousel_media) ? value.carousel_media
    : Array.isArray(value.edge_sidecar_to_children?.edges) ? value.edge_sidecar_to_children.edges.map(edge => edge?.node) : null
  if (children) return children.map(largestImage).filter(Boolean).slice(0, 20)
  const photo = value.media_type === 1 && !Array.isArray(value.video_versions) && value.product_type !== 'clips'
  return photo ? [largestImage(value)].filter(Boolean) : []
}
// Walk any captured Instagram JSON and merge every media object by its shortcode.
function collectMedia(value, media, depth = 0) {
  if (depth > 14 || value === null || typeof value !== 'object') return
  if (Array.isArray(value)) { value.forEach(item => collectMedia(item, media, depth + 1)); return }
  if (typeof value.code === 'string' && (value.image_versions2 || value.carousel_media || value.play_count !== undefined || value.view_count !== undefined)) {
    const previous = media.get(value.code) || {}
    const slides = slidesOf(value)
    const owner = value.user?.username || value.owner?.username || previous.owner
    const candidates = value.image_versions2?.candidates || []
    const thumb = [...candidates].sort((a, b) => (a.width || 0) - (b.width || 0)).find(c => (c.width || 0) >= 300) || candidates.at(-1)
    const music = value.clips_metadata?.music_info?.music_asset_info
    const sound = value.clips_metadata?.original_sound_info
    media.set(value.code, {
      code: value.code, owner,
      views: Math.max(num(value.play_count) || 0, num(value.ig_play_count) || 0, num(value.view_count) || 0, previous.views || 0) || null,
      likes: num(value.like_count) ?? previous.likes ?? null, comments: num(value.comment_count) ?? previous.comments ?? null,
      caption: (typeof value.caption?.text === 'string' ? value.caption.text : previous.caption) || '',
      audio: (music ? `${music.display_artist || ''} · ${music.title || ''}`.replace(/^ · | · $/g, '') : sound?.original_audio_title) || previous.audio || null,
      thumbnailUrl: thumb?.url || previous.thumbnailUrl || null,
      // The reel page lists playable CDN files; the largest one serves the hover preview and the analysis download.
      videoUrl: [...(Array.isArray(value.video_versions) ? value.video_versions : [])].sort((a, b) => (b.width || 0) - (a.width || 0)).find(v => typeof v.url === 'string')?.url || previous.videoUrl || null,
      clip: value.product_type === 'clips' || value.media_type === 2 || previous.clip || false,
      slides: slides.length ? slides : previous.slides || [],
    })
  }
  for (const child of Object.values(value)) collectMedia(child, media, depth + 1)
}
function findProfile(value, username, depth = 0) {
  if (depth > 14 || value === null || typeof value !== 'object') return null
  if (!Array.isArray(value) && value.username === username && ('follower_count' in value || 'biography' in value)) return value
  for (const child of Object.values(value)) { const found = findProfile(child, username, depth + 1); if (found) return found }
  return null
}

// Accounts Instagram suggests next to an approved creator ("비슷한 계정") are the
// richest source of new candidates, so they are queued for the following days.
function findSuggested(value, found = new Set(), inside = false, depth = 0) {
  if (depth > 14 || value === null || typeof value !== 'object') return found
  if (inside && !Array.isArray(value) && typeof value.username === 'string') found.add(value.username.toLowerCase())
  for (const [key, child] of Object.entries(value)) findSuggested(child, found, inside || /chaining|suggested/i.test(key), depth + 1)
  return found
}
const QUEUE = () => join(HOME, 'queue.json')
async function loadQueue() {
  try { const rows = JSON.parse(await readFile(QUEUE(), 'utf8')); return Array.isArray(rows) ? rows : [] } catch { return [] }
}
// The queue keeps 1,500 accounts; when it is full, every category keeps its share instead of the oldest pushes winning.
async function saveQueue(rows) {
  const lanes = new Map()
  for (const row of rows) { const c = row.category || null; if (!lanes.has(c)) lanes.set(c, []); lanes.get(c).push(row) }
  const kept = []
  for (let i = 0; kept.length < 1500 && [...lanes.values()].some(l => i < l.length); i += 1) for (const l of lanes.values()) if (l[i] && kept.length < 1500) kept.push(l[i])
  await writeFile(QUEUE(), JSON.stringify(kept))
}

async function loadConfig() {
  try { return JSON.parse(await readFile(join(HOME, 'config.json'), 'utf8')) } catch { return null }
}
async function api(config, method, path, body) {
  const response = await fetch(`${config.server}/api/creator-ingest${path}`, { method,
    headers: { authorization: `Bearer ${config.token}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(180000) })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(`서버 ${response.status}: ${data?.error?.message || data?.message || ''}`)
  return data
}
async function log(line) {
  const stamp = new Date().toISOString()
  console.log(line)
  await mkdir(join(HOME, 'logs'), { recursive: true })
  await appendFile(join(HOME, 'logs', `${stamp.slice(0, 10)}.log`), `${stamp} ${line}\n`)
}

async function collect(dry, dryKeywords, shared = null) {
  const config = dry ? null : await loadConfig()
  if (!dry && !config?.server) throw new Error('config.json이 없습니다. 설치 안내를 확인하세요.')
  const plan = dry
    ? { keywords: (dryKeywords.length ? dryKeywords : ['피부관리', 'skincare routine']).map(keyword => ({ keyword, region: /[가-힣]/.test(keyword) ? 'domestic' : 'overseas' })), maxAccounts: 5, skipAccounts: [] }
    : await api(config, 'GET', `/success-reels/plan${config.role === 'overseas' ? '?role=overseas' : ''}`)
  const run = dry ? null : await api(config, 'POST', '/success-reels/runs')
  const stats = { keywords: 0, accounts: 0, qualified: 0, saved: 0, eligible: 0, errors: 0, captions: 0, noProfile: 0, domestic: 0, role: plan.role || 'all' }
  const overseasOnly = plan.role === 'overseas'
  const skip = new Set(plan.skipAccounts)
  const context = shared || await openBrowser()
  const page = context.pages()[0] || await context.newPage()
  let bodies = []
  page.on('response', async response => {
    if (!/^https:\/\/www\.instagram\.com\/(api\/|graphql)/.test(response.url())) return
    try { bodies.push(...parseBodies(await response.text())) } catch { /* Body unavailable. */ }
  })
  // keepScrolling() decides after each scroll whether older pages are still worth loading.
  const visit = async (url, scrolls, keepScrolling = () => true) => {
    bodies = []
    if (Date.now() < restUntil) throw Object.assign(new Error('요청 제한으로 쉬는 중이라 수집을 멈춥니다'), { blocked: true })
    const response = await page.goto(url, { waitUntil: 'domcontentloaded' }).catch(async error => {
      if (LIMITED.test(String(error?.message))) { await limited('수집'); throw Object.assign(error, { blocked: true }) }
      throw error
    })
    if (response?.status() === 429) { await limited('수집'); throw Object.assign(new Error('status 429'), { blocked: true }) }
    await collectPause(6000, 9000)
    if (BLOCKED.test(page.url())) throw Object.assign(new Error(`인스타 확인 화면: ${page.url()}`), { blocked: true })
    const inline = await page.$$eval('script[type="application/json"]', nodes => nodes.map(node => node.textContent || '')).catch(() => [])
    for (const text of inline) if (/"code"/.test(text)) bodies.push(...parseBodies(text))
    for (let i = 0; i < scrolls && keepScrolling(bodies); i += 1) { await page.mouse.wheel(0, 2200); await collectPause(3000, 5000) }
    return bodies
  }
  const cutoff = new Date(Date.now() - OVERSEAS_MAX_AGE_DAYS * 86400000)
  // Keep loading a reels tab until the oldest reel seen is older than 6 months (the overseas window).
  const reachesCutoff = captured => {
    const media = new Map()
    captured.forEach(body => collectMedia(body, media))
    const dates = [...media.keys()].map(postedAt).filter(Boolean)
    return !dates.length || Math.min(...dates) >= cutoff.getTime()
  }
  // The reels tab lists play counts without captions; the reel's own page carries the caption.
  const readReel = async code => {
    const media = new Map()
    for (const body of await visit(`https://www.instagram.com/reel/${code}/`, 0)) collectMedia(body, media)
    const item = media.get(code)
    return { caption: item?.caption || '', videoUrl: item?.videoUrl || null, views: item?.views || null, likes: item?.likes ?? null, comments: item?.comments ?? null, thumbnailUrl: item?.thumbnailUrl || null }
  }
  const queue = dry ? [] : await loadQueue()
  const queued = new Set(queue.map(row => row.username))
  let fatal = null
  try {
    await visit('https://www.instagram.com/', 0)
    if (!(await loggedIn(context))) throw Object.assign(new Error('수집 전용 크롬의 인스타 로그인이 풀렸습니다. login을 다시 실행하세요.'), { blocked: true })
    // 0) Reels stored earlier without a caption get one from their pages before new accounts are visited.
    const missing = dry ? [] : (plan.missingCaptions || []).slice(0, 40)
    if (missing.length) {
      const captions = []
      for (const code of missing) {
        try { const read = await readReel(code); if (read.caption || read.videoUrl || read.views) captions.push({ shortcode: code, ...read }) } catch (error) { if (error.blocked) throw error }
        await collectPause(5000, 9000)
      }
      const result = captions.length ? await api(config, 'POST', '/success-reels/captions', { captions }) : { saved: 0 }
      stats.captions = result.saved || 0
      await log(`캡션·영상 주소 보충: ${missing.length}개 확인, ${stats.captions}개 저장`)
    }
    // 1) Keyword searches find candidate accounts; views are verified on each reels tab.
    // Order: weekly revisits of approved accounts, then queued suggestions, then keyword finds.
    const candidates = new Map()
    for (const username of plan.recheckAccounts || []) candidates.set(username, '재방문')
    const addQueue = () => { for (const row of queue) if (!skip.has(row.username) && !candidates.has(row.username)) candidates.set(row.username, row.source) }
    // The overseas collector first visits accounts whose reel in the search results already meets the overseas bar;
    // suggested accounts (for a new Instagram login these start with Instagram's own) come after them.
    if (!overseasOnly) addQueue()
    // Keyword finds are interleaved one account per keyword, so every category gets
    // reels-tab visits even when the daily account limit is smaller than the finds.
    const perKeyword = []
    for (const { keyword, region, category } of plan.keywords) {
      const media = new Map()
      for (const body of await visit(`https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(keyword)}`, 3)) collectMedia(body, media)
      stats.keywords += 1
      // The overseas collector skips owners whose posts in the results are written in Korean: English keywords
      // also find Korean creators, and their reels are the Mac mini's to collect.
      const korean = new Set(overseasOnly ? [...media.values()].filter(item => HANGUL.test(item.caption || '')).map(item => item.owner?.toLowerCase()) : [])
      const owners = [...new Set([...media.values()].sort((a, b) => (b.views || 0) - (a.views || 0))
        .map(item => item.owner?.toLowerCase()).filter(owner => owner && !skip.has(owner) && !korean.has(owner)))]
      const proven = new Set([...media.values()].filter(item => item.views >= OVERSEAS_MIN_VIEWS
        && (postedAt(item.code)?.getTime() || 0) >= Date.now() - OVERSEAS_MAX_AGE_DAYS * 86400000).map(item => item.owner?.toLowerCase()))
      perKeyword.push({ category, source: `${region === 'overseas' ? '해외' : '국내'} 키워드:${keyword}`, owners, proven: owners.filter(owner => proven.has(owner)) })
      await log(`키워드 "${keyword}": 후보 계정 ${owners.length}개${overseasOnly ? `, 그중 300만+ 영상이 보인 계정 ${perKeyword.at(-1).proven.length}개` : ''}`)
      await collectPause(8000, 15000)
    }
    const interleave = pick => {
      for (let i = 0; perKeyword.some(k => i < pick(k).length); i += 1) {
        for (const k of perKeyword) { const owner = pick(k)[i]; if (owner && !candidates.has(owner)) candidates.set(owner, k.source) }
      }
    }
    if (overseasOnly) {
      // Suggested accounts follow the account that suggested them (a mukbang account suggests mukbang accounts), so every
      // category takes turns, and inside one its keyword finds and its accounts' suggestions alternate.
      const lanes = new Map(), lane = c => { if (!lanes.has(c)) lanes.set(c, { first: [], found: [], suggested: [] }); return lanes.get(c) }
      for (const k of perKeyword) { lane(k.category).first.push(...k.proven.map(o => [o, k.source])); lane(k.category).found.push(...k.owners.map(o => [o, k.source])) }
      for (const row of queue) if (!skip.has(row.username)) lane(row.category || null).suggested.push([row.username, row.source])
      const turns = [...lanes.values()].map(({ first, found, suggested }) => [...first,
        ...Array.from({ length: Math.max(found.length, suggested.length) }, (_, i) => [found[i], suggested[i]]).flat().filter(Boolean)])
      for (let i = 0; turns.some(t => i < t.length); i += 1) for (const t of turns) { const [owner, source] = t[i] || []; if (owner && !candidates.has(owner)) candidates.set(owner, source) }
    } else interleave(k => k.owners)
    // 2) Each account's reels tab gives play counts, likes, comments and thumbnails.
    for (const [username, source] of [...candidates].slice(0, plan.maxAccounts)) {
      try {
        const captured = await visit(`https://www.instagram.com/${username}/reels/`, 8, reachesCutoff)
        const suggested = new Set()
        captured.forEach(body => findSuggested(body, suggested))
        suggested.delete(username)
        const media = new Map()
        let profile = null
        for (const body of captured) { collectMedia(body, media); profile ||= findProfile(body, username) }
        if (!profile || profile.is_private) {
          stats.noProfile += 1
          // What the page held, for the first few: a page that stopped giving profiles (2026-12-15~) must be seen to be fixed.
          const hint = stats.noProfile <= 3 ? ` [주소 ${page.url().replace(/\?.*$/, '')}, 받은 응답 ${captured.length}개, 릴스 ${media.size}개, 아이디 보임 ${captured.some(b => JSON.stringify(b).includes(`"${username}"`))}]` : ''
          await log(`@${username}: ${profile ? '비공개' : '프로필 없음'}, 건너뜀${hint}`); continue }
        const reels = [...media.values()].filter(item => (!item.owner || item.owner.toLowerCase() === username) && item.clip && item.views)
          .slice(0, 120).map(({ code, views, likes, comments, caption, audio, thumbnailUrl, videoUrl }) => ({ shortcode: code, views, likes, comments, caption, audio, thumbnailUrl, videoUrl }))
        // A Korean name, bio or mostly Korean captions mark a domestic account, which the overseas collector leaves.
        if (overseasOnly && (HANGUL.test(`${profile.full_name || ''} ${profile.biography || ''}`)
          || reels.filter(r => HANGUL.test(r.caption || '')).length * 2 > reels.length)) {
          stats.domestic += 1
          await log(`@${username}: 한국 계정, 해외 수집에서 건너뜀`)
          queue.splice(0, queue.length, ...queue.filter(row => row.username !== username))
          await collectPause(8000, 15000)
          continue
        }
        const hits = reels.filter(overseasOnly ? overseasHit : hitOf)
        const bar = overseasOnly ? '300만+·6개월' : '50만+'
        // The server turns down celebrity-size accounts before reading any reel, so their reel pages are not opened.
        const followers = num(profile.follower_count) ?? num(profile.edge_followed_by?.count)
        for (const hit of followers >= MAX_FOLLOWERS ? [] : hits) {
          if (hit.caption && hit.videoUrl) continue
          try { const read = await readReel(hit.shortcode); hit.caption = hit.caption || read.caption; hit.videoUrl = hit.videoUrl || read.videoUrl } catch (error) { if (error.blocked) throw error }
          await collectPause(4000, 7000)
        }
        stats.accounts += 1
        stats.qualified += hits.length
        const account = { username, fullName: profile.full_name || '', biography: profile.biography || '',
          followers: num(profile.follower_count) ?? num(profile.edge_followed_by?.count), externalUrl: profile.external_url || null,
          isPrivate: profile.is_private === true, isVerified: profile.is_verified === true, categoryName: profile.category_name || '' }
        if (dry) {
          const huge = account.followers >= MAX_FOLLOWERS ? ' ← 초대형 계정, 실제 수집 때 제외' : ''
          await log(`@${username} (팔로워 ${account.followers ?? '?'}): 릴스 ${reels.length}개 중 ${overseasOnly ? '300만+·6개월' : '50만+·3개월'} ${hits.length}개, 추천 계정 ${suggested.size}개${huge}`)
          for (const hit of hits) await log(`   ${hit.shortcode} 조회 ${hit.views} 좋아요 ${hit.likes} 댓글 ${hit.comments} 날짜 ${postedAt(hit.shortcode).toISOString().slice(0, 10)} 썸네일 ${hit.thumbnailUrl ? '있음' : '없음'} 캡션 ${hit.caption ? '있음' : '없음'} 음원 ${hit.audio || '-'}`)
        } else {
          const result = await api(config, 'POST', '/success-reels/accounts', { account, reels, source, role: plan.role })
          stats.saved += result.saved || 0
          if (result.eligible) {
            if (hits.length) stats.eligible += 1
            for (const name of suggested) if (!skip.has(name) && !queued.has(name)) { queued.add(name); queue.push({ username: name, source: `추천 계정:@${username}`, category: result.category || null }) }
          }
          await log(hits.length ? `@${username}: ${bar} ${hits.length}개, 저장 ${result.saved}, ${result.eligible ? '공개' : `비공개(${result.reason})`}`
            : `@${username}: ${bar} 없음`)
        }
      } catch (error) {
        if (error.blocked) throw error
        stats.errors += 1
        await log(`@${username}: 오류 ${error.message}`)
      }
      queue.splice(0, queue.length, ...queue.filter(row => row.username !== username))
      await collectPause(20000, 40000)
    }
  } catch (error) {
    fatal = error.message
    await log(`⚠️ 수집 중단: ${error.message}`)
  }
  if (!shared) await context.close()
  if (!dry) await saveQueue(queue)
  stats.queued = queue.length
  await log(`완료: ${JSON.stringify(stats)}`)
  if (run) await api(config, 'PATCH', `/success-reels/runs/${run.id}`, { stats, error: fatal }).catch(() => {})
  if (fatal) process.exitCode = 1
  return { fatal, more: Boolean(plan.continue) && !dry }
}

// Catch-up runs: while the server still reports short categories, go again, up to 8 rounds a day. Instagram turns
// away page loads that come too fast, so the day's rounds are spread until the next 03:30 start instead of back to back.
const DAY_ROUNDS = 8
const nextStart = (now = new Date()) => {
  const at = new Date(now); at.setHours(3, 30, 0, 0)
  if (at <= now) at.setDate(at.getDate() + 1)
  return at.getTime()
}
async function collectUntilDone(dry, dryKeywords, shared = null) {
  for (let round = 1; round <= DAY_ROUNDS; round += 1) {
    const started = Date.now()
    const { fatal, more } = await collect(dry, dryKeywords, shared)
    if (fatal || !more) return
    const left = DAY_ROUNDS - round, took = Date.now() - started
    const rest = Math.max(5 * 60000, Math.floor((nextStart() - Date.now() - left * took) / (left + 1)))
    await log(`아직 부족한 분야가 있어 ${Math.round(rest / 60000)}분 뒤 ${round + 1}회차를 시작합니다.`)
    await sleep(rest)
  }
}

const [command, ...args] = process.argv.slice(2)
if (command === 'login') await login()
else if (command === 'probe') await probe(args[0] || '피부관리', args[1] || 'ojirapper_')
else if (command === 'collect') await collectUntilDone(args[0] === '--dry', args.slice(1))
else if (command === 'serve') await serve()
else console.log('사용법: node collector.mjs login | serve | probe [키워드] [계정] | collect [--dry 키워드...]  (serve는 항상 켜 두는 모드: 인스타 조회 요청을 먼저 처리하고 매일 03:30 이후 수집, --dry는 서버 심사 없이 숫자만 확인)')

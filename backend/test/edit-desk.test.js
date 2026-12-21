import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mergeEdit, cleanSpans, givenSubtitles, hexColor, jpegData, progressNotes, subtitleBase } from '../src/creator-tools/studio/edit-desk.js'
import { macEditEnabled } from '../src/creator-tools/studio/access.js'
import { fakeDb, fakeRedis, deskApp } from './fixtures/desk-fakes.mjs'

const JI = '15c6e788-7d77-4954-be5d-200c2c410dad', MEDIA = '11111111-1111-4111-8111-111111111111'

test('the Mac edit is open to 지영 alone until others are listed', () => {
  assert.equal(macEditEnabled(JI, {}), true)
  assert.equal(macEditEnabled('someone-else', {}), false)
  assert.equal(macEditEnabled('someone-else', { CREATOR_EDIT_FRAMES_IDS: 'all' }), false, 'having 편집 틀 is not enough')
  assert.equal(macEditEnabled('someone-else', { CREATOR_MAC_EDIT_IDS: 'someone-else' }), true)
  assert.equal(macEditEnabled('someone-else', { CREATOR_MAC_EDIT_IDS: 'all' }), true, "'all' opens it to every studio account, without 편집 틀")
  assert.equal(macEditEnabled('', { CREATOR_MAC_EDIT_IDS: 'all' }), false)
})

test('a change by hand keeps the editor’s labels and room, and takes only what a hand may change', () => {
  const old = { cues: [{ id: 'c1', s: 1, e: 2, text: '처음' }], texts: [{ id: 't1', label: '제목', text: '가나다', max: 5 }], parts: [{ id: 'p1', label: '카드', on: true, s: 3 }], color: '#112233', subtitle: { scale: 1, y: 1290 }, cover: 2, matte: true }
  const next = mergeEdit(old, { cues: [{ id: 'c1', s: 1, e: 2, text: ' [절대] 안 돼 ' }, { s: 5, e: 4, text: '새 줄' }, { s: 6, e: 7, text: ' ' }], texts: [{ id: 't1', text: '가나다라마바사', label: '바꿈', max: 99 }, { id: 'zz', text: 'q' }],
    parts: [{ id: 'p1', on: false, label: '바꿈' }], color: 'red', subtitle: { scale: 9, y: 10 }, cover: 99, matte: false }, 20)
  assert.deepEqual(next.cues, [{ id: 'c1', s: 1, e: 2, text: '[절대] 안 돼' }, { id: 'h2', s: 5, e: 5.1, text: '새 줄' }])
  assert.deepEqual(next.texts, [{ id: 't1', label: '제목', text: '가나다라마', max: 5 }])
  assert.deepEqual(next.parts, [{ id: 'p1', label: '카드', on: false, s: 3 }])
  assert.equal(next.color, '#112233'); assert.deepEqual(next.subtitle, { scale: 1.6, y: 200 }); assert.equal(next.cover, 20); assert.equal(next.matte, true)
  assert.equal(mergeEdit(old, { color: '#abcdef' }, 20).color, '#ABCDEF')
  assert.deepEqual(mergeEdit(old, {}, 20).cues, old.cues, 'nothing sent, nothing changed')
})

test('kept stretches are ordered, joined and cleaned', () => {
  assert.deepEqual(cleanSpans([[5, 9], [1, 3], [2.5, 4], [10, 10.05], ['x', 2], [18, 40]], 20), [[1, 4], [5, 9], [18, 20]])
  assert.equal(givenSubtitles('  '), null)
  assert.equal(givenSubtitles('첫 줄\n둘째 줄').kind, 'txt')
  assert.equal(givenSubtitles('1\n00:00:01,000 --> 00:00:02,000\n안녕').kind, 'srt')
  assert.equal(hexColor('#12345'), null)
})

test('a video goes to a Mac, comes back edited, is changed by hand and by words, and can go back a version', async t => {
  const files = mkdtempSync(join(tmpdir(), 'desk-')), db = fakeDb(files), redis = fakeRedis()
  db.tables.creator_media_projects.set(MEDIA, { id: MEDIA, user_id: JI, status: 'ready', original_path: `${JI}/${MEDIA}/original.mp4`, original_expires_at: new Date(Date.now() + 86400000).toISOString(), duration_seconds: 62, manifest: { words: [{ word: '안녕', start: 1, end: 2 }] } })
  mkdirSync(join(files, 'creator-media', JI, MEDIA), { recursive: true }); writeFileSync(join(files, 'creator-media', JI, MEDIA, 'original.mp4'), 'original')
  const server = deskApp({ db, redis }).listen(0); t.after(() => server.close())
  const origin = `http://127.0.0.1:${server.address().port}`; db.origin = origin
  const call = async (path, { method = 'GET', body, user = JI, token } = {}) => {
    const res = await fetch(origin + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : { 'x-user': user }) }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: res.status === 204 ? null : await res.json().catch(() => null) }
  }
  const desk = `/api/creator-tools/studio/media/${MEDIA}/desk`

  assert.equal((await call(desk, { user: 'someone-else' })).status, 404, 'closed to other accounts')
  assert.equal((await call('/desk/claim', { method: 'POST', token: 'x'.repeat(40) })).status, 401, 'an unknown Mac is refused')
  assert.equal((await call(desk, { method: 'POST', body: { message: '깔끔하게' } })).status, 503, 'no Mac connected yet')

  const made = await call('/api/creator-tools/studio/edit-desk/workers', { method: 'POST', body: { name: 'mini-1' } })
  assert.equal(made.status, 201); const token = made.body.code
  assert.equal(JSON.stringify([...redis.kv, ...Object.entries(await redis.hgetall('hookai:desk:workers'))]).includes(token), false, 'the code itself is never stored')
  assert.deepEqual((await call('/desk/claim', { method: 'POST', token, body: { free: 1 } })).body, { job: null })

  // hand over: words, a colour, the student's own subtitles
  const asked = await call(desk, { method: 'POST', body: { message: '깔끔하게, 제목은 짧게', color: '#2f6bff', subtitles: '첫 줄\n둘째 줄' } })
  assert.equal(asked.status, 202); assert.equal(asked.body.run.status, 'queued'); assert.equal(asked.body.ask.color, '#2F6BFF'); assert.equal(asked.body.ask.subtitles, true)
  assert.equal((await call(desk, { method: 'POST', body: { message: '또' } })).status, 409, 'one thing at a time')
  const { job } = (await call('/desk/claim', { method: 'POST', token, body: { free: 1 } })).body
  assert.equal(job.kind, 'make'); assert.equal(job.request, '깔끔하게, 제목은 짧게'); assert.equal(job.color, '#2F6BFF'); assert.deepEqual(job.subtitles, { kind: 'txt', text: '첫 줄\n둘째 줄' })
  assert.equal(await (await fetch(job.sourceUrl)).text(), 'original')
  assert.equal((await call(desk)).body.run.status, 'running')
  assert.equal((await call(`/desk/jobs/${MEDIA}/step`, { method: 'POST', token, body: { runId: 'not-mine', step: 'x' } })).status, 409)
  await call(`/desk/jobs/${MEDIA}/step`, { method: 'POST', token, body: { runId: job.runId, step: '화면을 만드는 중' } })
  // What the editor does and says as it works reaches the waiting screen: the newest few, short, as plain lines.
  await call(`/desk/jobs/${MEDIA}/step`, { method: 'POST', token, body: { runId: job.runId, step: '화면을 만드는 중', notes: [{ t: 1000, kind: 'say', text: ' 말을 다 들었어요 ' }, { t: 2000, kind: 'weird', text: '화면을 그리는 중' }, { t: 'x', kind: 'do', text: '' }, { text: '가'.repeat(400) }, 'not a note'] } })
  const working = (await call(desk)).body.run
  assert.deepEqual(working.notes.slice(0, 2), [{ t: 1000, kind: 'say', text: '말을 다 들었어요' }, { t: 2000, kind: 'do', text: '화면을 그리는 중' }])
  assert.equal(working.notes.length, 3); assert.equal(working.notes[2].text.length, 220)
  await call(`/desk/jobs/${MEDIA}/step`, { method: 'POST', token, body: { runId: job.runId, step: '화면을 만드는 중' } })
  assert.equal((await call(desk)).body.run.notes.length, 3, 'a report without notes keeps the ones already shown')
  assert.equal(progressNotes(Array.from({ length: 30 }, (_, i) => ({ t: i, text: `n${i}` }))).length, 14)
  assert.equal((await call(desk)).body.run.step, '화면을 만드는 중')

  const edit = { color: '#2F6BFF', subtitle: { scale: 1, y: 1290 }, cover: 2, cues: [{ id: 'c1', s: 1, e: 2, text: '안녕' }], texts: [{ id: 't1', label: '제목', text: '제목', max: 8 }], parts: [{ id: 'p1', label: '카드', on: true, s: 3 }] }
  const finish = async (run, extra) => {
    const up = (await call(`/desk/jobs/${MEDIA}/upload`, { method: 'POST', token, body: { runId: run } })).body
    assert.equal((await fetch(up.url, { method: 'PUT', headers: { 'content-type': 'video/mp4' }, body: Buffer.from('video ' + extra.n) })).ok, true)
    assert.equal(db.tables.creator_media_artifacts.has(up.path), true, 'the file is listed for clearing')
    return call(`/desk/jobs/${MEDIA}/done`, { method: 'POST', token, body: { runId: run, videoPath: up.path, seconds: 34, spans: [[1, 6], [10, 20]], clips: [{ a: 1, b: 6, at: 0 }], lines: [{ a: 1, b: 3, text: '안녕' }], scene: '<html>scene</html>', ...extra } })
  }
  assert.equal((await call(`/desk/jobs/${MEDIA}/done`, { method: 'POST', token, body: { runId: job.runId, videoPath: `other/${MEDIA}/desk-1.mp4` } })).status, 400, 'only into this video’s own place')
  assert.equal((await finish(job.runId, { n: 1, edit, caption: '캡션', reply: '이렇게 편집했어요', versions: [{ n: 1, why: 'edited', at: 'now' }] })).status, 204)
  let state = (await call(desk)).body
  assert.equal(state.result.subtitleBase, null, 'a scene that does not say the size leaves it to the page')
  assert.equal(subtitleBase("sub.style.fontSize = 60 * EDIT.subtitle.scale + 'px'"), 60); assert.equal(subtitleBase('fontSize = 9999 * EDIT.subtitle.scale'), null)
  assert.equal(state.run.status, 'done'); assert.equal(state.result.n, 1); assert.equal(state.result.caption, '캡션'); assert.deepEqual(state.messages.map(m => m.role), ['user', 'assistant'])
  assert.equal(await (await fetch(state.result.videoUrl)).text(), 'video 1'); assert.match(state.result.downloadUrl, /download=edited\.mp4$/)
  assert.equal((await call('/api/creator-tools/studio/edit-desk/workers', { user: 'someone-else' })).status, 404, 'only the owner sees and connects Macs')
  const cover = await call(`${desk}/edit`, { method: 'POST', body: { n: 1, edit: { ...edit, cover: 4 } } })
  assert.equal(cover.status, 200, 'another cover second draws nothing'); assert.equal(cover.body.result.edit.cover, 4)

  // by hand: the caption alone is kept at once; a line and a graphic go back to the Mac that has the files
  const cap = await call(`${desk}/edit`, { method: 'POST', body: { n: 1, caption: '고친 캡션' } })
  assert.equal(cap.status, 200); assert.equal(cap.body.result.caption, '고친 캡션'); assert.equal(cap.body.run.status, 'done')
  assert.equal((await call(`${desk}/edit`, { method: 'POST', body: { n: 7, edit } })).status, 409, 'an old page cannot overwrite')
  const hand = await call(`${desk}/edit`, { method: 'POST', body: { n: 1, edit: { ...edit, cover: 4, cues: [{ id: 'c1', s: 1, e: 2, text: '안녕하세요' }], parts: [{ id: 'p1', on: false }] }, spans: [[1, 6]] } })
  assert.equal(hand.status, 202); assert.equal(hand.body.run.kind, 'redo')
  assert.deepEqual(redis.lists.get('hookai:desk:line:mini-1'), [MEDIA], 'to this video’s own Mac')
  const redo = (await call('/desk/claim', { method: 'POST', token, body: { free: 0 } })).body.job
  assert.equal(redo.kind, 'redo'); assert.equal(redo.pending.edit.cues[0].text, '안녕하세요'); assert.equal(redo.pending.edit.parts[0].on, false); assert.deepEqual(redo.pending.spans, [[1, 6]])
  assert.equal(redo.state.scene, '<html>scene</html>', 'what a Mac without the files needs to rebuild them')
  await finish(redo.runId, { n: 2, edit: redo.pending.edit, spans: redo.pending.spans, versions: [{ n: 1, why: 'edited', at: 'a' }, { n: 2, why: 'by hand', at: 'b' }] })
  state = (await call(desk)).body
  assert.equal(state.result.n, 2); assert.equal(state.result.caption, '고친 캡션'); assert.equal(state.result.edit.cues[0].text, '안녕하세요'); assert.equal(state.messages.length, 2, 'drawing again says nothing in the talk')

  // in words: goes to any free Mac as a revision, with every wish so far
  assert.equal((await call(desk, { method: 'POST', body: { message: '' } })).status, 400)
  // ... with pictures: a capture of the finished video (its second kept) and one of the student's own
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 7)]).toString('base64')
  assert.equal(jpegData(jpeg), jpeg); assert.equal(jpegData(Buffer.alloc(400, 7).toString('base64')), null, 'only a JPEG'); assert.equal(jpegData('<svg onload=x>'), null)
  assert.equal((await call(`${desk}/shots`, { method: 'POST', body: { data: Buffer.from('GIF89a' + 'x'.repeat(400)).toString('base64') } })).status, 400)
  assert.equal((await call(`${desk}/shots`, { method: 'POST', user: 'someone-else', body: { data: jpeg } })).status, 404)
  const shotA = (await call(`${desk}/shots`, { method: 'POST', body: { data: jpeg } })).body.id, shotB = (await call(`${desk}/shots`, { method: 'POST', body: { data: jpeg } })).body.id
  assert.match(shotA, /^[0-9a-f]{16}$/)
  assert.equal((await call(desk, { method: 'POST', body: { message: '여기', shots: [{ id: 'f'.repeat(16), t: 1 }] } })).status, 422, 'a picture that was never put up')
  assert.equal((await call(desk, { method: 'POST', body: { message: '제목을 더 크게', shots: [{ id: shotA, t: 12.34 }, { id: shotB }] } })).body.run.kind, 'revise')
  const revise = (await call('/desk/claim', { method: 'POST', token, body: { free: 1 } })).body.job
  assert.deepEqual(revise.feedback, [{ text: '제목을 더 크게', shots: [{ id: shotA, t: 12.34 }, { id: shotB, t: null }], n: 2 }]); assert.equal(revise.request, '깔끔하게, 제목은 짧게')
  assert.deepEqual((await call(desk)).body.messages.at(-1).shots, [{ id: shotA, t: 12.34 }, { id: shotB, t: null }])
  assert.equal((await call(`${desk}/shots/${shotA}`)).body.data, jpeg)
  assert.equal((await call(`${desk}/shots/${shotA}`, { user: 'someone-else' })).status, 404)
  assert.equal((await call(`/desk/jobs/${MEDIA}/shot`, { method: 'POST', token, body: { runId: revise.runId, shot: shotA } })).body.data, jpeg)
  assert.equal((await call(`/desk/jobs/${MEDIA}/shot`, { method: 'POST', token, body: { runId: 'no', shot: shotA } })).status, 409)
  assert.equal((await call(desk)).body.messages.at(-1).text, '제목을 더 크게')
  await call(`/desk/jobs/${MEDIA}/fail`, { method: 'POST', token, body: { runId: revise.runId, error: 'claude exit 1' } })
  state = (await call(desk)).body
  assert.equal(state.run.status, 'failed'); assert.equal(JSON.stringify(state).includes('claude exit'), false, 'the Mac’s own error is not shown to the student'); assert.equal(state.result.n, 2, 'the last good result stays')

  // back to version 1
  assert.equal((await call(`${desk}/back`, { method: 'POST', body: { n: 9 } })).status, 404)
  assert.equal((await call(`${desk}/back`, { method: 'POST', body: { n: 1 } })).body.run.kind, 'back')
  const back = (await call('/desk/claim', { method: 'POST', token, body: { free: 0 } })).body.job
  assert.deepEqual(back.pending, { back: 1 })
  assert.equal(existsSync(join(files, 'creator-exports', JI, MEDIA)), true)
})

test('a video is handed over as it was uploaded, without the older editor’s check, and shows in the list', async t => {
  const files = mkdtempSync(join(tmpdir(), 'desk-')), db = fakeDb(files), redis = fakeRedis()
  const NEW = '44444444-4444-4444-8444-444444444444', GONE = '55555555-5555-4555-8555-555555555555', path = `${JI}/${NEW}/original`
  const soon = new Date(Date.now() + 86400000).toISOString(), past = new Date(Date.now() - 1000).toISOString()
  db.tables.creator_media_projects.set(NEW, { id: NEW, user_id: JI, status: 'uploading', original_name: '새 영상.mp4', created_at: '2026-12-12T10:00:00Z', original_path: path, original_expires_at: soon, duration_seconds: null, manifest: { cuts: [], subtitles: [] } })
  db.tables.creator_media_projects.set(GONE, { id: GONE, user_id: JI, status: 'uploading', original_name: '사라진 영상.mp4', created_at: '2026-12-01T10:00:00Z', original_path: `${JI}/${GONE}/original`, original_expires_at: past, manifest: {} })
  db.tables.creator_media_projects.set('other', { id: 'other', user_id: 'someone-else', status: 'ready', original_name: '남의 영상.mp4', original_path: 'x', original_expires_at: soon, manifest: {} })
  db.missing = new Set([path])
  const server = deskApp({ db, redis }).listen(0); t.after(() => server.close())
  const origin = `http://127.0.0.1:${server.address().port}`; db.origin = origin
  const call = async (p, { method = 'GET', body, user = JI, token } = {}) => {
    const res = await fetch(origin + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : { 'x-user': user }) }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: res.status === 204 ? null : await res.json().catch(() => null) }
  }
  const desk = `/api/creator-tools/studio/media/${NEW}/desk`, list = '/api/creator-tools/studio/edit-desk/videos'
  const token = (await call('/api/creator-tools/studio/edit-desk/workers', { method: 'POST', body: { name: 'mini-1' } })).body.code
  await call('/desk/claim', { method: 'POST', token, body: { free: 0 } })      // the Mac is on

  assert.equal((await call(list, { user: 'someone-else' })).status, 404)
  assert.deepEqual((await call(list)).body.videos, [{ id: NEW, name: '새 영상.mp4', createdAt: '2026-12-12T10:00:00Z', n: 0, state: 'new' }], 'mine only; one that is gone and was never handed over is left out')

  const early = await call(desk, { method: 'POST', body: { message: '깔끔하게' } })
  assert.equal(early.status, 409); assert.equal(early.body.error?.code || early.body.code, 'MEDIA_NOT_READY', 'an upload still on its way is not handed over')
  assert.equal((await call(`${desk}?source=1`)).body.sourceUrl, null)

  db.missing.clear()
  assert.match((await call(`${desk}?source=1`)).body.sourceUrl, /\/file\/creator-media\/.+\/original$/, 'the uploaded video itself plays before there is an edit')
  assert.equal('sourceUrl' in (await call(desk)).body, false, 'only when the page asks')
  const handed = await call(desk, { method: 'POST', body: { message: '깔끔하게' } })
  assert.equal(handed.status, 202, 'no words were read from it, and none are asked for'); assert.equal(handed.body.run.status, 'queued')
  assert.equal((await call(list)).body.videos[0].state, 'working')
  const { job } = (await call('/desk/claim', { method: 'POST', token, body: { free: 1 } })).body
  assert.equal(job.kind, 'make'); assert.equal(job.seconds, null); assert.match(job.sourceUrl, /\/original$/)
  await call(`/desk/jobs/${NEW}/fail`, { method: 'POST', token, body: { runId: job.runId, error: 'x' } })
  assert.equal((await call(list)).body.videos[0].state, 'failed')
})

test('several videos uploaded together are handed over as one, joined on the Mac in the order given', async t => {
  const files = mkdtempSync(join(tmpdir(), 'desk-')), db = fakeDb(files), redis = fakeRedis()
  const [A, B, C] = ['61111111-1111-4111-8111-111111111111', '62222222-2222-4222-8222-222222222222', '63333333-3333-4333-8333-333333333333']
  const soon = new Date(Date.now() + 86400000).toISOString()
  for (const [i, id] of [A, B, C].entries()) db.tables.creator_media_projects.set(id, { id, user_id: JI, status: 'uploading', original_name: `${i + 1}.mp4`, created_at: `2026-12-21T10:0${i}:00Z`, original_path: `${JI}/${id}/original`, original_expires_at: soon, duration_seconds: null, manifest: {} })
  db.tables.creator_media_projects.set('theirs', { id: '64444444-4444-4444-8444-444444444444', user_id: 'someone-else', status: 'ready', original_name: 'x.mp4', original_path: 'x', original_expires_at: soon, manifest: {} })
  const server = deskApp({ db, redis }).listen(0); t.after(() => server.close())
  const origin = `http://127.0.0.1:${server.address().port}`; db.origin = origin
  const call = async (p, { method = 'GET', body, user = JI, token } = {}) => {
    const res = await fetch(origin + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : { 'x-user': user }) }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: res.status === 204 ? null : await res.json().catch(() => null) }
  }
  const desk = id => `/api/creator-tools/studio/media/${id}/desk`, list = '/api/creator-tools/studio/edit-desk/videos'
  const token = (await call('/api/creator-tools/studio/edit-desk/workers', { method: 'POST', body: { name: 'mini-1' } })).body.code
  await call('/desk/claim', { method: 'POST', token, body: { free: 0 } })

  assert.equal((await call(`${desk(A)}/clips`, { method: 'POST', body: { ids: ['64444444-4444-4444-8444-444444444444'] } })).status, 404, 'only my own videos')
  const joined = await call(`${desk(A)}/clips`, { method: 'POST', body: { ids: [C, B] } })
  assert.equal(joined.status, 200); assert.equal(joined.body.joined, 2)
  assert.deepEqual((await call(list)).body.videos.map(v => [v.id, v.joined || 0]), [[A, 2]], 'the later clips open as the first video')
  assert.equal((await call(`${desk(B)}/clips`, { method: 'POST', body: { ids: [A] } })).status, 409, 'a clip of another video is not joined again')

  assert.equal((await call(desk(A), { method: 'POST', body: { message: '이어서 깔끔하게' } })).status, 202)
  const { job } = (await call('/desk/claim', { method: 'POST', token, body: { free: 1 } })).body
  assert.match(job.sourceUrl, new RegExp(`${A}/original$`))
  assert.equal(job.moreSources.length, 2); assert.match(job.moreSources[0], new RegExp(`${C}/original$`)); assert.match(job.moreSources[1], new RegExp(`${B}/original$`))
  assert.equal((await call(`${desk(A)}/clips`, { method: 'POST', body: { ids: [B] } })).status, 409, 'nothing is added once handed over')
})

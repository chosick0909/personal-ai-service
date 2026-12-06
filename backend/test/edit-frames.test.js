import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFrame, writingPrompt, writingSchema, linesFor, quotaFor, countWriting } from '../src/creator-tools/studio/edit-frames.js'
import { validateManifest, publicManifest } from '../src/creator-tools/domain.js'
import { editFramesEnabled } from '../src/creator-tools/studio/access.js'
import { frameById, FRAMES } from '../../shared/infotext/index.mjs'
import { readFile } from 'node:fs/promises'

const manifest = { cuts: [], words: [], clips: [{ id: 'a', start: 0, end: 2 }, { id: 'b', start: 5, end: 7 }],
  subtitles: [{ id: 'cue-0', start: 0, end: 1.9, text: '안녕하세요 {오늘은}' }, { id: 'cue-1', start: 3, end: 4, text: '잘라낸 말' }, { id: 'cue-2', start: 5, end: 6.5, text: '첫 번째는 주제예요' }] }
const empty = { title: { top: '', main: '', tag: '', s: 0, e: 0, s2: 0, e2: 0 }, hook: { text: '', sub: '', kind: '', s: 0, e: 0 }, sections: [], marks: [], cards: [], cta: { kind: '', keyword: '', handle: '', text: '', sub: '', s: 0 }, extras: { mode: '', labels: [], theme: '' }, caption: '' }

test('편집 틀 글쓰기: 훅ai reads only what is in the finished video, with the frame\'s own rules, and its times come back as the original\'s', async () => {
  let seen
  const providers = { json: async (op, system, input, frames, schema) => { seen = { op, system, input, schema }
    return { ...empty, marks: [{ i: 1, t: '[첫 번째]는 주제예요', note: '' }], title: { ...empty.title, main: '주제부터', e: 3 }, cta: { ...empty.cta, kind: 'follow', handle: 'me', s: 3.4 }, caption: '캡션' } } }
  const out = await writeFrame(providers, { frame: frameById('beauty01'), manifest, duration: 7, plan: { title: '기획' }, caption: '' })
  assert.equal(seen.op, 'studio-edit-frame')
  assert.equal(seen.schema, writingSchema)
  assert.deepEqual(seen.input.lines, [{ i: 0, s: 0, e: 1.9, t: '안녕하세요 오늘은' }, { i: 1, s: 2, e: 3.5, t: '첫 번째는 주제예요' }], 'the cut sentence is not shown, old marks are gone')
  assert.equal(seen.input.duration, 4)
  assert.deepEqual(seen.input.plan, { title: '기획' })
  assert.ok(seen.system.includes('뷰티01 하단 얇은 흰 자막') && seen.system.includes('# 이 틀의 규칙') && seen.system.includes('영문 이탤릭 세리프'))
  assert.deepEqual(out.subtitles.map(c => c.text), ['안녕하세요 오늘은', '잘라낸 말', '[첫 번째]는 주제예요'])
  assert.deepEqual(out.decor, { title: { main: '주제부터', s: 0, e: 6 }, cta: { kind: 'follow', handle: 'me', s: 6.4 }, caption: '캡션' })
  await assert.rejects(writeFrame(providers, { frame: frameById('beauty01'), manifest: { ...manifest, subtitles: [] }, duration: 7 }), { code: 'FRAME_NO_SPEECH' })
  assert.equal(linesFor({ cuts: [], subtitles: manifest.subtitles }, 7).lines.length, 3, 'no clips: the whole video')
})

test('every frame has writing rules to hand to 훅ai, without the kit\'s own file chores', async () => {
  const format = await readFile(new URL('../src/creator-tools/studio/edit-styles/_format.md', import.meta.url), 'utf8')
  assert.ok(format.includes('계획 파일 형식'))
  for (const frame of FRAMES) {
    const rules = await readFile(new URL(`../src/creator-tools/studio/edit-styles/${frame.id}.md`, import.meta.url), 'utf8')
    assert.ok(/글 쓰는 규칙/.test(rules) && rules.length > 1500, frame.id)
    assert.ok(writingPrompt(frame, format, rules).length < 40000, frame.id)
  }
})

test('one video a day gets 훅ai\'s writing; the same video may be rewritten a few times', async () => {
  const store = { sets: {}, counts: {} }
  const redis = { smembers: async k => [...(store.sets[k] || [])], get: async k => store.counts[k] || 0,
    multi() { const ops = []; const m = { sadd: (k, v) => { ops.push(() => (store.sets[k] ||= new Set()).add(v)); return m }, incr: k => { ops.push(() => { store.counts[k] = (store.counts[k] || 0) + 1 }); return m }, expire: () => m, exec: async () => ops.forEach(f => f()) }; return m } }
  const now = Date.parse('2026-12-07T03:00:00Z'), env = {}
  assert.deepEqual(await quotaFor(redis, 'u', 'v1', { now, env }), { daily: 1, usedToday: 0, opened: false, rewritesLeft: 5, allowed: true })
  await countWriting(redis, 'u', 'v1', now)
  assert.equal((await quotaFor(redis, 'u', 'v1', { now, env })).allowed, true, 'the same video again')
  assert.equal((await quotaFor(redis, 'u', 'v2', { now, env })).allowed, false, 'a second video the same day')
  assert.equal((await quotaFor(redis, 'u', 'v2', { now: now + 13 * 3600000, env })).allowed, true, 'the next day in Korea (15:00 UTC is midnight)')
  assert.equal((await quotaFor(redis, 'u', 'v2', { now, env: { CREATOR_EDIT_FRAME_DAILY: '3' } })).allowed, true)
  for (let i = 0; i < 4; i++) await countWriting(redis, 'u', 'v1', now)
  assert.deepEqual(await quotaFor(redis, 'u', 'v1', { now, env }), { daily: 1, usedToday: 1, opened: true, rewritesLeft: 0, allowed: false })
})

test('a saved edit keeps its frame: checked on the way in, left alone by an older page, removed with null', () => {
  const original = { cuts: [], words: [], subtitles: [] }
  const input = { cuts: [], subtitles: [{ start: 0, end: 1, text: '안녕 [하세요] // 보조' }] }
  const saved = validateManifest({ ...input, infotext: { frame: 'a-neon-title', decor: { title: { main: '제목', s: 0, e: 99, x: 1 }, junk: true } } }, original, 10)
  assert.deepEqual(saved.infotext, { frame: 'a-neon-title', decor: { title: { main: '제목', s: 0, e: 10 } } })
  assert.deepEqual(publicManifest(saved).infotext, saved.infotext)
  assert.equal(saved.subtitles[0].text, '안녕 [하세요] // 보조')
  assert.deepEqual(validateManifest(input, saved, 10).infotext, saved.infotext)
  assert.equal(validateManifest({ ...input, infotext: null }, saved, 10).infotext, undefined)
  assert.throws(() => validateManifest({ ...input, infotext: { frame: 'nope' } }, original, 10), { code: 'INVALID_FRAME' })
})

test('편집 틀 opens to 지영 and trial accounts first; the listed accounts or everyone by setting', () => {
  assert.equal(editFramesEnabled('someone', {}), false)
  assert.equal(editFramesEnabled('15c6e788-7d77-4954-be5d-200c2c410dad', {}), true)
  assert.equal(editFramesEnabled('someone', { CREATOR_EDIT_FRAMES_IDS: 'x, someone' }), true)
  assert.equal(editFramesEnabled('someone', { CREATOR_EDIT_FRAMES_IDS: 'all' }), true)
  assert.equal(editFramesEnabled('someone', { CREATOR_EDIT_FRAMES_IDS: 'all', CREATOR_STUDIO2_ENABLED: 'false' }), false)
})

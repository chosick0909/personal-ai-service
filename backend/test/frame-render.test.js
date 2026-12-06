import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCanvas } from '@napi-rs/canvas'
import { ff, probeVideo } from '../src/creator-tools/media.js'
import { renderFramed, paintFrame, setupCanvas, FRAME_SIZE } from '../src/creator-tools/frame-render.js'
import { FRAMES, frameById, planOnVideo, readyPlan, closingKinds, closingOn } from '../../shared/infotext/index.mjs'

const decor = { title: { top: '윗줄', main: '제목 [강조]', tag: '1편', s: 0, e: 3 }, hook: { text: '잠깐!', sub: '이것만', s: 0, e: 1.5 }, sections: [{ s: 3, e: 6, t: '#1. 소제목' }],
  cards: [{ s: 2, e: 4, big: '305만', text: '조회수' }, { s: 4, e: 5, need: '화면 캡처', layout: 'split' }, { s: 5, e: 6, need: '전체', layout: 'full' }, { s: 6, e: 7, left: '옛것', right: '새것' }], cta: { kind: 'comment', keyword: '가이드', s: 8 } }
const cues = [{ start: 0, end: 2, text: '안녕 [하세요] 😀' }, { start: 2, end: 5, text: '이건 {꼭} 보세요 // 보조' }, { start: 5, end: 9, text: '<마지막>|줄바꿈' }]

test('every frame draws every part of a plan on the server canvas without failing', () => {
  const canvas = createCanvas(270, 480), ctx = canvas.getContext('2d')
  for (const frame of FRAMES) for (const kind of ['comment', 'follow', 'end']) {
    const plan = readyPlan(planOnVideo({ ...decor, cta: { kind, keyword: '가이드', handle: 'me', text: '끝', s: 8 } }, cues, [{ start: 0, end: 10 }]), 10)
    for (const t of [0.5, 2.5, 4.5, 5.5, 6.5, 8.2, 9.5]) assert.doesNotThrow(() => paintFrame(canvas, { frame, plan, t, duration: 10 }), `${frame.id} ${kind} ${t}s`)
  }
  // Something was drawn: with the stand-in for the video underneath, a subtitle puts white on the picture.
  paintFrame(canvas, { frame: frameById('b-keyword-color'), plan: readyPlan(planOnVideo(decor, cues, [{ start: 0, end: 10 }]), 10), t: 2.5, duration: 10 })
  const data = ctx.getImageData(0, 0, 270, 480).data
  let white = 0
  for (let i = 0; i < data.length; i += 4) if (data[i] > 240 && data[i + 1] > 240 && data[i + 2] > 240) white++
  assert.ok(white > 200, `${white} white pixels`)
})

test('a framed video comes out 1080×1920 at 30 pictures a second, as long as the kept clips, with its sound', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'hookai-frame-test-'))
  try {
    const input = join(directory, 'in.mp4'), output = join(directory, 'out.mp4')
    await ff(['-f', 'lavfi', '-i', 'testsrc=size=360x640:rate=30:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', input])
    const kept = [{ start: 0, end: 1 }, { start: 2, end: 3 }]
    const cut = [...kept.flatMap((r, i) => [`[0:v]trim=start=${r.start}:end=${r.end},setpts=PTS-STARTPTS,setsar=1[v${i}]`, `[0:a]atrim=start=${r.start}:end=${r.end},asetpts=PTS-STARTPTS[a${i}]`]), '[v0][a0][v1][a1]concat=n=2:v=1:a=1[joined][outa]'].join(';')
    const count = await renderFramed({ input, cut, frame: frameById('b-keyword-color'), plan: planOnVideo(decor, cues, kept), duration: 2, directory, output })
    assert.ok(Math.abs(count - 60) <= 1, `${count} pictures`)
    const info = await probeVideo(output)
    assert.deepEqual([info.width, info.height, info.hasAudio], [FRAME_SIZE.width, FRAME_SIZE.height, true])
    assert.ok(Math.abs(info.duration - 2) < 0.2 && (await stat(output)).size > 10000)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('a frame is asked which closings it draws; one it cannot show, or that would write a stand-in word, stays off the video', () => {
  setupCanvas()
  const a = frameById('a-neon-title'), b = frameById('b-keyword-color'), gen = frameById('beauty01')
  assert.deepEqual(closingKinds(a), ['follow', 'comment'])
  assert.deepEqual(closingKinds(b), ['comment'])
  assert.deepEqual(closingKinds(gen), ['follow', 'comment', 'end'])
  for (const frame of FRAMES) assert.ok(closingKinds(frame).length, frame.id)
  assert.deepEqual(closingOn(a, { kind: 'end', text: '캡션 보고 따라해보세요' }), { shown: false, lacks: 'kind' })
  assert.deepEqual(closingOn(a, { kind: 'comment' }), { shown: false, lacks: 'keyword' })
  assert.deepEqual(closingOn(a, { kind: 'comment', keyword: '가이드' }), { shown: true, lacks: null })
  assert.deepEqual(closingOn(gen, { kind: 'follow', text: '다음 편도 올릴게요' }), { shown: false, lacks: 'handle' })
  assert.deepEqual(closingOn(gen, { kind: 'follow', handle: 'me', text: '다음 편도 올릴게요' }), { shown: true, lacks: null })
  assert.equal(readyPlan({ cta: { kind: 'end', text: '끝', s: 8 } }, 10, a).cta, undefined)
  assert.equal(readyPlan({ cta: { kind: 'comment', keyword: '가이드', s: 8 } }, 10, a).cta.keyword, '가이드')
})

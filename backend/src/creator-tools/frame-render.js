import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { createCanvas, GlobalFonts, ImageData } from '@napi-rs/canvas'
import ffmpeg from '@ffmpeg-installer/ffmpeg'
import { env, drawFrame, readyPlan } from '../../../shared/infotext/index.mjs'

// 편집 틀 render: the finished video drawn one picture at a time with the same code the page previews with, so what
// the student saw is what they get. ffmpeg cuts and decodes the video into raw pictures, each picture goes under the
// frame's drawing on a canvas, and a second ffmpeg encodes the result. Sound is cut alongside and joined at the end.
export const FRAME_SIZE = { width: 1080, height: 1920, fps: 30 }

// The faces the frames draw with (all free to embed; see assets/fonts/LICENSES.md). The names are the ones the kit asks for.
const FONTS = { 'PretendardVariable.ttf': 'Pretendard', 'GmarketSansBold.otf': 'GmarketSansBold', 'BlackHanSans-Regular.ttf': 'Black Han Sans', 'NanumBrushScript-Regular.ttf': 'Nanum Brush Script',
  'NanumMyeongjo-ExtraBold.ttf': 'Nanum Myeongjo', 'InstrumentSerif-Italic.ttf': 'Instrument Serif', 'InstrumentSerif-Regular.ttf': 'Instrument Serif', 'HookEmoji.ttf': 'Hook Emoji' }
let ready = false
export function setupCanvas() {
  if (ready) return
  const directory = fileURLToPath(new URL('../../assets/fonts/', import.meta.url))
  for (const [file, family] of Object.entries(FONTS)) if (!GlobalFonts.registerFromPath(`${directory}${file}`, family)) throw new Error(`FRAME_FONT_MISSING: ${file}`)
  env.canvas = () => createCanvas(1, 1)
  ready = true
}

const binary = () => process.env.CREATOR_FFMPEG_PATH || ffmpeg.path
function run(args, signal, stdio) {
  const child = spawn(binary(), ['-nostdin', '-y', ...args], { stdio, signal, killSignal: 'SIGKILL' })
  let stderr = ''
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000) })
  const done = new Promise((resolve, reject) => {
    child.on('error', reject)
    child.on('close', code => code === 0 ? resolve() : reject(Object.assign(new Error(`MEDIA_PROCESS_FAILED: ${stderr.slice(-400)}`), { code: 'MEDIA_PROCESS_FAILED' })))
  })
  done.catch(() => {})
  return { child, done }
}

// One picture of the finished video (the page's preview and the tests use it too). video: the picture underneath, a
// canvas the size of the output; null draws the kit's stand-in.
export function paintFrame(canvas, { frame, plan, t, duration, video = null }) {
  setupCanvas()
  drawFrame(canvas.getContext('2d'), canvas.width, canvas.height, { frame, plan, t, duration, video })
}

// face: the speaker's forehead and chin ({ top, bottom }, shares of the height) so the frame keeps its subtitle off them.
// input: the original file. cut: the filter graph that cuts and joins the kept clips into [joined] (video) and [outa]
// (sound). plan: the frame's plan on the finished video. Writes the finished MP4 to output and returns its picture count.
export async function renderFramed({ input, inputFlags = [], cut, frame, plan, face = null, duration, directory, output, signal, onProgress = () => {} }) {
  setupCanvas()
  const { width: W, height: H, fps } = FRAME_SIZE, size = W * H * 4
  const sound = `${directory}/frame-sound.m4a`, silent = `${directory}/frame-video.mp4`
  const fit = `[joined]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=${fps},format=rgba[pix]`
  const decoder = run(['-threads', '2', ...inputFlags, '-i', input, '-filter_complex_threads', '1', '-filter_complex', `${cut};${fit}`,
    '-map', '[pix]', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1', '-map', '[outa]', '-c:a', 'aac', '-b:a', '160k', sound], signal, ['ignore', 'pipe', 'pipe'])
  const encoder = run(['-threads', '2', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(fps), '-i', 'pipe:0',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-maxrate', '7M', '-bufsize', '14M', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', silent], signal, ['pipe', 'ignore', 'pipe'])
  encoder.child.stdin.on('error', () => {})   // a dead encoder is reported by its exit code below, not by the broken pipe
  const video = createCanvas(W, H), under = video.getContext('2d'), canvas = createCanvas(W, H), ctx = canvas.getContext('2d')
  video.videoWidth = W; video.videoHeight = H
  const ready = readyPlan(plan, duration, frame)
  // One picture is 8 MB and arrives in small pieces; they are gathered in place (joining buffers copied it over and over).
  const picture = Buffer.allocUnsafe(size), pixels = new ImageData(new Uint8ClampedArray(picture.buffer, picture.byteOffset, size), W, H)
  let count = 0, filled = 0
  const paint = async () => {
    under.putImageData(pixels, 0, 0)
    drawFrame(ctx, W, H, { frame, plan: ready, t: count / fps, duration, video, face })
    if (!encoder.child.stdin.write(canvas.data())) await once(encoder.child.stdin, 'drain')
    count++
    if (count % (fps * 5) === 0) onProgress(count / fps)
  }
  try {
    for await (const chunk of decoder.child.stdout) {
      for (let at = 0; at < chunk.length;) {
        const n = chunk.copy(picture, filled, at, Math.min(chunk.length, at + size - filled))
        at += n; filled += n
        if (filled === size) { await paint(); filled = 0 }
      }
    }
    await decoder.done
    encoder.child.stdin.end()
    await encoder.done
  } catch (error) {
    decoder.child.kill('SIGKILL'); encoder.child.kill('SIGKILL')
    throw error
  }
  const join = run(['-i', silent, '-i', sound, '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', '-shortest', '-movflags', '+faststart', output], signal, ['ignore', 'ignore', 'pipe'])
  await join.done
  return count
}

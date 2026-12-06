// Where the speaker's face is and where they are looking, read from the preview video in the student's own browser
// (MediaPipe face landmarks; no picture leaves the device). The editor uses it for two things: the first subtitle
// height never lands on the face, and the moments spent reading the script instead of talking to the camera are found.

import { faceBox, loudness, readScan } from '../../../../shared/face-scan.mjs'

const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'
let loading = null
// The detector wants its pictures' times to only go up, across every video it reads.
let stamp = 0
function landmarker() {
  loading ||= (async () => {
    const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision')
    // The wasm files come from this site (/mediapipe, see frontend/mediapipe-files.mjs); the model from Google's store.
    const files = await FilesetResolver.forVisionTasks('/mediapipe')
    const make = delegate => FaceLandmarker.createFromOptions(files,
      { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true })
    // A device whose graphics chip cannot run it still reads faces, only slower.
    return make('GPU').catch(() => make('CPU'))
  })().catch(error => { loading = null; throw error })
  return loading
}

// One picture's reading: the face's top and chin (shares of the picture's height), the eyes' direction (down and
// sideways, from the blend shapes) and the head's tilt (degrees).
function read(result, t) {
  const points = result.faceLandmarks?.[0]
  if (!points) return { t, face: false }
  const shape = Object.fromEntries((result.faceBlendshapes?.[0]?.categories || []).map(c => [c.categoryName, c.score]))
  const pair = name => ((shape[`${name}Left`] || 0) + (shape[`${name}Right`] || 0)) / 2
  const m = result.facialTransformationMatrixes?.[0]?.data
  // Column-major 4×4: the head's forward axis is the third column.
  const pitch = m ? Math.atan2(-m[9], Math.hypot(m[8], m[10])) * 180 / Math.PI : 0, yaw = m ? Math.atan2(m[8], m[10]) * 180 / Math.PI : 0
  const ys = points.map(p => p.y)
  return { t, face: true, top: Math.min(...ys), bottom: Math.max(...ys), down: pair('eyeLookDown') - pair('eyeLookUp'),
    side: ((shape.eyeLookOutLeft || 0) + (shape.eyeLookInRight || 0) - (shape.eyeLookInLeft || 0) - (shape.eyeLookOutRight || 0)) / 2, blink: pair('eyeBlink'), pitch, yaw }
}

// Steps through the video off screen, one still every `step` seconds, and reads each one. Stepping (not playing)
// keeps the readings evenly spaced whatever the device's speed, and works while the page is in the background.
// Returns the readings in time order. onProgress gets 0..1.
// onFace hears the face's place early, from a few stills across the video, so the subtitle can move off it at once.
export async function scanVideo(src, { duration, step = 0.2, signal, onProgress = () => {}, onFace = null } = {}) {
  const detector = await landmarker()
  const video = document.createElement('video')
  Object.assign(video, { crossOrigin: 'anonymous', muted: true, playsInline: true, preload: 'auto', src })
  const once = name => new Promise((resolve, reject) => {
    const done = () => { video.removeEventListener('error', failed); resolve() }
    const failed = () => { video.removeEventListener(name, done); reject(new Error('VIDEO_UNREADABLE')) }
    video.addEventListener(name, done, { once: true }); video.addEventListener('error', failed, { once: true })
  })
  try {
    await once('loadeddata')
    const length = Math.min(Number.isFinite(duration) && duration > 0 ? duration : Infinity, video.duration || 0)
    // Long videos get wider steps, so the wait stays about the same.
    const gap = Math.max(step, length / 1500)
    const look = async t => {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
      video.currentTime = t
      await once('seeked')
      return read(detector.detectForVideo(video, stamp += 1000), t)
    }
    if (onFace) {
      const first = []
      for (let i = 0; i < 8; i++) first.push(await look(length * (i + 0.5) / 8))
      onFace(faceBox(first))
    }
    const samples = []
    for (let t = Math.min(0.05, length / 2); t < length; t += gap) {
      samples.push(await look(t))
      onProgress(Math.min(1, t / length))
    }
    return samples
  } finally { video.removeAttribute('src'); video.load() }
}

// How loud the video's sound is over time. The sound is decoded at a low rate (speech needs no more), so a long
// video stays small in memory.
async function soundLevel(src, signal) {
  const bytes = await fetch(src, { signal }).then(r => { if (!r.ok) throw new Error('VIDEO_UNREADABLE'); return r.arrayBuffer() })
  const rate = 8000
  const audio = await new OfflineAudioContext(1, rate, rate).decodeAudioData(bytes)
  return loudness(audio.getChannelData(0), audio.sampleRate)
}

// The whole reading of one video: the face's place and the quiet moments spent looking away from the camera.
// words: the transcript's timed words (a noise with no word in it is not speech).
export async function scanMedia(src, { duration, words = [], signal, onProgress, onFace } = {}) {
  const [samples, level] = await Promise.all([scanVideo(src, { duration, signal, onProgress, onFace }), soundLevel(src, signal).catch(() => null)])
  return readScan({ samples, level, words, duration })
}

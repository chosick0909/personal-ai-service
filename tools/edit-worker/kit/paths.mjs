// Where the kit finds its programs.  Every one can be replaced with an environment variable on another Mac.
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'

export const kit = dirname(fileURLToPath(import.meta.url))
export const repo = resolve(kit, '..', '..', '..')
const first = (...list) => list.find(p => p && existsSync(p))
export const ffmpeg = first(process.env.EDIT_FFMPEG, '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg') || 'ffmpeg'
export const ffprobe = first(process.env.EDIT_FFPROBE, '/opt/homebrew/bin/ffprobe', '/usr/local/bin/ffprobe') || 'ffprobe'
export const whisper = first(process.env.EDIT_WHISPER, '/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli') || 'whisper-cli'
export const whisperModel = process.env.EDIT_WHISPER_MODEL || join(process.env.HOME, '.cache/whisper/ggml-large-v3-turbo.bin')
export const fonts = process.env.EDIT_FONTS || join(repo, 'backend', 'assets', 'fonts')
export const chromium = () => createRequire((process.env.EDIT_PLAYWRIGHT || join(process.env.HOME, 'hookai-work/pw')) + '/')('playwright-core').chromium
export const FPS = 30, W = 1080, H = 1920
// The job folder is the first argument of every kit command.
export const jobDir = () => { const dir = process.argv[2]; if (!dir || !existsSync(dir)) { console.error('job folder?'); process.exit(2) } return resolve(dir) }
export const frameName = n => 'f' + String(n).padStart(5, '0')
// The bundled ffmpeg can draw text (the Homebrew one may be built without it); the sheets use it to stamp each picture's second.
export const ffmpegText = (() => { try { return createRequire(join(repo, 'backend') + '/')('@ffmpeg-installer/ffmpeg').path } catch { return null } })()

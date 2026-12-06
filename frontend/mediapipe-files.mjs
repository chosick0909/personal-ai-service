// The face reader (@mediapipe/tasks-vision) loads its wasm files by address at run time, and its package does not let
// a page import them by name. This Vite plugin serves them at /mediapipe/ while developing and copies them into the
// build, so the page always asks its own server for them.
import { createRequire } from 'node:module'
import { createReadStream, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

const directory = join(dirname(createRequire(import.meta.url).resolve('@mediapipe/tasks-vision')), 'wasm')
const TYPES = { '.js': 'text/javascript', '.wasm': 'application/wasm' }
export default function mediapipeFiles() {
  const files = readdirSync(directory).filter(name => /^vision_wasm[\w]*\.(js|wasm)$/.test(name))
  return {
    name: 'mediapipe-files',
    configureServer(server) {
      server.middlewares.use('/mediapipe', (req, res, next) => {
        const name = (req.url || '').split('?')[0].replace(/^\//, '')
        if (!files.includes(name)) return next()
        res.setHeader('Content-Type', TYPES[name.slice(name.lastIndexOf('.'))])
        createReadStream(join(directory, name)).pipe(res)
      })
    },
    generateBundle() { for (const name of files) this.emitFile({ type: 'asset', fileName: `mediapipe/${name}`, source: readFileSync(join(directory, name)) }) },
  }
}

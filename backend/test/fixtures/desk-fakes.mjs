// In-memory stand-ins for Redis and Supabase, enough for the edit desk (edit-desk.js) to run end to end without either.
import express, { Router } from 'express'
import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { errorHandler } from '../../src/lib/errors.js'
import { registerEditDeskRoutes, createEditDeskWorkerRouter } from '../../src/creator-tools/studio/edit-desk.js'

export function fakeRedis() {
  const kv = new Map(), lists = new Map(), hashes = new Map()
  const list = k => lists.get(k) || lists.set(k, []).get(k), hash = k => hashes.get(k) || hashes.set(k, new Map()).get(k)
  return { kv, lists,
    async get(k) { return kv.get(k) ?? null }, async set(k, v) { kv.set(k, String(v)); return 'OK' }, async exists(k) { return kv.has(k) ? 1 : 0 }, async del(k) { kv.delete(k) },
    async lpush(k, v) { list(k).unshift(v); return list(k).length }, async rpop(k) { return list(k).pop() ?? null }, async lrange(k) { return [...list(k)] }, async llen(k) { return list(k).length },
    async hset(k, f, v) { hash(k).set(f, v) }, async hget(k, f) { return hash(k).get(f) ?? null }, async hgetall(k) { return Object.fromEntries(hash(k)) }, async hdel(k, f) { hash(k).delete(f) } }
}
// files: a folder standing in for storage; signed addresses point back at this server (origin is set once it listens).
// db.missing (a Set of paths): files not in storage yet, as with an upload still on its way.
export function fakeDb(files) {
  const tables = { creator_media_projects: new Map(), creator_media_artifacts: new Map(), creator_reel_user_analyses: new Map(), creator_success_reels: new Map() }
  const db = { tables, origin: '', from(table) {
    const filters = []; let action = 'select', payload
    const api = { select() { return api }, order() { return api }, limit() { return api }, eq(k, v) { filters.push(r => r[k] === v); return api }, in(k, list) { filters.push(r => list.includes(r[k])); return api }, maybeSingle() { api.one = true; return api },
      upsert(p) { action = 'upsert'; payload = p; return api },
      then(resolve) {
        if (action === 'upsert') { tables[table].set(payload.path || payload.id, payload); return resolve({ data: payload, error: null }) }
        const rows = [...tables[table].values()].filter(r => filters.every(f => f(r)))
        resolve({ data: api.one ? rows[0] ?? null : rows, error: null })
      } }
    return api },
    storage: { from: bucket => ({
      async createSignedUrl(path, _seconds, options) { if (db.missing?.has(path)) return { data: null, error: { message: 'Object not found' } }; return { data: { signedUrl: `${db.origin}/file/${bucket}/${path}${options?.download ? '?download=' + options.download : ''}` }, error: null } },
      async createSignedUploadUrl(path) { return { data: { signedUrl: `${db.origin}/put/${bucket}/${path}`, token: 't', path }, error: null } } }) } }
  db.files = files
  return db
}
// 훅ai with only the desk in it: /api/... for a signed-in student (x-user names them), /desk/... for the Macs.
export function deskApp({ db, redis }) {
  const app = express(), user = Router()
  app.use(express.json({ limit: '1mb' }))
  app.use('/desk', createEditDeskWorkerRouter({ redis, db, sleep: ms => new Promise(done => setTimeout(done, Math.min(ms, 20))) }))
  app.get('/file/:bucket/*path', (req, res) => { const file = join(db.files, req.params.bucket, [].concat(req.params.path).join('/')); existsSync(file) ? res.set('Access-Control-Allow-Origin', '*').sendFile(file) : res.status(404).end() })
  app.put('/put/:bucket/*path', express.raw({ type: '*/*', limit: '300mb' }), (req, res) => { const file = join(db.files, req.params.bucket, [].concat(req.params.path).join('/')); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, req.body); res.json({ Key: file }) })
  user.use((req, _res, next) => { req.auth = { userId: req.headers['x-user'] }; next() })
  registerEditDeskRoutes(user, () => ({ db, redis, makeProviders: () => ({}) }))
  app.use('/api', user); app.use(errorHandler)
  return app
}

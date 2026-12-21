import { useCallback, useEffect, useMemo, useRef, useState, Fragment } from 'react'
import { ArrowLeft, Wand2, LoaderCircle, Send, Download, X, Plus, Trash2, Scissors, Merge, Play, Pause, Copy, Image as ImageIcon, Smartphone, Heart, MessageCircle, MoreHorizontal, Music, Link2, Check, History, Monitor, Camera, ImagePlus } from 'lucide-react'
import { studio } from '../api'
import { round, hsvToHex, hexToHsv, wordsOf, flipWord, splitLine, without, withBack, keptShare } from '../lib/deskEdit'

// 훅ai에게 통째로 맡기기 (Mac edit): the student says what they want (words, a main colour, reels edited the way they
// like, their own subtitles) and hands the video over.  The edit is made on a Mac and comes back as a finished video
// with everything a hand may change: subtitle lines, the other words on screen, each graphic on or off, the sentences
// that stay, the cover, the caption.  Changes by hand are drawn again without the editor; anything else is asked in words.

const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const WHY = { edited: '훅ai 편집', 'by hand': '직접 고침' }
const whyOf = why => WHY[why] || (/^back to (\d+)$/.test(why) ? `${why.slice(8)}차 편집본으로 되돌림` : why)

// A picture to send with a message: drawn small enough to send (long side 1,280px at most, then lighter until it fits).
const SHOTS = 4, SHOT_CHARS = 620000
function toJpeg(source, width, height) {
  for (const [long, quality] of [[1280, 0.85], [1280, 0.7], [960, 0.7], [720, 0.6]]) {
    const scale = Math.min(1, long / Math.max(width, height)), c = document.createElement('canvas')
    c.width = Math.round(width * scale); c.height = Math.round(height * scale); c.getContext('2d').drawImage(source, 0, 0, c.width, c.height)
    const src = c.toDataURL('image/jpeg', quality), data = src.slice(src.indexOf(',') + 1)
    if (data.length <= SHOT_CHARS) return { src, data }
  }
  throw new Error('too big')
}
// A picture in the talk: read once (it needs the sign-in, so it cannot be a plain address) and kept while the page is open.
const shotCache = new Map()
function Shot({ mediaId, shot }) {
  const [src, setSrc] = useState(shotCache.get(shot.id) || null), [big, setBig] = useState(false)
  useEffect(() => {
    if (src) return undefined
    let on = true
    studio.deskShotData(mediaId, shot.id).then(({ data }) => { const url = `data:image/jpeg;base64,${data}`; shotCache.set(shot.id, url); if (on) setSrc(url) }).catch(() => {})
    return () => { on = false }
  }, [mediaId, shot.id, src])
  const label = shot.t === null || shot.t === undefined ? '첨부한 이미지' : `${clock(shot.t)} 장면`
  return <button type="button" className="st-ed-shot" aria-pressed={big} aria-label={`${label} ${big ? '작게 보기' : '크게 보기'}`} onClick={() => setBig(v => !v)}>{src ? <img src={src} alt={label} /> : <span className="st-ed-shot-blank" />}<small>{label}</small></button>
}

// A square for saturation and brightness, a strip for hue, and the code itself.
function ColorPick({ value, onChange }) {
  const [hsv, setHsv] = useState(() => hexToHsv(value) || { h: 225, s: 0.82, v: 1 })
  const [code, setCode] = useState(value || hsvToHex(hsv.h, hsv.s, hsv.v))
  const set = next => { setHsv(next); const hex = hsvToHex(next.h, next.s, next.v); setCode(hex); onChange(hex) }
  const drag = e => {
    const box = e.currentTarget, at = ev => { const r = box.getBoundingClientRect(); set({ ...hsv, s: Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), v: 1 - Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)) }) }
    at(e); box.setPointerCapture(e.pointerId)
    const move = ev => at(ev), up = () => { box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up) }
    box.addEventListener('pointermove', move); box.addEventListener('pointerup', up)
  }
  const key = e => { const step = e.shiftKey ? 0.1 : 0.02, d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key]; if (!d) return
    e.preventDefault(); set({ ...hsv, s: Math.min(1, Math.max(0, hsv.s + d[0])), v: Math.min(1, Math.max(0, hsv.v + d[1])) }) }
  return <div className="st-cp">
    <div className="st-cp-sv" role="slider" tabIndex={0} aria-label="채도와 밝기. 화살표 키로 옮길 수 있어요" aria-valuetext={code} style={{ '--hue': hsv.h }} onPointerDown={drag} onKeyDown={key}>
      <i style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: code }} /></div>
    <input type="range" className="st-cp-hue" min="0" max="359" value={Math.round(hsv.h)} aria-label="색상" onChange={e => set({ ...hsv, h: Number(e.target.value) })} />
    <label className="st-cp-hex"><span style={{ background: code }} />Hex
      <input value={code} maxLength={7} spellCheck={false} aria-label="헥스 코드" onChange={e => { const v = e.target.value.trim(); setCode(v); const next = hexToHsv(v); if (next) { setHsv(next); onChange(hsvToHex(next.h, next.s, next.v)) } }}
        onBlur={() => setCode(hsvToHex(hsv.h, hsv.s, hsv.v))} /></label>
  </div>
}

// ----- reference reels: a link, or one saved in 내 레퍼런스 (those marked '편집이 좋았던' first) -----
function ReferencePick({ chosen, onDone, onClose, toast }) {
  const [refs, setRefs] = useState(null)
  const [picked, setPicked] = useState(chosen)
  const [url, setUrl] = useState('')
  const [adding, setAdding] = useState(false)
  const load = useCallback(() => studio.references().then(d => { const list = (d.references || []).filter(r => r.kind === 'reel' && r.source !== 'upload-text'); setRefs(list); return list }).catch(() => { setRefs([]); return [] }), [])
  useEffect(() => { void load() }, [load])
  const toggle = r => setPicked(p => p.some(x => x.id === r.id) ? p.filter(x => x.id !== r.id) : p.length >= 2 ? p : [...p, { id: r.id, title: r.title || `@${r.username}`, thumbnailUrl: r.thumbnailUrl }])
  const add = async () => {
    if (!url.trim() || adding) return
    setAdding(true)
    try {
      const before = new Set((refs || []).map(r => r.id))
      await studio.addLink(url.trim())
      const list = await load(), fresh = list.find(r => !before.has(r.id)) || list[0]
      if (fresh) setPicked(p => p.some(x => x.id === fresh.id) || p.length >= 2 ? p : [...p, { id: fresh.id, title: fresh.title || `@${fresh.username}`, thumbnailUrl: fresh.thumbnailUrl }])
      setUrl('')
    } catch (e) { toast({ kind: 'failed', title: '링크를 넣지 못했어요', body: e.message }) } finally { setAdding(false) }
  }
  const marked = (refs || []).filter(r => r.tags?.includes('editing')), others = (refs || []).filter(r => !r.tags?.includes('editing'))
  return <div className="st-modal" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className="st-modal-box">
      <div className="st-row" style={{ justifyContent: 'space-between' }}><h2>편집 레퍼런스 고르기</h2><button type="button" className="st-icon-btn" aria-label="닫기" onClick={onClose}><X size={20} /></button></div>
      <p className="st-muted">이렇게 편집됐으면 하는 영상을 2개까지 골라 주세요. 그 영상의 편집 방식을 보고 따라가요.</p>
      <form className="st-ed-link" onSubmit={e => { e.preventDefault(); void add() }}>
        <Link2 size={18} /><input value={url} placeholder="릴스·유튜브 링크 붙여 넣기" aria-label="레퍼런스 링크" onChange={e => setUrl(e.target.value)} />
        <button type="submit" className="st-btn st-btn-sm" disabled={adding || !url.trim()}>{adding ? <LoaderCircle size={16} className="st-spin" /> : <Plus size={16} />}넣기</button>
      </form>
      {refs === null && <p className="st-muted">불러오는 중…</p>}
      {refs?.length === 0 && <div className="st-empty"><strong>아직 저장한 영상이 없어요</strong><span>위에 링크를 넣거나, 영감 찾기에서 '분석하기'로 모아 주세요.</span></div>}
      <div className="st-ed-refs">{[...marked, ...others].map(r => { const on = picked.some(x => x.id === r.id); return <button type="button" key={r.id} className="st-ed-ref" aria-pressed={on} disabled={!on && picked.length >= 2} onClick={() => toggle(r)}>
        {r.thumbnailUrl ? <img src={r.thumbnailUrl} alt="" /> : <span className="st-ed-ref-blank" />}
        {on && <b className="st-ed-ref-on"><Check size={16} /></b>}
        {r.tags?.includes('editing') && <em className="st-pill">편집 참고</em>}
        <span>{r.title || `@${r.username}`}</span>
      </button> })}</div>
      <div className="st-row" style={{ justifyContent: 'flex-end', gap: 8 }}><button type="button" className="st-btn" onClick={onClose}>취소</button><button type="button" className="st-btn st-btn-primary" onClick={() => onDone(picked)}>{picked.length ? `${picked.length}개 고르기` : '고르지 않기'}</button></div>
    </div>
  </div>
}

// ----- Macs that edit (지영's account only): connect one, see which are on -----
function Macs({ toast }) {
  const [data, setData] = useState(null)
  const [name, setName] = useState('')
  const [made, setMade] = useState(null)
  const load = useCallback(() => studio.deskWorkers().then(setData).catch(() => setData(false)), [])
  useEffect(() => { void load() }, [load])
  if (!data) return null
  const make = async () => { try { setMade(await studio.deskAddWorker(name.trim())); setName(''); void load() } catch (e) { toast({ kind: 'failed', title: '연결 코드를 만들지 못했어요', body: e.message }) } }
  return <details className="st-ed-macs">
    <summary><Monitor size={16} />편집용 맥 · 켜져 있는 {data.workers.filter(w => w.online).length}대 / 연결된 {data.workers.length}대{data.waiting > 0 ? ` · 기다리는 영상 ${data.waiting}편` : ''}</summary>
    <ul>{data.workers.map(w => <li key={w.name}><span className={`st-pill ${w.online ? 'st-pill-green' : 'st-pill-gray'}`}>{w.online ? '켜짐' : '꺼짐'}</span><b>{w.name}</b>
      <button type="button" className="st-btn st-btn-sm st-btn-danger" onClick={() => { if (window.confirm(`${w.name} 연결을 끊을까요? 그 맥의 연결 코드는 더 쓸 수 없게 돼요.`)) studio.deskRemoveWorker(w.name).then(load).catch(() => {}) }}>연결 끊기</button></li>)}</ul>
    <form className="st-ed-link" onSubmit={e => { e.preventDefault(); void make() }}>
      <input value={name} maxLength={30} placeholder="새 맥 이름 (예: mini-1)" aria-label="새 맥 이름" onChange={e => setName(e.target.value)} />
      <button type="submit" className="st-btn st-btn-sm" disabled={!name.trim()}><Plus size={16} />연결 코드 만들기</button>
    </form>
    {made && <div className="st-ed-code"><strong>{made.name}의 연결 코드 (지금 한 번만 보여요)</strong><code>{made.code}</code>
      <button type="button" className="st-btn st-btn-sm" onClick={() => navigator.clipboard.writeText(made.code).then(() => toast({ kind: 'done', title: '연결 코드를 복사했어요' }))}><Copy size={15} />복사</button>
      <span className="st-muted st-small">그 맥의 터미널에서 <code>node worker.mjs connect</code> 를 실행하고 붙여 넣어 주세요.</span></div>}
  </details>
}

// What a reel looks like in the Instagram app, laid over the video: the buttons on the right, the account and caption below.
function InstaLook({ caption }) {
  return <div className="st-ed-insta" aria-hidden="true">
    <div className="st-ed-insta-top"><b>릴스</b></div>
    <div className="st-ed-insta-side"><span><Heart size={26} />1.2만</span><span><MessageCircle size={26} />348</span><span><Send size={26} />2,105</span><span><MoreHorizontal size={24} /></span><i /></div>
    <div className="st-ed-insta-foot"><p><i />my_account<em>팔로우</em></p><p className="st-ed-insta-cap">{(caption || '캡션이 여기에 보여요').split('\n')[0].slice(0, 34)} <u>... 더 보기</u></p><p className="st-ed-insta-music"><Music size={13} />원본 오디오</p></div>
  </div>
}

export default function EditDesk({ media, title, onBack, toast }) {
  const [desk, setDesk] = useState(null)
  const [text, setText] = useState('')
  const [color, setColor] = useState(null)
  const [colorOpen, setColorOpen] = useState(false)
  const [refs, setRefs] = useState([])
  const [picking, setPicking] = useState(false)
  const [subs, setSubs] = useState('')
  const [subsOpen, setSubsOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [tab, setTab] = useState('talk')
  const [draft, setDraft] = useState(null)      // { n, edit, spans, caption }: what the hand has changed so far
  const [shown, setShown] = useState(null)      // { n, url }: the video in the player (its address is kept while the version is the same)
  const [insta, setInsta] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [pos, setPos] = useState(0)
  const [splitting, setSplitting] = useState(null)
  const [shots, setShots] = useState([])      // pictures waiting to go with the next message: { key, src, data, t }
  const [grabbing, setGrabbing] = useState(false)
  const filePick = useRef(null)
  const video = useRef(null), end = useRef(null)
  const active = desk?.run && ['queued', 'running'].includes(desk.run.status)
  const result = desk?.result || null
  // A video handed over as it was uploaded was never listened to here, so whether it has speech is not known yet.
  const speechless = ['ready', 'completed'].includes(media.status) && !(media.manifest?.words || []).length
  const [source, setSource] = useState(null)      // the uploaded video itself, to play before there is an edit
  const [length, setLength] = useState(0)
  const [subBase, setSubBase] = useState(null)   // the subtitle's letter size at 100%, as this video draws it

  const take = useCallback(next => {
    setDesk(next)
    const r = next.result
    if (r) { setShown(now => now?.n === r.n ? now : { n: r.n, url: r.videoUrl }); setDraft(d => d?.n === r.n ? d : { n: r.n, edit: r.edit, spans: r.spans, caption: r.caption }) }
  }, [])
  useEffect(() => { studio.desk(media.id, true).then(s => { if (s.sourceUrl) setSource(s.sourceUrl); if (s.result?.subtitleBase) setSubBase(s.result.subtitleBase); take(s) }).catch(e => { setDesk({ messages: [], run: null, result: null }); toast({ kind: 'failed', title: '불러오지 못했어요', body: e.message }) }) }, [media.id, take, toast])
  useEffect(() => {
    if (!active) return undefined
    const timer = setInterval(() => { studio.desk(media.id).then(take).catch(() => {}) }, 2500)
    return () => clearInterval(timer)
  }, [active, media.id, take])
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [desk?.messages.length, active, tab])

  const clips = useMemo(() => result?.clips || [], [result])
  const toMade = useCallback(s => { for (const c of clips) if (s >= c.a - 0.02 && s <= c.b + 0.02) return c.at + (s - c.a); let at = null; for (const c of clips) if (c.a <= s) at = c.at + Math.min(s - c.a, c.b - c.a); return at }, [clips])
  const toOriginal = useCallback(t => { for (const c of clips) if (t >= c.at && t < c.at + (c.b - c.a)) return round(c.a + (t - c.at)); const last = clips.at(-1); return last ? round(last.b) : 0 }, [clips])
  const inVideo = useCallback(s => clips.some(c => s >= c.a - 0.02 && s <= c.b + 0.02), [clips])
  const seek = s => { const t = toMade(s); if (t !== null && video.current) { video.current.currentTime = t; setPos(t) } }
  const toggle = () => { const v = video.current; if (v) v.paused ? void v.play() : v.pause() }

  const ask = async body => {
    if (sending || active) return
    setSending(true)
    try { take(await studio.deskAsk(media.id, body)); setText(''); setShots([]); setTab('talk') } catch (e) { toast({ kind: 'failed', title: '훅ai에게 전하지 못했어요', body: e.message }) } finally { setSending(false) }
  }
  // Pictures for the next message.  The scene in the player right now (with its second), or pictures of the student's own
  // (picked, dropped or pasted).  They are put up one by one when the message is sent.
  const room = SHOTS - shots.length
  const addShot = shot => setShots(list => list.length < SHOTS ? [...list, { key: `${Date.now()}-${Math.random()}`, ...shot }] : list)
  const grab = async () => {
    const live = video.current
    if (!live || !shown || room <= 0 || grabbing) return
    setGrabbing(true); live.pause()
    try {
      const t = live.currentTime, v = document.createElement('video'); v.crossOrigin = 'anonymous'; v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = shown.url
      await new Promise((done, fail) => { v.onloadedmetadata = done; v.onerror = fail })
      v.currentTime = t
      await new Promise((done, fail) => { v.onseeked = done; v.onerror = fail })
      addShot({ ...toJpeg(v, v.videoWidth, v.videoHeight), t: Math.round(t * 10) / 10 })
    } catch { toast({ kind: 'failed', title: '이 장면을 첨부하지 못했어요', body: '화면을 캡처해서 여기에 붙여 넣어 주세요.' }) } finally { setGrabbing(false) }
  }
  const attach = async files => {
    let left = room
    for (const file of [...files].filter(f => f.type.startsWith('image/'))) {
      if (left-- <= 0) { toast({ kind: 'failed', title: `이미지는 한 번에 ${SHOTS}장까지 첨부할 수 있어요` }); break }
      try { const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); addShot({ ...toJpeg(bitmap, bitmap.width, bitmap.height), t: null }) }
      catch { toast({ kind: 'failed', title: '이 파일은 이미지로 읽지 못했어요', body: 'JPG나 PNG로 첨부해 주세요.' }) }
    }
  }
  const say = async () => {
    const words = text.trim()
    if (!words || sending || active) return
    setSending(true)
    let sent
    try { sent = []; for (const shot of shots) sent.push({ id: (await studio.deskShot(media.id, shot.data)).id, t: shot.t }) }
    catch (e) { toast({ kind: 'failed', title: '이미지를 보내지 못했어요', body: e.message }); return } finally { setSending(false) }
    await ask({ message: words, shots: sent })
  }
  const dirty = Boolean(result && draft && draft.n === result.n && !same([draft.edit, draft.spans, draft.caption], [result.edit, result.spans, result.caption]))
  const change = patch => setDraft(d => ({ ...d, ...patch }))
  const setEdit = fn => setDraft(d => ({ ...d, edit: { ...d.edit, ...fn(d.edit) } }))
  const setCues = fn => setEdit(e => ({ cues: fn(e.cues || []) }))
  const apply = async () => {
    if (!dirty || sending || active) return
    setSending(true)
    try { take(await studio.deskEdit(media.id, { n: draft.n, edit: draft.edit, spans: draft.spans, caption: draft.caption })) } catch (e) { toast({ kind: 'failed', title: '고친 내용을 보내지 못했어요', body: e.message }) } finally { setSending(false) }
  }
  const back = async n => {
    if (sending || active || !window.confirm(`${n}차 편집본으로 되돌릴까요? 지금 편집본도 목록에 그대로 남아요.`)) return
    setSending(true)
    try { take(await studio.deskBack(media.id, n)) } catch (e) { toast({ kind: 'failed', title: '되돌리지 못했어요', body: e.message }) } finally { setSending(false) }
  }
  const saveCover = async () => {
    try {
      const v = document.createElement('video'); v.crossOrigin = 'anonymous'; v.muted = true; v.src = shown.url
      await new Promise((done, fail) => { v.onloadedmetadata = done; v.onerror = fail })
      v.currentTime = toMade(draft.edit.cover ?? 0) ?? 0
      await new Promise((done, fail) => { v.onseeked = done; v.onerror = fail })
      const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0)
      const blob = await new Promise(done => c.toBlob(done, 'image/jpeg', 0.92)), a = document.createElement('a')
      a.href = URL.createObjectURL(blob); a.download = '표지.jpg'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    } catch { toast({ kind: 'failed', title: '표지 이미지를 만들지 못했어요', body: '영상을 그 장면에 멈추고 화면을 캡처해 주세요.' }) }
  }

  if (!desk) return <p className="st-muted">불러오는 중…</p>
  const started = desk.messages.length > 0, failed = desk.run?.status === 'failed'
  const edit = draft?.edit || {}, cues = edit.cues || []
  // The subtitle's size and height are drawn again on the Mac; until then the new size and place are shown over the
  // video with the line said at this moment (the old line, still in the picture, is where it was).
  const subNow = { scale: edit.subtitle?.scale ?? 1, y: edit.subtitle?.y ?? 1290 }, subWas = { scale: result?.edit?.subtitle?.scale ?? 1, y: result?.edit?.subtitle?.y ?? 1290 }
  const subMoved = Boolean(result && draft && tab === 'subs' && !active && (subNow.scale !== subWas.scale || subNow.y !== subWas.y))
  const subLine = subMoved ? (cues.filter(c => inVideo(c.s) && (toMade(c.s) ?? 0) <= pos + 0.05).at(-1) || cues.find(c => inVideo(c.s)) || cues[0]) : null
  const waiting = active && <li className="is-ai is-working"><b>훅ai</b><p><LoaderCircle size={16} className="st-spin" /> {desk.run.status === 'queued' ? (desk.run.ahead > 0 ? `앞에 ${desk.run.ahead}편이 있어요. 차례가 오면 바로 시작해요` : '곧 시작해요') : `${desk.run.step || '편집하는 중'}…`}
    {/* What 훅ai is doing and saying as it works, newest last, so the wait is never a blank. */}
    {desk.run.status === 'running' && desk.run.notes?.length > 0 && <span className="st-ed-notes" aria-live="polite">{desk.run.notes.map((n, i) => <span key={`${n.t}-${i}`} className={n.kind === 'say' ? 'is-say' : 'is-do'}><time>{new Date(n.t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false })}</time>{n.text}</span>)}</span>}
    <small>끝나면 여기에서 바로 볼 수 있어요. 다른 화면에 다녀오셔도 돼요.</small></p></li>

  return <div className="st-ve st-ed">
    <div className="st-ve-head">
      <button type="button" className="st-btn st-btn-sm" onClick={onBack}><ArrowLeft size={16} />영상 목록</button>
      <div><strong>{title || media.originalName}</strong><span className="st-muted st-small">훅ai에게 통째로 맡기기{result ? ` · ${clock(result.seconds)} · ${result.n}차 편집본` : ''}</span></div>
      <div className="st-row" style={{ gap: 8 }}>{result && shown && <a className="st-btn st-btn-sm st-btn-primary" href={result.downloadUrl || shown.url} download="edited.mp4"><Download size={15} />영상 받기</a>}</div>
    </div>
    <div className="st-ve-grid st-ed-grid">
      <div className="st-ve-player">
        <div className="st-ve-stage">
          {shown ? <video ref={video} key={shown.n} src={shown.url} playsInline onClick={toggle} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onTimeUpdate={e => setPos(e.currentTarget.currentTime)} />
            : media.previewUrl || source ? <video ref={video} src={media.previewUrl || source} playsInline onLoadedMetadata={e => setLength(e.currentTarget.duration || 0)} onClick={toggle} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onTimeUpdate={e => setPos(e.currentTarget.currentTime)} /> : null}
          {insta && shown && <InstaLook caption={draft?.caption} />}
          {subMoved && subLine && <div className="st-ed-subpre" aria-hidden="true" style={{ top: `${subNow.y / 19.2}%`, fontSize: `${(result.subtitleBase || subBase || 68) * subNow.scale / 10.8}cqw`, '--main': edit.color || '#FFE14D' }}>
            <i>바뀔 자막 미리보기</i><span>{wordsOf(subLine.text).map((w, i) => <Fragment key={i}>{i > 0 && ' '}{w.strong ? <b>{w.text}</b> : w.text}</Fragment>)}</span>
          </div>}
        </div>
        <div className="st-ed-bar">
          <button type="button" className="st-icon-btn" aria-label={playing ? '멈춤' : '재생'} onClick={toggle}>{playing ? <Pause size={18} /> : <Play size={18} />}</button>
          <input type="range" min="0" max={result?.seconds || Number(media.durationSeconds) || length || 60} step="0.05" value={pos} aria-label="영상 위치" onChange={e => { const t = Number(e.target.value); if (video.current) video.current.currentTime = t; setPos(t) }} />
          <span className="st-muted st-small">{clock(pos)}</span>
          {shown && <button type="button" className="st-btn st-btn-sm" aria-pressed={insta} onClick={() => setInsta(v => !v)}><Smartphone size={15} />인스타 화면</button>}
        </div>
      </div>

      <div className="st-ve-panel">
        {!started && <article className="st-ve-note">
          <strong>훅ai에게 통째로 맡기기</strong>
          <p>남길 말과 뺄 곳을 정하고, 자막·제목·그래픽·마무리·캡션까지 훅ai가 편집해요. 끝나면 글자와 자막, 뺄 문장은 여기에서 직접 고칠 수 있어요.</p>
          {desk?.joined > 0 && <p className="st-pill" style={{ justifySelf: 'start' }}>함께 올린 영상 {desk.joined + 1}개를 올린 순서대로 이어서 한 편으로 편집해요 · 여기에는 첫 영상만 보여요</p>}
          <label className="st-ea-wish">원하는 느낌이 있으면 적어 주세요 (안 적어도 돼요)
            <textarea rows={3} maxLength={1000} value={text} placeholder="예: 깔끔하게, 제목은 짧게, 숫자가 나오면 크게 보여줘" onChange={e => setText(e.target.value)} /></label>

          <div className="st-ed-ask">
            <b>메인 컬러</b>
            <div className="st-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="st-btn st-btn-sm" aria-expanded={colorOpen} onClick={() => { setColorOpen(v => !v); if (!color) setColor('#2F6BFF') }}><i className="st-ed-swatch" style={{ background: color || 'conic-gradient(#f43,#fc3,#3c6,#39f,#93f,#f43)' }} />{color || '색 고르기'}</button>
              {color && <button type="button" className="st-btn st-btn-sm" onClick={() => { setColor(null); setColorOpen(false) }}>훅ai가 정하기</button>}
            </div>
            {colorOpen && color && <ColorPick value={color} onChange={setColor} />}
          </div>

          <div className="st-ed-ask">
            <b>편집 레퍼런스</b>
            <div className="st-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {refs.map(r => <span key={r.id} className="st-source-chip">{r.thumbnailUrl ? <img src={r.thumbnailUrl} alt="" /> : <span className="st-source-chip-blank" />}<span>{r.title}</span><button type="button" className="st-icon-btn" aria-label={`${r.title} 빼기`} onClick={() => setRefs(list => list.filter(x => x.id !== r.id))}><X size={14} /></button></span>)}
              <button type="button" className="st-btn st-btn-sm" onClick={() => setPicking(true)}><Plus size={15} />{refs.length ? '바꾸기' : '이렇게 편집해 주세요 (영상 고르기)'}</button>
            </div>
          </div>

          <div className="st-ed-ask">
            <b>자막</b>
            {!subsOpen && !speechless && <button type="button" className="st-btn st-btn-sm" onClick={() => setSubsOpen(true)}><Plus size={15} />내가 쓴 자막 넣기</button>}
            {(subsOpen || speechless) && <label className="st-ea-wish">{speechless ? '말소리가 없는 영상이에요. 넣을 자막을 적어 주세요' : '한 줄에 자막 하나씩 적거나, SRT 파일 내용을 붙여 넣어 주세요'}
              <textarea rows={5} maxLength={20000} value={subs} placeholder={'첫 번째 자막\n두 번째 자막'} onChange={e => setSubs(e.target.value)} /></label>}
            {!subsOpen && !speechless && <span className="st-muted st-small">안 넣으면 영상의 말을 받아써서 자막을 만들어요.</span>}
          </div>

          <button type="button" className="st-btn st-btn-primary st-btn-lg" disabled={sending || (speechless && !subs.trim())} onClick={() => ask({ message: text.trim(), color, references: refs.map(r => r.id), subtitles: subs })}>{sending ? <LoaderCircle size={20} className="st-spin" /> : <Wand2 size={20} />}이 영상 맡기기</button>
          {failed && <p className="st-ed-failed">{desk.run.error}</p>}
        </article>}
        {!started && <Macs toast={toast} />}

        {started && <div className="st-chips st-chips-scroll" role="tablist">
          {[['talk', '대화'], ...(result ? [['subs', '자막'], ['words', '글·그래픽'], ['lines', '문장'], ['post', '표지·캡션'], ['versions', '이전 편집본']] : [])].map(([id, label]) => <button type="button" role="tab" key={id} className="st-chip" aria-pressed={tab === id} aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}
        </div>}

        {started && tab === 'talk' && <div className="st-ea">
          <ol className="st-ea-talk" aria-live="polite">
            {desk.messages.flatMap((m, i) => [<li key={i} className={m.role === 'user' ? 'is-me' : 'is-ai'}>{m.role !== 'user' && <b>훅ai</b>}{m.shots?.length > 0 && <div className="st-ed-shots">{m.shots.map(shot => <Shot key={shot.id} mediaId={media.id} shot={shot} />)}</div>}<p>{m.text}</p></li>,
              i === 0 && desk.ask && (desk.ask.color || desk.ask.refs.length > 0 || desk.ask.subtitles) && <li key="asked" className="is-me st-ed-asked"><p>{[desk.ask.color && `메인 컬러 ${desk.ask.color}`, desk.ask.refs.length > 0 && `레퍼런스 ${desk.ask.refs.map(r => r.title).join(', ')}`, desk.ask.subtitles && '내가 쓴 자막'].filter(Boolean).join(' · ')}</p></li>])}
            {waiting}
            {failed && <li className="is-ai is-failed"><b>훅ai</b><p>{desk.run.error}</p></li>}
            <li ref={end} aria-hidden="true" />
          </ol>
          {!active && !result && failed && <button type="button" className="st-btn st-btn-primary" disabled={sending} onClick={() => ask({ retry: true })}><Wand2 size={18} />다시 맡기기</button>}
          {!active && result && <div className="st-ed-say" onDragOver={e => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault() }} onDrop={e => { if (e.dataTransfer.files.length) { e.preventDefault(); void attach(e.dataTransfer.files) } }}>
            {shots.length > 0 && <div className="st-ed-shots">
              {shots.map(shot => <span key={shot.key} className="st-ed-shot is-waiting"><img src={shot.src} alt="" /><small>{shot.t === null ? '첨부한 이미지' : `${clock(shot.t)} 장면`}</small>
                <button type="button" className="st-icon-btn" aria-label="이 이미지 빼기" onClick={() => setShots(list => list.filter(x => x.key !== shot.key))}><X size={14} /></button></span>)}
            </div>}
            <form className="st-ea-form" onSubmit={e => { e.preventDefault(); void say() }}>
              <textarea rows={2} maxLength={1000} value={text} placeholder="디자인이나 움직임은 말로 알려 주세요. 예: 제목을 더 크게, 색을 더 밝게" aria-label="훅ai에게 할 말" onChange={e => setText(e.target.value)}
                onPaste={e => { const files = [...e.clipboardData.files].filter(f => f.type.startsWith('image/')); if (files.length) { e.preventDefault(); void attach(files) } }}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void say() } }} />
              <button type="submit" className="st-btn st-btn-primary" disabled={sending || !text.trim() || dirty}>{sending ? <LoaderCircle size={18} className="st-spin" /> : <Send size={18} />}보내기</button>
            </form>
            <div className="st-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="st-btn st-btn-sm" disabled={room <= 0 || grabbing || sending} onClick={grab}>{grabbing ? <LoaderCircle size={15} className="st-spin" /> : <Camera size={15} />}지금 장면 첨부</button>
              <button type="button" className="st-btn st-btn-sm" disabled={room <= 0 || sending} onClick={() => filePick.current?.click()}><ImagePlus size={15} />이미지 첨부</button>
              <input ref={filePick} type="file" accept="image/*" multiple hidden onChange={e => { void attach(e.target.files); e.target.value = '' }} />
              <span className="st-muted st-small">영상을 고칠 장면에 멈추고 첨부한 뒤 말해 주세요. 캡처한 이미지는 붙여넣기로도 들어가요.</span>
            </div>
          </div>}
          {!active && result && <p className="st-muted st-small">{dirty ? '직접 고친 내용이 있어요. 먼저 아래에서 다시 만들거나 되돌린 뒤에 말씀해 주세요.' : '글자·자막·뺄 문장은 위의 탭에서 직접 고치면 더 빨라요.'}</p>}
        </div>}

        {result && draft && tab === 'subs' && <div className="st-stack" style={{ gap: 12 }}>
          <div className="st-ed-sliders">
            <label>자막 크기<input type="range" min="0.6" max="1.6" step="0.05" value={edit.subtitle?.scale ?? 1} onChange={e => setEdit(x => ({ subtitle: { ...x.subtitle, scale: Number(e.target.value) } }))} /><span>{Math.round((edit.subtitle?.scale ?? 1) * 100)}%</span></label>
            <label>자막 높이<input type="range" min="200" max="1600" step="10" value={edit.subtitle?.y ?? 1290} onChange={e => setEdit(x => ({ subtitle: { ...x.subtitle, y: Number(e.target.value) } }))} /><span>{(edit.subtitle?.y ?? 1290) < 700 ? '위' : (edit.subtitle?.y ?? 1290) < 1100 ? '가운데' : '아래'}</span></label>
          </div>
          {subMoved && <p className="st-muted st-small">영상 위 점선 안이 바뀔 크기와 자리예요. '고친 대로 다시 만들기'를 누르면 영상에 들어가요.</p>}
          <p className="st-muted st-small">낱말을 누르면 강조가 켜지고 꺼져요. 줄을 누르면 그 장면으로 가요.</p>
          {cues.map((c, i) => { const words = wordsOf(c.text), gone = !inVideo(c.s); return <article key={c.id} className={`st-ed-cue${gone ? ' is-gone' : ''}`}>
            <div className="st-row" style={{ justifyContent: 'space-between', gap: 8 }}>
              <button type="button" className="st-pill st-pill-gray" onClick={() => seek(c.s)}>{gone ? '빠진 문장' : clock(toMade(c.s) ?? 0)}</button>
              <div className="st-row" style={{ gap: 4 }}>
                <button type="button" className="st-btn st-btn-sm" aria-pressed={splitting === c.id} disabled={words.length < 2} onClick={() => setSplitting(s => s === c.id ? null : c.id)}><Scissors size={14} />나누기</button>
                <button type="button" className="st-btn st-btn-sm" disabled={i >= cues.length - 1} onClick={() => setCues(list => list.flatMap((x, k) => k === i ? [{ ...x, e: list[i + 1].e, text: `${x.text} ${list[i + 1].text}` }] : k === i + 1 ? [] : [x]))}><Merge size={14} />아래와 합치기</button>
                <button type="button" className="st-icon-btn" aria-label="이 자막 지우기" onClick={() => setCues(list => list.filter(x => x.id !== c.id))}><Trash2 size={16} /></button>
              </div>
            </div>
            <input value={c.text} maxLength={200} aria-label="자막 글" onChange={e => setCues(list => list.map(x => x.id === c.id ? { ...x, text: e.target.value } : x))} />
            <div className="st-ed-words">{words.map((w, k) => splitting === c.id
              ? (k > 0 && <button type="button" key={k} className="st-ed-word is-split" onClick={() => { setCues(list => list.flatMap(x => x.id === c.id ? splitLine(x, k, `h${Date.now()}`) : [x])); setSplitting(null) }}>✂ {w.text}</button>)
              : <button type="button" key={k} className="st-ed-word" aria-pressed={w.strong} onClick={() => setCues(list => list.map(x => x.id === c.id ? { ...x, text: flipWord(x.text, k) } : x))}>{w.text}</button>)}
              {splitting === c.id && <span className="st-muted st-small">어느 낱말부터 다음 줄로 넘길지 눌러 주세요</span>}</div>
          </article> })}
          <button type="button" className="st-btn" onClick={() => { const s = toOriginal(pos); setCues(list => [...list, { id: `h${Date.now()}`, s, e: round(s + 1.5), text: '새 자막' }].sort((a, b) => a.s - b.s)) }}><Plus size={16} />지금 장면에 자막 추가</button>
        </div>}

        {result && draft && tab === 'words' && <div className="st-stack" style={{ gap: 12 }}>
          {(edit.texts || []).length === 0 && (edit.parts || []).length === 0 && <p className="st-muted">이 영상에는 자막 말고 화면에 넣은 글이나 그래픽이 없어요.</p>}
          {(edit.texts || []).map(t => <label key={t.id} className="st-ea-wish"><span>{t.label} <span className="st-muted st-small">{[...t.text].length}/{t.max}자</span></span>
            <input value={t.text} maxLength={t.max} onChange={e => setEdit(x => ({ texts: x.texts.map(y => y.id === t.id ? { ...y, text: e.target.value } : y) }))} /></label>)}
          {(edit.parts || []).length > 0 && <strong>그래픽 켜고 끄기</strong>}
          {(edit.parts || []).map(p => <div key={p.id} className="st-ed-part">
            <button type="button" className="st-pill st-pill-gray" onClick={() => seek(p.s)}>{inVideo(p.s) ? clock(toMade(p.s) ?? 0) : '빠진 장면'}</button><span>{p.label}</span>
            <button type="button" role="switch" aria-checked={p.on !== false} className="st-ed-switch" onClick={() => setEdit(x => ({ parts: x.parts.map(y => y.id === p.id ? { ...y, on: y.on === false } : y) }))}><i /></button>
          </div>)}
        </div>}

        {result && draft && tab === 'lines' && <div className="st-stack" style={{ gap: 8 }}>
          <p className="st-muted st-small">영상에서 한 말이에요. 누르면 그 문장을 빼거나 다시 넣어요. 흐린 문장이 빠진 문장이에요.</p>
          {result.lines.map((l, i) => { const on = keptShare(draft.spans, l.a, l.b) > 0.5; return <button type="button" key={i} className={`st-ed-line${on ? '' : ' is-out'}`} aria-pressed={on}
            onClick={() => change({ spans: on ? without(draft.spans, l.a, l.b) : withBack(draft.spans, l.a, l.b) })}><span className="st-pill st-pill-gray">{clock(l.a)}</span><span>{l.text}</span><em>{on ? '빼기' : '다시 넣기'}</em></button> })}
        </div>}

        {result && draft && tab === 'post' && <div className="st-stack" style={{ gap: 14 }}>
          <div className="st-ed-ask"><b>표지 장면</b>
            <div className="st-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="st-btn st-btn-sm" onClick={() => setEdit(() => ({ cover: toOriginal(pos) }))}><ImageIcon size={15} />지금 보고 있는 장면으로</button>
              <button type="button" className="st-btn st-btn-sm" onClick={() => seek(edit.cover ?? 0)}>표지 장면 보기 ({clock(toMade(edit.cover ?? 0) ?? 0)})</button>
              <button type="button" className="st-btn st-btn-sm" onClick={saveCover}><Download size={15} />표지 이미지 받기</button>
            </div></div>
          <label className="st-ea-wish"><span>캡션 <span className="st-muted st-small">{[...(draft.caption || '')].length}/2200자</span></span>
            <textarea rows={9} maxLength={2200} value={draft.caption || ''} onChange={e => change({ caption: e.target.value })} /></label>
          <button type="button" className="st-btn st-btn-sm" style={{ justifySelf: 'start' }} onClick={() => navigator.clipboard.writeText(draft.caption || '').then(() => toast({ kind: 'done', title: '캡션을 복사했어요' }))}><Copy size={15} />캡션 복사</button>
        </div>}

        {result && tab === 'versions' && <div className="st-stack" style={{ gap: 8 }}>
          <p className="st-muted st-small">만들 때마다 편집본이 하나씩 남아요. 마지막으로 고친 뒤 48시간 동안 되돌릴 수 있어요.</p>
          {[...result.versions].reverse().map(v => <div key={v.n} className="st-ed-part"><span className="st-pill st-pill-gray"><History size={13} />{v.n}차</span><span>{whyOf(v.why)}{v.at && !Number.isNaN(Date.parse(v.at)) ? ` · ${new Date(v.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}</span>
            {v.n === result.n ? <span className="st-pill st-pill-green">지금</span> : <button type="button" className="st-btn st-btn-sm" disabled={sending || active} onClick={() => back(v.n)}>이 편집본으로 되돌리기</button>}</div>)}
        </div>}

        {result && tab !== 'talk' && (dirty || active) && <div className="st-ed-apply">
          {active ? <span><LoaderCircle size={16} className="st-spin" /> {desk.run.status === 'queued' && desk.run.ahead > 0 ? `앞에 ${desk.run.ahead}편이 있어요` : '영상을 다시 만들고 있어요'}</span>
            : <><span>고친 내용이 아직 영상에 들어가지 않았어요.</span>
              <button type="button" className="st-btn st-btn-sm" onClick={() => setDraft({ n: result.n, edit: result.edit, spans: result.spans, caption: result.caption })}>되돌리기</button>
              <button type="button" className="st-btn st-btn-sm st-btn-primary" disabled={sending} onClick={apply}>{sending ? <LoaderCircle size={15} className="st-spin" /> : <Check size={15} />}고친 대로 다시 만들기</button></>}
        </div>}
        {result && tab !== 'talk' && failed && !active && <p className="st-ed-failed">{desk.run.error}</p>}
      </div>
    </div>
    {picking && <ReferencePick chosen={refs} toast={toast} onClose={() => setPicking(false)} onDone={list => { setRefs(list); setPicking(false) }} />}
  </div>
}

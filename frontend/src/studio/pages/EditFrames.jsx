import { useEffect, useMemo, useRef, useState } from 'react'
import { Sparkles, LoaderCircle, Trash2, Copy, Camera, ChevronDown, ChevronUp, X } from 'lucide-react'
import { Core, FRAMES, GROUPS, groupOf, frameById, frameLabel, env, drawFrame, readyPlan, planOnVideo, rechunk, plainText, pictureNotes, closingKinds, closingOn } from '../../../../shared/infotext/index.mjs'
import gmarketFont from '../../../../backend/assets/fonts/GmarketSansBold.otf?url'
import emojiFont from '../../../../backend/assets/fonts/HookEmoji.ttf?url'
import { timeLabel } from '../../lib/demoTimeline'
import { studio, frameWriting } from '../api'

// 편집 틀: a frame puts the title, emphasis, cards and closing on the video in one account's proven look. This file is
// the page's side of it: the gallery (every frame drawn on the student's own picture and words), the preview that
// plays with the video, and 훅ai's writing. The drawing is shared/infotext, the same code the finished video is made with.

// The faces the frames ask for. The server registers the same families from files; the page takes the Korean ones
// from Google Fonts (cut into small pieces, fetched as the letters are used) and the two it has no CDN for from the
// server's own files. A canvas draws with a fallback until a face arrives, so everything is redrawn when one does.
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Black+Han+Sans&family=Nanum+Brush+Script&family=Nanum+Myeongjo:wght@800&family=Instrument+Serif:ital@0;1&display=swap'
let prepared = false
function prepare() {
  if (prepared) return
  prepared = true
  env.canvas = () => document.createElement('canvas')
  // The page's Pretendard is the variable webfont, under that name.
  const base = env.font
  env.font = f => base(f).replace(/\bPretendard\b(?! Variable)/g, '"Pretendard Variable"')
  const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: FONT_CSS })
  document.head.append(link)
  for (const [family, url] of [['GmarketSansBold', gmarketFont], ['Hook Emoji', emojiFont]]) {
    try { const face = new FontFace(family, `url(${url})`); document.fonts.add(face); void face.load().catch(() => {}) } catch { /* the fallback face is drawn */ }
  }
}
// Counts up whenever a face finishes loading, so canvases drawn with a fallback draw again.
function useFontTick() {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    prepare()
    const bump = () => setTick(n => n + 1)
    document.fonts.addEventListener('loadingdone', bump)
    return () => document.fonts.removeEventListener('loadingdone', bump)
  }, [])
  return tick
}

// The picture under a frame: the player's current picture once it has one.
const pictureOf = video => video && video.readyState >= 2 && video.videoWidth ? video : null

// The preview on the player: the frame drawn over the video at the playhead, as the finished video will look.
// face: the speaker's forehead and chin from the scan; subY: the height the student put the subtitle at (null: the
// frame's own, kept off the face). onSubY hears the height the subtitle is actually drawn at.
export function FrameCanvas({ videoRef, frame, decor, cues, clips, pos, total, face = null, subY = null, onSubY }) {
  const canvas = useRef(null)
  const tick = useFontTick()
  const [seen, setSeen] = useState(0)
  const style = useMemo(() => frameById(frame), [frame])
  // tick: which closing a frame can show is read from what it draws, so it is asked again once the faces are in.
  const plan = useMemo(() => { prepare(); return readyPlan({ ...planOnVideo(decor, cues, clips), ...(Number.isFinite(subY) ? { subY } : {}) }, total, style) }, [decor, cues, clips, total, style, subY])
  useEffect(() => {
    const v = videoRef.current; if (!v) return undefined
    const bump = () => setSeen(n => n + 1)
    for (const name of ['loadeddata', 'seeked']) v.addEventListener(name, bump)
    return () => { for (const name of ['loadeddata', 'seeked']) v.removeEventListener(name, bump) }
  }, [videoRef])
  useEffect(() => {
    const el = canvas.current; if (!el || !style) return
    try {
      const drawn = drawFrame(el.getContext('2d'), el.width, el.height, { frame: style, plan, t: pos, duration: total, video: pictureOf(videoRef.current), face })
      if (Number.isFinite(drawn?.subY)) onSubY?.(drawn.subY)
    } catch { /* one bad picture must not stop the player */ }
  }, [style, plan, pos, total, tick, seen, videoRef, face, onSubY])
  return <canvas ref={canvas} className="st-ef-canvas" width={720} height={1280} aria-hidden="true" />
}

// What a frame looks like on this video before 훅ai has written anything: the student's own first words cut to the
// frame's size with one word emphasised, and a title where the frame keeps its title.
function samplePlan(frame, words, decor) {
  const pieces = Core.chunk([{ start: 0, end: 30, text: words || '여기에 내가 한 말이 자막으로 나와요' }], frame.chunk)
  const piece = pieces.find(p => p.t.replace(/\s/g, '').length >= 3) || pieces[0] || { t: '자막' }
  const tokens = piece.t.split(' '), long = tokens.reduce((a, b) => b.length > a.length ? b : a, '')
  const marked = tokens.map(w => w === long ? `[${w}]` : w).join(' ')
  const title = decor?.title?.main || decor?.title?.top ? { ...decor.title, s: 0, e: 30 } : { top: '윗줄 제목', main: '제목이|여기에 나와요', s: 0, e: 30 }
  return readyPlan({ title, subs: [{ s: 0, e: 30, t: marked }] }, 30)
}
function Thumb({ frame, video, words, decor, tick, face, selected, onPick }) {
  const canvas = useRef(null)
  useEffect(() => {
    const el = canvas.current; if (!el) return
    try { drawFrame(el.getContext('2d'), el.width, el.height, { frame, plan: samplePlan(frame, words, decor), t: 4, duration: 30, video: pictureOf(video), face }) } catch { /* left blank */ }
  }, [frame, video, words, decor, tick, face])
  return <button type="button" className="st-ef-thumb" aria-pressed={selected} onClick={onPick} title={frame.blurb}>
    <canvas ref={canvas} width={270} height={480} />
    <span><b>{frame.name}</b>{frameLabel(frame)}</span>
  </button>
}

const CTA = [['', '없음'], ['follow', '팔로우 부탁'], ['comment', '댓글 부탁'], ['end', '끝인사']]
const Field = ({ label, value, onChange, max = 80, placeholder = '' }) => <label className="st-ef-field">{label}<input type="text" value={value || ''} maxLength={max} placeholder={placeholder} onChange={e => onChange(e.target.value)} /></label>

// The 편집 틀 part of the 자막 step. draft.frame is { id, decor } or null; every change is one undoable edit.
export default function FramePanel({ media, draft, edit, words, videoRef, pos, save, toast, face = null }) {
  const tick = useFontTick()
  const current = draft.frame ? frameById(draft.frame.id) : null
  const decor = draft.frame?.decor || {}
  const [open, setOpen] = useState(!current)
  const [group, setGroup] = useState(current ? groupOf(current) : 'base')
  const [quota, setQuota] = useState(null)
  const [writing, setWriting] = useState(false)
  const [details, setDetails] = useState(false)
  useEffect(() => { studio.frameQuota(media.id).then(r => setQuota(r.quota)).catch(() => {}) }, [media.id])
  // The words the thumbnails show: what is being said at the playhead (or the first thing said).
  const sample = useMemo(() => {
    const kept = draft.subtitles.filter(c => draft.clips.some(k => c.start < k.end && c.end > k.start))
    const from = Math.max(0, kept.findIndex(c => c.end > (videoRef.current?.currentTime ?? 0)))
    return kept.slice(from, from + 3).map(c => plainText(c.text)).join(' ')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.subtitles, draft.clips, open, Math.floor(pos)])
  const frames = useMemo(() => FRAMES.filter(f => groupOf(f) === group), [group])

  // Choosing a frame cuts the subtitles to its size on the word times (nothing said is changed) and keeps the
  // other words already written for this video.
  const pick = frame => {
    edit(d => ({ frame: { id: frame.id, decor: d.frame?.decor || {} }, subtitles: rechunk(d.subtitles, words, d.clips, frame.chunk) }))
    setOpen(false)
  }
  const remove = () => edit(d => ({ frame: null, subtitles: d.subtitles.map(c => ({ ...c, text: plainText(c.text) })) }))
  const setDecor = patch => edit(d => ({ frame: { ...d.frame, decor: { ...d.frame.decor, ...patch } } }))
  const setPart = (key, patch) => setDecor({ [key]: { ...(decor[key] || {}), ...patch } })
  const setItem = (key, item, patch) => setDecor({ [key]: decor[key].map(x => x === item ? { ...x, ...patch } : x) })
  const dropItem = (key, item) => setDecor({ [key]: decor[key].filter(x => x !== item) })

  const write = async () => {
    setWriting(true)
    try {
      const revision = await save()
      if (revision === null) return
      const res = await frameWriting(media.id, revision, current.id)
      edit({ subtitles: res.subtitles.map((c, i) => ({ id: c.id || `cue-${i}`, start: c.start, end: c.end, text: c.text })), frame: { id: res.frame, decor: res.decor || {} } })
      setQuota(res.quota); setDetails(true)
      toast({ kind: 'ready', title: '훅ai가 이 틀에 맞춰 글을 썼어요', body: '제목·강조·카드·마무리를 아래에서 고칠 수 있어요. 마음에 안 들면 되돌리기를 누르세요.' })
    } catch (e) {
      toast({ kind: 'failed', title: '훅ai가 글을 쓰지 못했어요', body: e.message })
      studio.frameQuota(media.id).then(r => setQuota(r.quota)).catch(() => {})
    } finally { setWriting(false) }
  }
  const copyCaption = async () => { try { await navigator.clipboard.writeText(decor.caption || ''); toast({ kind: 'ready', title: '캡션을 복사했어요', body: '' }) } catch { /* the text stays selectable */ } }

  // Each frame draws its own kinds of closing; one it cannot show (or that lacks a piece it needs) stays off the video.
  const kinds = useMemo(() => { if (!current) return []; prepare(); return closingKinds(current) }, [current])
  const closing = useMemo(() => current && decor.cta?.kind ? closingOn(current, decor.cta) : null, [current, decor.cta])
  const notes = pictureNotes(decor)
  const cards = (decor.cards || []).filter(c => c.big || c.text || c.left || c.right)
  const canWrite = quota ? quota.allowed : true
  const quotaLine = !quota ? '' : quota.opened ? `이 영상은 훅ai가 ${quota.rewritesLeft}번 더 써 드릴 수 있어요.`
    : quota.usedToday < quota.daily ? `훅ai의 글쓰기는 하루에 영상 ${quota.daily}개까지예요. 오늘 ${quota.daily - quota.usedToday}개 남았어요.`
      : `오늘은 다른 영상에서 훅ai의 글쓰기를 썼어요(하루 영상 ${quota.daily}개). 틀만 입혀서 영상을 받는 건 지금도 돼요.`

  return <section className="st-ef" aria-label="편집 틀">
    <div className="st-ef-head">
      <div><strong>편집 틀</strong><span className="st-muted st-small">{current ? `${current.name} · ${frameLabel(current)}` : '제목·강조·카드·마무리까지 잘 되는 계정의 편집 그대로 입혀요'}</span></div>
      <div className="st-row" style={{ gap: 6 }}>
        {current && <button type="button" className="st-btn st-btn-sm" onClick={remove}><X size={15} />틀 빼기</button>}
        <button type="button" className="st-btn st-btn-sm" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}{current ? '다른 틀 보기' : '틀 고르기'}</button>
      </div>
    </div>

    {open && <>
      <div className="st-ef-tabs" role="tablist">{GROUPS.map(([id, label]) => <button type="button" role="tab" key={id} aria-selected={group === id} onClick={() => setGroup(id)}>{label}<small>{FRAMES.filter(f => groupOf(f) === id).length}</small></button>)}</div>
      <div className="st-ef-grid">{frames.map(f => <Thumb key={f.id} frame={f} video={videoRef.current} words={sample} decor={decor} tick={tick} face={face} selected={current?.id === f.id} onPick={() => pick(f)} />)}</div>
      <p className="st-muted st-small">틀을 누르면 자막이 그 틀의 길이로 다시 나뉘고, 영상에서 바로 볼 수 있어요. 한 말은 바뀌지 않고, 되돌리기로 돌아갈 수 있어요.</p>
    </>}

    {current && <>
      <p className="st-ef-blurb">{current.blurb}</p>
      <div className="st-ef-write">
        <button type="button" className="st-btn st-btn-primary" disabled={writing || !canWrite} onClick={write}>{writing ? <><LoaderCircle size={17} className="st-spin" />훅ai가 영상을 읽고 쓰는 중… (1분쯤)</> : <><Sparkles size={17} />{quota?.opened ? '훅ai에게 다시 맡기기' : '훅ai에게 글 맡기기'}</>}</button>
        <p className="st-muted st-small">제목, 강조할 말, 카드, 마무리, 캡션을 이 틀의 규칙대로 써 드려요. {quotaLine}</p>
      </div>
      <p className="st-muted st-small">직접 강조하려면 자막에서 그 말을 [ ]나 {'{ }'}로 감싸세요. | 는 줄바꿈, // 뒤에 쓴 글은 자막 아래 작은 글자로 나와요.</p>

      <button type="button" className="st-btn st-btn-sm st-ef-more" aria-expanded={details} onClick={() => setDetails(v => !v)}>{details ? <ChevronUp size={15} /> : <ChevronDown size={15} />}화면 글 고치기 (제목·카드·마무리·캡션)</button>
      {details && <div className="st-ef-form">
        <fieldset><legend>제목</legend>
          <Field label="윗줄" value={decor.title?.top} max={60} onChange={v => setPart('title', { top: v })} />
          <Field label="큰 줄" value={decor.title?.main} max={80} placeholder="| 로 줄을 나눠요" onChange={v => setPart('title', { main: v })} />
          <Field label="꼬리표" value={decor.title?.tag} max={30} onChange={v => setPart('title', { tag: v })} />
        </fieldset>
        <fieldset><legend>첫 화면 글자</legend>
          <Field label="큰 글자" value={decor.hook?.text} onChange={v => setPart('hook', { text: v })} />
          <Field label="작은 글자" value={decor.hook?.sub} onChange={v => setPart('hook', { sub: v })} />
        </fieldset>
        {(decor.sections || []).length > 0 && <fieldset><legend>구간 제목</legend>
          {decor.sections.map((x, i) => <div className="st-ef-item" key={i}><span>{timeLabel(x.s)}</span><input type="text" value={x.t} maxLength={60} aria-label={`구간 제목 ${i + 1}`} onChange={e => setItem('sections', x, { t: e.target.value })} /><button type="button" className="st-icon-btn" aria-label="이 구간 제목 지우기" onClick={() => dropItem('sections', x)}><Trash2 size={15} /></button></div>)}
        </fieldset>}
        {cards.length > 0 && <fieldset><legend>카드</legend>
          {cards.map((x, i) => <div className="st-ef-item" key={i}><span>{timeLabel(x.s)}</span>
            {x.left || x.right ? <><input type="text" value={x.left || ''} maxLength={100} aria-label={`카드 ${i + 1} 왼쪽`} onChange={e => setItem('cards', x, { left: e.target.value })} /><input type="text" value={x.right || ''} maxLength={100} aria-label={`카드 ${i + 1} 오른쪽`} onChange={e => setItem('cards', x, { right: e.target.value })} /></>
              : <><input type="text" className="is-big" value={x.big || ''} maxLength={24} aria-label={`카드 ${i + 1} 큰 글자`} onChange={e => setItem('cards', x, { big: e.target.value })} /><input type="text" value={x.text || ''} maxLength={80} aria-label={`카드 ${i + 1} 설명`} onChange={e => setItem('cards', x, { text: e.target.value })} /></>}
            <button type="button" className="st-icon-btn" aria-label="이 카드 지우기" onClick={() => dropItem('cards', x)}><Trash2 size={15} /></button></div>)}
        </fieldset>}
        {notes.length > 0 && <fieldset><legend>사진을 넣으면 좋은 곳</legend>
          <ul className="st-ef-notes">{notes.map((n, i) => <li key={i}><Camera size={15} /><span>{timeLabel(n.s)}</span>{n.need}</li>)}</ul>
          <p className="st-muted st-small">영상에는 나오지 않는 안내예요. 여기에 사진을 넣는 기능은 준비 중이라, 지금은 캡컷 같은 앱에서 이 순간에 넣어 주세요.</p>
        </fieldset>}
        <fieldset><legend>마무리</legend>
          <label className="st-ef-field">종류<select value={decor.cta?.kind || ''} onChange={e => e.target.value ? setPart('cta', { kind: e.target.value }) : setDecor({ cta: undefined })}>{CTA.filter(([id]) => !id || kinds.includes(id) || id === decor.cta?.kind).map(([id, label]) => <option key={id} value={id}>{label}{id && !kinds.includes(id) ? ' (이 틀에는 없음)' : ''}</option>)}</select></label>
          {closing && !closing.shown && <p className="st-ef-warn">{closing.lacks === 'kind' ? `이 틀은 ${CTA.filter(([id]) => kinds.includes(id)).map(([, label]) => label).join(', ') || '마무리 화면'}만 그려서, 지금 마무리는 영상에 나오지 않아요.`
            : closing.lacks === 'keyword' ? '댓글 단어를 넣으면 마무리가 영상에 나와요.' : '계정 이름을 넣으면 마무리가 영상에 나와요.'}</p>}
          {decor.cta?.kind && <>
            {decor.cta.kind === 'comment' && <Field label="댓글 단어" value={decor.cta.keyword} max={24} onChange={v => setPart('cta', { keyword: v })} />}
            <Field label="계정 이름" value={decor.cta.handle} max={40} onChange={v => setPart('cta', { handle: v })} />
            <Field label="한마디" value={decor.cta.text} max={100} onChange={v => setPart('cta', { text: v })} />
          </>}
        </fieldset>
        <fieldset><legend>캡션</legend>
          <textarea className="st-ef-caption" rows={6} maxLength={2200} value={decor.caption || ''} placeholder="훅ai에게 글을 맡기면 영상에 맞는 캡션도 함께 써 드려요." onChange={e => setDecor({ caption: e.target.value })} />
          {decor.caption && <button type="button" className="st-btn st-btn-sm" onClick={copyCaption}><Copy size={15} />캡션 복사</button>}
        </fieldset>
        <p className="st-muted st-small">틀마다 쓰는 칸이 달라서, 채워도 이 틀에서는 안 보이는 칸이 있을 수 있어요.</p>
      </div>}
    </>}
  </section>
}

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Upload as Tus } from 'tus-js-client'
import { UploadCloud, Film, ArrowRight, Clock3, CheckCircle2, TriangleAlert, LoaderCircle, Scissors, Clapperboard, Eye, Download, Wand2, MessageCircle, CircleDashed, X, Play, ChevronUp, ChevronDown } from 'lucide-react'
import { useStudio } from '../context'
import { studio, when } from '../api'
import HookLoader from '../HookLoader'
import VideoProject from './VideoProject'

const EditDesk = lazy(() => import('./EditDesk'))

// 영상 편집 (Studio 2): upload once, and 훅ai checks the video against the plan, suggests cuts and builds the subtitles in one pass.
const STAGES = [['reading_video', '영상 읽는 중'], ['transcribing', '말 받아쓰는 중'], ['reviewing_content', '훅ai가 영상 보는 중'], ['finding_safe_cuts', '자를 곳 찾는 중']]
const MAX_BYTES = 300 * 1024 * 1024
const TYPES = ['video/mp4', 'video/quicktime', 'video/webm']
const active = job => job && ['queued', 'running'].includes(job.status)
const chosen = f => !f ? null : f.custom ? f.custom : f.options?.[f.chosen ?? 0] ?? null
const planCaption = s => { const c = s?.caption?.edited || chosen(s?.caption); return c ? `${c.text || ''}${c.hashtags?.length ? `\n\n${c.hashtags.map(t => `#${t}`).join(' ')}` : ''}` : '' }

// Puts the file up (it resumes if the connection drops) and gives back the video's project.
async function sendVideo(file, onProgress, holder) {
  const project = await studio.createMedia({ filename: file.name, size: file.size, mimeType: file.type, clientUploadId: crypto.randomUUID(), rightsConfirmed: true, purpose: 'media-analyze', studio: true })
  if (project.job) return project
  onProgress(0)
  await new Promise((resolve, reject) => {
    const upload = new Tus(file, { endpoint: project.upload.endpoint, chunkSize: 6 * 1024 * 1024, retryDelays: [0, 2000, 5000, 10000, 20000], removeFingerprintOnSuccess: true,
      fingerprint: async () => `creator-${project.id}`, headers: { 'x-signature': project.upload.token },
      metadata: { bucketName: project.upload.bucket, objectName: project.upload.path, contentType: file.type, cacheControl: '3600' },
      onProgress: (sent, total) => onProgress(Math.round(sent / total * 100)), onError: reject, onSuccess: resolve })
    holder.current = upload
    upload.findPreviousUploads().then(prev => { if (prev[0]) upload.resumeFromPreviousUpload(prev[0]); upload.start() }).catch(reject)
  })
  return project
}
// How long a chosen file runs, read on this computer (null when the browser cannot open it).
const secondsOf = file => new Promise(done => {
  const v = document.createElement('video'), url = URL.createObjectURL(file), end = value => { URL.revokeObjectURL(url); done(value) }
  v.preload = 'metadata'; v.onloadedmetadata = () => end(Number.isFinite(v.duration) ? v.duration : null); v.onerror = () => end(null); v.src = url
})
const KeepCard = () => <div className="st-ve-keep-card">
  <strong>⏳ 올린 영상은 48시간 동안만 보관돼요</strong>
  <p>'가장 좋은 릴스는 오늘 올린 릴스다'라는 말… 들어보셨나요? 🤔<br />완벽하게 다듬느라 미루는 영상보다, 오늘 올린 영상 한 편이 훨씬 많은 걸 알려줘요.</p>
  <p>그러니 48시간이 지나기 전에 후다닥 편집해서 바로 올려 보세요! 원본은 사라져도, 올린 영상은 피드에 남으니까요 😉</p>
  <span className="st-muted st-small">완성 영상은 7일 동안 다시 받을 수 있어요 · 올린 영상은 나만 볼 수 있어요</span>
</div>

// ----- 통째로 맡기기만 있는 편집 (the accounts whose videos a Mac edits): upload, say what you want, get the finished video -----
// 영상 여러 개 한 번에 (실무진 피드백, 2026-12-21): several clips are put up one after another and joined, in the order
// shown, into one video before 훅ai edits it.
const MAX_CLIPS = 10, MAX_TOTAL = 300
function HandOverStart({ onUploaded }) {
  const { toast } = useStudio()
  const [files, setFiles] = useState([])
  const [drag, setDrag] = useState(false)
  const [rights, setRights] = useState(false)
  const [progress, setProgress] = useState(null)
  const [busy, setBusy] = useState(false)
  const uploadRef = useRef(null)
  useEffect(() => () => { void uploadRef.current?.abort() }, [])
  const total = files.reduce((t, f) => t + (f.seconds || 0), 0)
  const choose = async list => {
    const picked = [...(list || [])]
    if (!picked.length) return
    const bad = () => toast({ kind: 'failed', title: '올릴 수 없는 영상이 있어요', body: '300MB 이하 MP4·MOV·WebM 영상을 골라 주세요. 여러 개를 합치면 모두 합해 5분 이하여야 해요.' })
    const next = [...files]
    let sum = total
    for (const f of picked) {
      if (!TYPES.includes(f.type) || f.size > MAX_BYTES) { bad(); continue }
      const seconds = await secondsOf(f)
      if ((seconds || 0) + sum > MAX_TOTAL + 0.5) { bad(); continue }
      if (next.length >= MAX_CLIPS) { toast({ kind: 'failed', title: `영상은 한 번에 ${MAX_CLIPS}개까지예요` }); break }
      next.push({ file: f, seconds, key: `${f.name}-${f.size}-${f.lastModified}-${Math.random()}` }); sum += seconds || 0
    }
    setFiles(next)
  }
  const move = (i, by) => setFiles(list => { const n = [...list], j = i + by; if (j < 0 || j >= n.length) return list; [n[i], n[j]] = [n[j], n[i]]; return n })
  const drop = i => setFiles(list => list.filter((_, k) => k !== i))
  const start = async () => {
    if (!files.length || !rights || busy) return
    setBusy(true)
    try {
      const ids = []
      for (const [i, item] of files.entries()) {
        const project = await sendVideo(item.file, p => setProgress({ i, p }), uploadRef)
        ids.push(project.id)
      }
      if (ids.length > 1) await studio.deskClips(ids[0], ids.slice(1))
      onUploaded(ids[0])
    } catch (e) { toast({ kind: 'failed', title: '영상을 올리지 못했어요', body: e.message }) } finally { setBusy(false); setProgress(null) }
  }
  const mmss = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`
  return <section className="st-card st-stack st-ve-start">
    <div><h3>영상을 올리면 훅ai가 통째로 편집해요</h3><p className="st-muted">자를 곳, 자막, 화면에 올릴 글과 효과까지 훅ai가 정해서 완성 영상으로 돌려드려요. 여러 개를 올리면 순서대로 이어서 한 편으로 편집해요.</p></div>
    <label className={`st-ve-drop${drag ? ' is-drag' : ''}${files.length ? ' has-file' : ''}`} onDragOver={e => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)} onDrop={e => { e.preventDefault(); setDrag(false); void choose(e.dataTransfer.files) }}>
      {files.length ? <Film size={40} /> : <UploadCloud size={40} />}
      <strong>{files.length ? `영상 ${files.length}개 · 모두 ${mmss(total)}` : '여기를 눌러 영상 고르기'}</strong>
      <span>{files.length ? '더 넣으려면 다시 누르세요 · 아래에서 순서를 바꿀 수 있어요' : `또는 영상 파일을 여기로 끌어다 놓으세요 · 여러 개 가능(${MAX_CLIPS}개까지) · MP4·MOV·WebM · 모두 합해 5분 이하`}</span>
      <input type="file" multiple accept={TYPES.join(',')} onChange={e => { void choose(e.target.files); e.target.value = '' }} aria-label="영상 파일" />
    </label>
    {files.length > 0 && <ol className="st-ve-files">{files.map((item, i) => <li key={item.key}>
      <span className="st-ve-files-n">{i + 1}</span>
      <span className="st-ve-files-name">{item.file.name}<small>{item.seconds ? mmss(item.seconds) : ''} · {(item.file.size / 1024 / 1024).toFixed(1)}MB</small></span>
      {files.length > 1 && <><button type="button" className="st-icon-btn" aria-label="앞으로" disabled={busy || i === 0} onClick={() => move(i, -1)}><ChevronUp size={18} /></button>
        <button type="button" className="st-icon-btn" aria-label="뒤로" disabled={busy || i === files.length - 1} onClick={() => move(i, 1)}><ChevronDown size={18} /></button></>}
      <button type="button" className="st-icon-btn" aria-label="빼기" disabled={busy} onClick={() => drop(i)}><X size={18} /></button>
    </li>)}</ol>}
    <label className="st-ve-consent"><input type="checkbox" checked={rights} onChange={e => setRights(e.target.checked)} />직접 찍었거나 편집할 권한이 있는 영상이에요</label>
    <button type="button" className="st-btn st-btn-primary st-btn-lg" disabled={!files.length || !rights || busy} onClick={start}>
      {busy ? <><LoaderCircle size={20} className="st-spin" />{progress ? `${files.length > 1 ? `영상 ${progress.i + 1}/${files.length} ` : '영상 '}올리는 중 ${progress.p}%` : '보내는 중…'}</> : <>{files.length > 1 ? `영상 ${files.length}개 올리고 맡기러 가기` : '영상 올리고 맡기러 가기'}<ArrowRight size={20} /></>}</button>
    <ol className="st-sources-how st-ve-how">
      <li><UploadCloud size={20} /><span><b>찍은 영상 올리기</b>자르거나 다듬지 않은 원본 그대로 올리면 돼요. 여러 개로 나눠 찍었으면 한 번에 다 올리세요.</span></li>
      <li><Wand2 size={20} /><span><b>원하는 느낌 말하기</b>말로 적거나, 이렇게 편집해 달라고 레퍼런스 영상을 골라요. 안 적어도 돼요.</span></li>
      <li><MessageCircle size={20} /><span><b>완성 영상 받고, 대화로 고치기</b>고칠 장면을 보여 주며 말하면 훅ai가 다시 편집해요. 자막 글자는 직접 고칠 수도 있어요.</span></li>
    </ol>
    <KeepCard />
  </section>
}

// The videos uploaded lately and where each stands; one that 훅ai is editing is looked at again every few seconds.
const STATE = { new: ['아직 안 맡겼어요', CircleDashed, ''], working: ['훅ai가 편집하는 중', LoaderCircle, 'st-spin'], done: ['완성', CheckCircle2, 'st-ve-ok'], failed: ['편집하지 못했어요', TriangleAlert, 'st-ve-bad'] }
function HandOverList({ onOpen }) {
  const [videos, setVideos] = useState(null)
  const load = useCallback(() => studio.deskVideos().then(d => setVideos(d.videos || [])).catch(() => setVideos(v => v || [])), [])
  useEffect(() => { load() }, [load])
  const working = videos?.some(v => v.state === 'working')
  useEffect(() => { if (!working) return undefined; const timer = setInterval(load, 6000); return () => clearInterval(timer) }, [working, load])
  if (!videos?.length) return null
  return <section className="st-card st-stack"><h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Clock3 size={20} style={{ color: 'var(--st-accent)', flex: 'none' }} />최근에 올린 영상</h3>
    <div className="st-ve-recent">{videos.map(v => { const [label, Icon, tone] = STATE[v.state] || STATE.new; return <button type="button" key={v.id} onClick={() => onOpen(v.id)}>
      <Icon size={20} className={tone} />
      <span><strong>{v.name}</strong><small>{when(v.createdAt)} · {label}{v.joined ? ` · 영상 ${v.joined + 1}개` : ''}{v.state === 'done' && v.n > 1 ? ` · ${v.n}차 편집본` : ''}</small></span><ArrowRight size={18} /></button> })}</div>
  </section>
}

// One video on the hand-over screen, opened by its own id (no check of the video comes first).
function HandOverVideo({ id }) {
  const { go, toast } = useStudio()
  const [media, setMedia] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { studio.media(id).then(setMedia).catch(e => setError(e.message)) }, [id])
  if (error) return <section className="st-card st-stack"><h3>영상을 열지 못했어요</h3><p>{error}</p><button type="button" className="st-btn" onClick={() => go('edit')}>영상 목록으로</button></section>
  if (!media) return <p className="st-muted">영상을 불러오는 중…</p>
  return <Suspense fallback={<p className="st-muted">불러오는 중…</p>}><EditDesk media={media} toast={toast} onBack={() => go('edit')} /></Suspense>
}

function StartForm({ onStarted }) {
  const { toast } = useStudio()
  const [file, setFile] = useState(null)
  const [drag, setDrag] = useState(false)
  const [plans, setPlans] = useState([])
  const [planId, setPlanId] = useState('')
  const [caption, setCaption] = useState('')
  const [rights, setRights] = useState(false)
  const [progress, setProgress] = useState(null)
  const [busy, setBusy] = useState(false)
  const uploadRef = useRef(null)
  useEffect(() => { studio.sessions().then(d => setPlans((d.sessions || []).filter(s => s.format !== 'carousel' && ['script', 'filming', 'caption', 'done'].includes(s.stage)))).catch(() => {}) }, [])
  useEffect(() => () => { void uploadRef.current?.abort() }, [])
  const pickPlan = async id => {
    setPlanId(id)
    if (!id) return
    try { const d = await studio.session(id); const text = planCaption(d.session); if (text && !caption.trim()) setCaption(text) } catch { /* the caption stays as typed */ }
  }
  const choose = f => {
    if (!f) return
    if (!TYPES.includes(f.type) || f.size > MAX_BYTES) return toast({ kind: 'failed', title: '올릴 수 없는 영상이에요', body: '300MB 이하 MP4·MOV·WebM 영상(5분 이하)을 골라주세요.' })
    setFile(f)
  }
  const start = async () => {
    if (!file || !rights || busy) return
    setBusy(true)
    try {
      const project = await sendVideo(file, setProgress, uploadRef)
      const job = await studio.analyzeMedia(project.id, { feedbackCaption: caption, ...(planId ? { planId } : {}) })
      onStarted(job)
    } catch (e) { toast({ kind: 'failed', title: '영상을 보내지 못했어요', body: e.message }) } finally { setBusy(false); setProgress(null) }
  }
  return <section className="st-card st-stack st-ve-start">
    <div><h3>찍은 영상을 올려주세요</h3><p className="st-muted">훅ai가 영상을 보고 고칠 점을 알려주고, 자를 곳과 자막까지 한 번에 준비해요.</p></div>
    <KeepCard />
    <label className={`st-ve-drop${drag ? ' is-drag' : ''}${file ? ' has-file' : ''}`} onDragOver={e => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)} onDrop={e => { e.preventDefault(); setDrag(false); choose(e.dataTransfer.files?.[0]) }}>
      {file ? <Film size={40} /> : <UploadCloud size={40} />}
      <strong>{file ? file.name : '여기를 눌러 영상 고르기'}</strong>
      <span>{file ? `${(file.size / 1024 / 1024).toFixed(1)}MB · 다른 영상으로 바꾸려면 다시 누르세요` : '또는 영상 파일을 여기로 끌어다 놓으세요 · MP4·MOV·WebM · 5분 이하 · 300MB 이하'}</span>
      <input type="file" accept={TYPES.join(',')} onChange={e => choose(e.target.files?.[0])} aria-label="영상 파일" />
    </label>
    <div className="st-field"><label>어떤 기획안으로 찍었나요? <small>고르면 기획한 대본과 비교해서 점검하고, 자막 오타도 대본으로 고칠 수 있어요</small></label>
      <select className="st-input" value={planId} onChange={e => pickPlan(e.target.value)}>
        <option value="">기획안 없이 점검하기</option>
        {plans.map(p => <option key={p.id} value={p.id}>{p.title || '제목 없는 기획안'}</option>)}
      </select></div>
    <div className="st-field"><label>올릴 캡션 <small>선택 · 적으면 캡션도 함께 봐드려요</small></label>
      <textarea className="st-textarea" style={{ minHeight: 110 }} value={caption} onChange={e => setCaption(e.target.value)} maxLength={5000} placeholder="인스타그램에 함께 올릴 글을 붙여 넣어 주세요" /></div>
    <label className="st-ve-consent"><input type="checkbox" checked={rights} onChange={e => setRights(e.target.checked)} />직접 찍었거나 편집할 권한이 있는 영상이에요</label>
    <button type="button" className="st-btn st-btn-primary st-btn-lg" disabled={!file || !rights || busy} onClick={start}>
      {busy ? <><LoaderCircle size={20} className="st-spin" />{progress !== null ? `영상 올리는 중 ${progress}%` : '보내는 중…'}</> : <>훅ai에게 점검받기<ArrowRight size={20} /></>}</button>
  </section>
}

function RecentList({ onOpen }) {
  const [jobs, setJobs] = useState(null)
  useEffect(() => { studio.jobs().then(d => setJobs((d.jobs || []).filter(j => j.purpose === 'studio'))).catch(() => setJobs([])) }, [])
  if (!jobs?.length) return null
  return <section className="st-card st-stack"><h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Clock3 size={20} style={{ color: 'var(--st-accent)', flex: 'none' }} />최근에 점검한 영상</h3>
    <div className="st-ve-recent">{jobs.slice(0, 8).map(j => <button type="button" key={j.id} onClick={() => onOpen(j)}>
      {j.status === 'completed' ? <CheckCircle2 size={20} className="st-ve-ok" /> : j.status === 'failed' ? <TriangleAlert size={20} className="st-ve-bad" /> : <LoaderCircle size={20} className="st-spin" />}
      <span><strong>{j.plan?.title || '기획안 없이 올린 영상'}</strong><small>{when(j.createdAt)} · {j.status === 'completed' ? '점검 끝' : j.status === 'failed' ? '실패' : '점검 중'}</small></span><ArrowRight size={18} /></button>)}</div>
  </section>
}

function Progress({ job, onDone }) {
  const [current, setCurrent] = useState(job)
  useEffect(() => {
    let timer, alive = true
    const poll = async () => { try { const next = await studio.job(job.id); if (!alive) return; setCurrent(next); if (active(next)) timer = setTimeout(poll, 3000); else onDone(next) } catch { if (alive) timer = setTimeout(poll, 6000) } }
    timer = setTimeout(poll, 1500)
    return () => { alive = false; clearTimeout(timer) }
  }, [job.id, onDone])
  const index = Math.max(0, STAGES.findIndex(([id]) => id === current.stage))
  return <HookLoader title="훅ai가 영상을 보는 중" stages={STAGES.map(([, label]) => label)} stageIndex={index} startedAt={current.createdAt} note="보통 1~3분 걸려요. 이 화면을 떠나도 계속 진행되고, '최근에 점검한 영상'에서 다시 열 수 있어요." />
}

// 영상 소스: footage students can use in their videos, from the shared Google Drive folder. Previews play here; downloads open Drive.
const driveThumb = id => `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w480`
const driveFile = id => `https://drive.google.com/file/d/${encodeURIComponent(id)}`
function SourcePreview({ item, onClose }) {
  useEffect(() => { const onKey = e => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey) }, [onClose])
  useEffect(() => { const previous = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = previous } }, [])
  return <div className="st-modal" role="dialog" aria-modal="true" aria-label={`${item.name} 미리보기`} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className="st-source-preview">
      <button type="button" className="st-icon-btn st-player-close" aria-label="닫기" onClick={onClose}><X size={20} /></button>
      <div className="st-source-frame">{item.kind === 'image' ? <img src={driveThumb(item.id).replace('sz=w480', 'sz=w1600')} alt={item.name} /> : <iframe src={`${driveFile(item.id)}/preview`} title={item.name} allow="autoplay; fullscreen" allowFullScreen />}</div>
      <div className="st-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <span className="st-small st-muted" style={{ wordBreak: 'break-all' }}>{item.name}</span>
        <a className="st-btn st-btn-primary" href={`${driveFile(item.id)}/view`} target="_blank" rel="noreferrer"><Download size={18} />내려받기</a>
      </div>
    </div>
  </div>
}
function SourcesPanel() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [group, setGroup] = useState(0)
  const [open, setOpen] = useState(null)
  useEffect(() => { studio.videoSources().then(setData).catch(e => setError(e.message)) }, [])
  const close = useCallback(() => setOpen(null), [])
  const groups = data?.groups || []
  const items = groups[group]?.items || []
  return <section className="st-card st-stack st-sources">
    <div className="st-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}><h3>영상 소스</h3>{data?.folderUrl && <a className="st-btn st-btn-soft" href={data.folderUrl} target="_blank" rel="noreferrer"><Download size={16} />폴더 전체 열기</a>}</div>
    <p>영상 만들 때 바로 가져다 쓸 수 있는 영상 소스입니다. 직접 찍기 어려운 장면도 소스로 채우면 영상이 훨씬 풍성해집니다.</p>
    <ol className="st-sources-how">
      <li><Eye size={20} /><span><b>훅ai에서 미리보기</b>소스를 눌러 어떤 장면인지 바로 확인해 주세요.</span></li>
      <li><Download size={20} /><span><b>마음에 들면 내려받기</b>'내려받기'를 누르면 구글 드라이브가 열립니다. 거기서 오른쪽 위 내려받기 버튼으로 파일을 받아 주세요.</span></li>
    </ol>
    {error ? <div className="st-error" role="alert">{error}</div>
      : !data ? <p className="st-muted">불러오는 중…</p>
      : !groups.length ? <div className="st-empty"><strong>아직 올라온 소스가 없습니다</strong><span>소스가 준비되면 여기에서 미리보고 내려받을 수 있습니다.</span></div>
      : <>
        {groups.length > 1 && <div className="st-chips" role="tablist" aria-label="소스 종류">{groups.map((g, i) => <button key={g.name} type="button" role="tab" className="st-chip" aria-selected={group === i} aria-pressed={group === i} onClick={() => setGroup(i)}>{g.name} {g.items.length}</button>)}</div>}
        <ul className="st-source-grid">{items.map(item => <li key={item.id}>
          <button type="button" className="st-source-card" onClick={() => setOpen(item)} aria-label={`${item.name} 미리보기`}>
            <img src={driveThumb(item.id)} alt="" loading="lazy" />
            {item.kind === 'video' && <span className="st-source-play"><Play size={18} /></span>}
          </button>
        </li>)}</ul>
      </>}
    {open && <SourcePreview item={open} onClose={close} />}
  </section>
}

export default function EditPage({ jobId, tab, videoId }) {
  const { go, features } = useStudio()
  // Where a Mac edits the videos, editing is handing a video over and nothing else: no check first, no cutting by hand.
  const handOver = Boolean(features?.macEdit)
  const [job, setJob] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { if (!jobId) return; studio.job(jobId).then(setJob).catch(e => setError(e.message)) }, [jobId])
  const open = j => go('edit', { job: j.id })
  if (handOver && videoId) return <HandOverVideo key={videoId} id={videoId} />
  if (jobId && error) return <div className="st-error" role="alert">{error}</div>
  if (jobId && !job) return <p className="st-muted">불러오는 중…</p>
  if (jobId && active(job)) return <Progress job={job} onDone={setJob} />
  if (jobId && job.status === 'failed') return <section className="st-card st-stack"><h3>점검하지 못했어요</h3><p>{job.error?.message || '잠시 후 다시 시도해주세요.'}</p><button type="button" className="st-btn" onClick={() => go('edit')}>다른 영상 올리기</button></section>
  if (jobId && job.status === 'completed') return <VideoProject job={job} />
  const sources = tab === 'sources'
  return <div className="st-stack" style={{ maxWidth: 920 }}>
    <div className="st-chips" role="tablist" aria-label="영상 편집 메뉴">
      <button type="button" role="tab" className="st-chip" aria-selected={!sources} aria-pressed={!sources} onClick={() => go('edit')}>{handOver ? <Wand2 size={16} /> : <Scissors size={16} />}{handOver ? '영상 맡기기' : '내 영상 편집'}</button>
      <button type="button" role="tab" className="st-chip" aria-selected={sources} aria-pressed={sources} onClick={() => go('edit', { tab: 'sources' })}><Clapperboard size={16} />영상 소스</button>
    </div>
    {sources ? <SourcesPanel /> : handOver ? <><HandOverStart onUploaded={id => go('edit', { video: id })} /><HandOverList onOpen={id => go('edit', { video: id })} /></>
      : <><StartForm onStarted={open} /><RecentList onOpen={open} /></>}
  </div>
}

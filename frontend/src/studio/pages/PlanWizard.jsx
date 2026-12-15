import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, Check, Paperclip, RotateCcw, Send, Sparkles, Printer, Save, X, MessageSquareText, ChevronUp, PanelRightClose, GripVertical, ChevronDown, History, ScanSearch, Star, Play, Plus, GalleryHorizontalEnd, BookOpen } from 'lucide-react'
import { useStudio } from '../context'
import { toTop } from '../scroll'
import { studio, stagesFor, SLOT_LABELS, readMaterials } from '../api'
import { CoverStage, BodyStage, SlidesStage, CaptionStage as CarouselCaptionStage } from './CarouselStages'
import { DesignStage } from './CarouselDesign'
import { CarouselProposal, CarouselDone } from './CarouselDone'
import { AttachButton, AttachChips } from '../Attachments'
import HookLoader from '../HookLoader'
import { waitReason } from '../waitLines'
import { CopyButton } from './ReferenceDetail'
import HookAvatar from '../HookAvatar'
import ChatWaitLine from '../ChatWait'
import VoiceButton from '../VoiceButton'
import { estimateLineSeconds } from '../../lib/scriptText'

// Stages a student may skip: the script is the plan itself (filming and caption are written from it), and the topic feeds every stage.
const SKIPPABLE = new Set(['thumbnail', 'filming', 'caption'])
// A carousel's stages each build on the one before, so none is skipped.
const NO_SKIP = new Set()
const CAROUSEL_SLOTS = { structure: '구성', design: '디자인', caption: '캡션' }
// Wide screens dock the chat to the right edge (open by default, folds away); narrow screens use a bottom sheet.
const wide = () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1101px)').matches
const GEN_STAGES = ['재료 모으는 중', '훅ai가 쓰는 중', '정리하는 중']
// The gauge follows what the server says 훅ai is doing; without that word (an older job, a carousel) it follows the clock.
const DOING_STAGE = { research: 0, writing: 1, checking: 2, rewriting: 2 }
const genStage = (doing, elapsed) => DOING_STAGE[doing] ?? (elapsed < 5 ? 0 : elapsed < 60 ? 1 : 2)
const mergeMessages = (a, b) => { const seen = new Set(a.map(m => m.id)); return [...a, ...b.filter(m => !seen.has(m.id))] }
const chosenOf = f => f ? (f.custom ? { text: f.custom, custom: true } : f.options?.[f.chosen ?? 0]) : null

function useDebouncedSave(fn, delay = 700) {
  const timer = useRef(null)
  return useCallback((...args) => { clearTimeout(timer.current); timer.current = setTimeout(() => fn(...args), delay) }, [fn, delay])
}

const OPTION_NAME = ['A안', 'B안', 'C안', 'D안', 'E안']
// 훅ai sometimes numbers its own labels ("1안: …"); the letter pill already says which one it is.
const optionTitle = label => String(label || '').replace(/^\s*[0-9A-Za-z]\s*안\s*[-:：.]?\s*/, '')

// ---------- chat ----------
const STAGE_NAME = { thumbnail: '썸네일 카피', hook: '첫 문장', script: '대본', filming: '촬영·편집', caption: '캡션' }
// A 촬영·편집 revision replaces the whole plan, so its preview shows only what would be different: the scenes and the
// setting lines that change, as they will read. (The plan it replaces is on the screen beside the chat; old and new
// together made a card of twenty long rows.)
const FILMING_LINES = [['장소', f => f.location], ['준비물', f => (f.props || []).join(', ')], ['카메라', f => f.camera], ['조명', f => f.lighting], ['편집 방향', f => f.editing],
  ['자막 스타일', f => f.editingPlan?.subtitleStyle], ['컷·템포', f => f.editingPlan?.cuts], ['전환', f => f.editingPlan?.transitions], ['효과', f => f.editingPlan?.effects], ['사운드', f => f.editingPlan?.sound],
  ['촬영 전 체크', f => (f.checklist || []).join('\n')], ['편집 체크', f => (f.editingPlan?.checklist || []).join('\n')]]
const sceneText = s => s ? [s.shot, s.action, s.onScreen && `자막: ${s.onScreen}`].filter(Boolean).join('\n') : ''
function FilmingProposal({ proposal, session, applied, onApply }) {
  const now = session.filming || {}, next = proposal.value || {}
  const scenes = (next.storyboard || []).map((s, i) => ({ label: `장면 #${i + 1}`, before: sceneText(now.storyboard?.[i]), after: sceneText(s) }))
  const gone = (now.storyboard || []).slice(scenes.length).map((s, i) => ({ label: `장면 #${scenes.length + i + 1}`, before: sceneText(s), after: '' }))
  const rows = [...scenes, ...gone, ...FILMING_LINES.map(([label, read]) => ({ label, before: read(now) || '', after: read(next) || '' }))].filter(r => r.before !== r.after)
  return <div className="st-proposal">
    <strong>촬영·편집 수정안 · {proposal.summary || '미리보기'}</strong>
    <div className="st-proposal-card st-diff" style={{ maxHeight: 360, overflowY: 'auto' }}>{rows.length ? rows.map(r => <div key={r.label} style={{ whiteSpace: 'pre-wrap' }}><em className="st-muted st-small" style={{ fontStyle: 'normal' }}>{r.label}</em>{r.after ? <span>{r.after}</span> : <span className="st-muted st-small">빠져요</span>}</div>)
      : <div>지금 기획과 달라진 곳이 없어요.</div>}</div>
    <div className="st-row">{applied ? <span className="st-pill st-pill-green"><Check size={14} /> 적용됨</span> : rows.length > 0 && <button type="button" className="st-btn st-btn-primary st-btn-sm" onClick={onApply}><Check size={16} />이 수정 적용</button>}
      {!applied && rows.length > 0 && <span className="st-muted st-small">적용하면 아래 촬영·편집 기획이 이 내용으로 바뀌어요</span>}</div>
  </div>
}
// A 훅ai revision is previewed against the current version: changed lines show old → new, then 이대로 적용.
function ProposalPreview({ proposal, session, applied, onApply }) {
  if (proposal.stage === 'filming') return <FilmingProposal proposal={proposal} session={session} applied={applied} onApply={onApply} />
  // A script revision names its version when the student pointed at one that is not open (proposal.option).
  const open = session.script?.chosen ?? 0, at = proposal.stage === 'script' && Number.isInteger(proposal.option) && session.script?.options?.[proposal.option] ? proposal.option : open
  const versionName = proposal.stage === 'script' && (session.script?.options?.length || 0) > 1 ? ` (${OPTION_NAME[at]})` : ''
  const current = proposal.stage === 'script' ? ((at === open && session.script?.edited) || session.script?.options?.[at]?.lines || [])
    : proposal.stage === 'caption' ? (session.caption?.edited || session.caption?.options?.[session.caption?.chosen ?? 0])?.text
    : proposal.stage === 'thumbnail' ? (session.thumbnail?.custom || session.thumbnail?.options?.[session.thumbnail?.chosen ?? 0]?.text)
    : (session.hook?.custom || session.hook?.options?.[session.hook?.chosen ?? 0]?.spoken)
  // A part the plan does not have yet (its stage was skipped): the revision is shown all the same, and applying it adds the part.
  const exists = Boolean(session[proposal.stage])
  const copyText = proposal.lines ? proposal.lines.map(l => l.spoken).join('\n') : [proposal.text, (proposal.hashtags || []).map(t => `#${t}`).join(' ')].filter(Boolean).join('\n\n')
  return <div className="st-proposal">
    <strong>{STAGE_NAME[proposal.stage]} {exists ? '수정안' : '새로 쓴 안'}{versionName} · {proposal.summary || '미리보기'}</strong>
    {proposal.lines ? <div className="st-proposal-card st-diff">{proposal.lines.map((l, i) => { const before = current[i]?.spoken; const changed = exists && before !== l.spoken
      return <div key={i} className={changed ? 'is-changed' : ''}>{changed && before && <s>{before}</s>}<span>{l.spoken}</span></div> })}
      {current.length > proposal.lines.length && current.slice(proposal.lines.length).map((l, i) => <div key={`d${i}`} className="is-changed"><s>{l.spoken}</s><span className="st-muted st-small">삭제</span></div>)}</div>
      : <div className="st-proposal-card st-diff"><div className={exists ? 'is-changed' : ''} style={{ whiteSpace: 'pre-wrap' }}>{current && current !== proposal.text && <s>{current}</s>}<span>{proposal.text}</span></div>{proposal.hashtags?.length > 0 && <span className="st-muted st-small">{proposal.hashtags.map(t => `#${t}`).join(' ')}</span>}</div>}
    {/* What 훅ai wrote can always be taken as it is, whether or not it goes into the plan. */}
    <div className="st-row">{applied ? <span className="st-pill st-pill-green"><Check size={14} /> 적용됨</span> : <button type="button" className="st-btn st-btn-primary st-btn-sm" onClick={onApply}><Check size={16} />{exists ? '이 수정 적용' : '기획안에 넣기'}</button>}
      <CopyButton text={copyText} />{exists && <span className="st-muted st-small">적용 전 버전은 '저장 내역'에 남아요</span>}</div>
  </div>
}

function ChatPanel({ session, messages, pending, busy, onSend, onPickTopic, onApply, appliedId, open, setOpen }) {
  const { toast } = useStudio()
  const log = useRef(null)
  const [text, setText] = useState('')
  const [files, setFiles] = useState([])
  const [uploading, setUploading] = useState(false)
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight, behavior: 'smooth' }) }, [messages, pending, busy])
  const upload = async picked => {
    if (!picked.length) return
    setUploading(true)
    try {
      const { ready, failed } = await readMaterials('/api/reference-videos/supporting-materials', picked)
      setFiles(f => [...f, ...ready].slice(0, 5))
      for (const i of failed) toast({ kind: 'failed', title: i.name, body: i.error })
    } catch (e) { toast({ kind: 'failed', title: '파일을 올리지 못했어요', body: e.message }) } finally { setUploading(false) }
  }
  // A message that failed to send goes back into the box, so nothing typed or attached is lost.
  const send = async (value) => {
    const t = (value ?? text).trim(), attached = value === undefined ? files : []
    if ((!t && !attached.length) || busy) return
    setText(''); setFiles([])
    if (!(await onSend(t, { attachments: attached }))) { setText(prev => prev || t); setFiles(attached) }
  }
  const last = messages.at(-1)
  // While the chat is folded away, 훅ai's new message pops up at the bottom right; pressing it opens the chat again.
  const [seenId, setSeenId] = useState(last?.id ?? null)
  if (open && last && last.id !== seenId) setSeenId(last.id)
  const [dismissed, setDismissed] = useState(null)
  const notice = !open && last?.role === 'hookai' && last.id !== seenId && last.id !== dismissed ? last : null
  return <>
  <aside className={`st-chat${open ? ' is-open' : ''}`} aria-label="훅ai에게 말하기">
    <div className="st-chat-head" onClick={() => { if (!wide()) setOpen(o => !o) }}><HookAvatar size={40} />훅ai에게 말하기<button type="button" className="st-icon-btn st-chat-toggle" aria-label="채팅 열기/닫기" style={{ width: 36, height: 36, border: 0 }}><ChevronUp size={18} style={{ transform: open ? 'rotate(180deg)' : 'none' }} /></button>
      <button type="button" className="st-icon-btn st-chat-fold" aria-label="채팅 접기" title="채팅 접기" onClick={() => setOpen(false)}><PanelRightClose size={20} /></button></div>
    <div className="st-chat-log" ref={log}>
      {messages.map(m => <div key={m.id} style={{ display: 'contents' }}>
        <div className={`st-msg st-msg-${m.role}`}>{m.content}</div>
        {m.role === 'hookai' && m.meta?.proposals?.length > 0 && session.stage === 'topic' && <div className="st-proposal"><strong>주제 후보예요. 마음에 드는 걸 눌러주세요.</strong>{m.meta.proposals.map((p, i) => <button type="button" key={i} className="st-proposal-card" onClick={() => onPickTopic(p)}><strong>{p.title}</strong><span className="st-muted">{p.promise}</span><span className="st-small" style={{ color: 'var(--st-accent-text)' }}>{p.why}</span></button>)}</div>}
        {m.role === 'hookai' && m.meta?.topic && session.stage === 'topic' && <div className="st-proposal"><strong>이 주제로 갈까요?</strong><div className="st-proposal-card"><strong>{m.meta.topic.title}</strong><span className="st-muted">{m.meta.topic.promise}</span></div><button type="button" className="st-btn st-btn-primary" onClick={() => onPickTopic(m.meta.topic)}><Check size={18} />이 주제로 할게요</button></div>}
        {m.role === 'hookai' && m.meta?.proposal && (m.meta.proposal.stage === session.stage || session.stage === 'done') && (session.format === 'carousel'
          ? session[m.meta.proposal.stage] && <CarouselProposal proposal={m.meta.proposal} carousel={session} applied={m.id === appliedId} onApply={() => onApply(m.id)} />
          : <ProposalPreview proposal={m.meta.proposal} session={session} applied={m.id === appliedId} onApply={() => onApply(m.id)} />)}
        {m.role === 'hookai' && m === last && m.meta?.chips?.length > 0 && !busy && <div className="st-msg-chips">{m.meta.chips.map(c => <button type="button" key={c} className="st-chip" onClick={() => send(c)}>{c}</button>)}</div>}
      </div>)}
      {pending && <div className="st-msg st-msg-user">{pending}</div>}
      {busy && <><div className="st-chat-typing"><i /><i /><i /></div><ChatWaitLine /></>}
    </div>
    <AttachChips items={files} onRemove={i => setFiles(f => f.filter((_, j) => j !== i))} />
    <form className="st-chat-input" onSubmit={e => { e.preventDefault(); send() }}>
      <AttachButton uploading={uploading} onFiles={upload} />
      <textarea value={text} onChange={e => setText(e.target.value)} placeholder={session.stage === 'topic' ? '답을 적거나, 원하는 걸 말해주세요' : '고치고 싶은 점을 말해주세요'} rows={1} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} aria-label="훅ai에게 보낼 메시지" />
      <button type="submit" className="st-btn st-btn-primary" disabled={busy || uploading || (!text.trim() && !files.length)} aria-label="보내기"><Send size={18} /></button>
    </form>
  </aside>
  {!open && <button type="button" className="st-chat-launcher" aria-label="훅ai 채팅 펼치기" title="훅ai 채팅 펼치기" onClick={() => setOpen(true)}><HookAvatar size={48} />{busy && <i className="st-chat-launcher-dot" />}</button>}
  {notice && <div className="st-chat-notice" role="status">
    <button type="button" className="st-chat-notice-body" onClick={() => setOpen(true)}><HookAvatar size={36} /><span><strong>훅ai</strong><span>{notice.content}</span></span></button>
    <button type="button" className="st-chat-notice-close" aria-label="알림 닫기" onClick={() => setDismissed(notice.id)}><X size={16} /></button>
  </div>}
  </>
}

// ---------- stage views ----------
// 주제 보관함 inside a plan: pick a topic saved in 주제 찾기.
function SavedTopicPicker({ onPick, onClose }) {
  const { go } = useStudio()
  const [items, setItems] = useState(null)
  useEffect(() => { studio.ideas().then(d => setItems((d.saved || []).filter(s => !s.sessionId))).catch(() => setItems([])) }, [])
  return <div className="st-modal" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className="st-modal-box st-stack" role="dialog" aria-label="저장한 주제">
      <div className="st-row" style={{ justifyContent: 'space-between' }}><h2><Star size={22} /> 저장한 주제</h2><button type="button" className="st-icon-btn" aria-label="닫기" onClick={onClose}><X size={20} /></button></div>
      {items === null ? <p className="st-muted">불러오는 중…</p> : !items.length ? <div className="st-stack"><p className="st-muted">아직 저장한 주제가 없어요. 주제 찾기에서 훅ai와 이야기하며 주제를 모아 보세요.</p><button type="button" className="st-btn st-btn-soft" onClick={() => go('ideas')}>주제 찾기로 가기</button></div>
        : <div className="st-options">{items.map(t => <button type="button" key={t.id} className="st-option" onClick={() => onPick(t)}>
          <div className="st-option-top">{t.category && <span className="st-pill">{t.category}</span>}</div><strong>{t.title}</strong>{t.angle && <span className="st-why">{t.angle}</span>}</button>)}</div>}
    </div>
  </div>
}

function TopicStage({ session, save, onSuggest, onBrief, onPickSaved }) {
  const { toast } = useStudio()
  const [pickingSaved, setPickingSaved] = useState(false)
  const [brief, setBrief] = useState(session.brief || '')
  const attachments = session.attachments || []
  const [uploading, setUploading] = useState(false)
  const debounced = useDebouncedSave(value => save({ brief: value }))
  const upload = async files => {
    if (!files?.length) return
    setUploading(true)
    try {
      const { ready, failed } = await readMaterials('/api/reference-videos/supporting-materials', files)
      await save({ attachments: [...attachments, ...ready].slice(0, 5) })
      for (const i of failed) toast({ kind: 'failed', title: i.name, body: i.error })
    } catch (e) { toast({ kind: 'failed', title: '첨부 실패', body: e.message }) } finally { setUploading(false) }
  }
  const spoken = t => setBrief(b => { const v = `${b}${b ? '\n' : ''}${t}`; debounced(v); onBrief?.(v); return v })
  return <div className="st-stack">
    <section className="st-card st-stack">
      <div><h3>이번 {session.format === 'carousel' ? '캐러셀' : '영상'}에 담고 싶은 내용</h3><p className="st-muted">제품, 경험, 하고 싶은 말을 편하게 적어주세요. 길어도 괜찮아요. 적은 사실만 기획안에 들어가요.</p></div>
      <textarea className="st-textarea" value={brief} onChange={e => { setBrief(e.target.value); onBrief?.(e.target.value); debounced(e.target.value) }} placeholder={'예) 30대 지성 피부인 제가 3주 동안 써본 선크림 3개를 솔직하게 비교하고 싶어요. 제일 좋았던 건 백탁이 없고 오후에도 번들거리지 않던 제품이에요.'} aria-label="담고 싶은 내용" />
      <div className="st-row">
        <VoiceButton onText={spoken} onError={body => toast({ kind: 'failed', title: '말로 입력하지 못했어요', body })} />
        <label className="st-btn" style={{ cursor: 'pointer' }}><Paperclip size={18} />{uploading ? '읽는 중…' : '자료 첨부'}<input type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.docx" style={{ display: 'none' }} disabled={uploading} onChange={e => upload([...e.target.files])} /></label>
        <button type="button" className="st-btn st-btn-soft" onClick={() => onSuggest(brief)}><Sparkles size={18} />주제 제안해줘</button>
        {onPickSaved && <button type="button" className="st-btn" onClick={() => setPickingSaved(true)}><Star size={18} />저장한 주제에서 고르기</button>}
      </div>
      {pickingSaved && <SavedTopicPicker onClose={() => setPickingSaved(false)} onPick={t => {
        // What was said while finding the topic becomes what the student wrote, then the topic is set from it.
        const text = [t.title, t.angle && `다른 영상과 다른 점: ${t.angle}`, t.promise && `시청자가 얻는 것: ${t.promise}`, ...(t.facts || []).map(f => `- ${f}`), t.memo && `메모: ${t.memo}`].filter(Boolean).join('\n')
        const next = brief.trim() ? `${brief}\n\n${text}` : text
        setBrief(next); onBrief?.(next); save({ brief: next }); setPickingSaved(false); onPickSaved(t)
      }} />}
      {attachments.length > 0 && <div className="st-chips">{attachments.map((a, i) => <span key={i} className="st-chip st-btn-sm" style={{ minHeight: 36 }}>{a.name}<button type="button" className="st-icon-btn" style={{ width: 24, height: 24, border: 0 }} aria-label="첨부 삭제" onClick={() => save({ attachments: attachments.filter((_, j) => j !== i) })}><X size={14} /></button></span>)}</div>}
    </section>
  </div>
}

// Hints for covers made before 훅ai named the copy principle on each option (newer options carry their own hint).
const THUMB_KIND = {
  '심리 차용형': '레퍼런스가 시청자를 붙잡은 심리(긴장·공감·궁금증 등)를 내 주제의 일상 장면으로 옮겼어요',
  '원본 보존형': '레퍼런스 썸네일의 문장 구조(줄 수·질문/반전 말투)를 그대로 빌려 내 주제로 바꿨어요',
  '후킹 강화형': '같은 심리를 더 급하게·더 궁금하게 세게 만들었어요',
  '3단공식 적용형': "'꾸미는 말 + 핵심 단어 + 끝맺는 말' 공식으로 한눈에 읽히게 만들었어요",
}

// After a chat revision is applied it is the version in use: shown on top, with the original 3 options folded away.
function AppliedPick({ label, text, sub, summary, open, onToggle, history }) {
  return <section className="st-card st-applied">
    <div className="st-applied-top"><span className="st-pill st-pill-green"><Check size={14} />지금 쓰는 {label}</span><span className="st-muted st-small">훅ai와 대화로 고친 안{summary ? ` · ${summary}` : ''}</span></div>
    <strong className="st-applied-text">{text}</strong>
    {sub && <span className="st-why">{sub}</span>}
    <div className="st-row"><button type="button" className="st-btn st-btn-sm st-applied-toggle" aria-expanded={open} onClick={onToggle}><ChevronDown size={16} style={{ transform: open ? 'rotate(180deg)' : 'none' }} />{open ? '처음 3안 접기' : '처음 3안 다시 보기'}</button>{history}</div>
  </section>
}

function ThumbnailStage({ session, save, restore }) {
  const t = session.thumbnail
  const applied = t.applied && t.custom === t.applied.text ? t.applied : null
  const [open, setOpen] = useState(!applied)
  const [custom, setCustom] = useState(applied ? '' : t?.custom || '')
  const debounced = useDebouncedSave(v => save({ thumbnail: { custom: v } }))
  const history = <PickHistory field="thumbnail" title="썸네일" session={session} restore={restore} />
  return <div className="st-stack">
    <PickHistory field="thumbnail" title="썸네일" session={session} restore={restore} top />
    {applied && <AppliedPick label="썸네일" text={applied.text} summary={applied.summary} open={open} onToggle={() => setOpen(o => !o)} history={history} />}
    {open && <section className="st-card st-stack"><div>{!applied && <div style={{ float: 'right' }}>{history}</div>}<h3>{applied ? '처음 받은 썸네일 3안' : '썸네일 카피 3안'}</h3><p className="st-muted">{applied ? '이 중 하나를 고르면 그 안으로 바뀌어요.' : '영상 커버에 크게 들어갈 제목이에요. 하나를 고르거나 직접 써주세요.'}</p></div>
      <div className="st-options">{t.options.map((o, i) => <button type="button" key={i} className="st-option" aria-pressed={!t.custom && t.chosen === i} onClick={() => { setCustom(''); save({ thumbnail: { chosen: i } }) }}>
        <div className="st-option-top">{o.label ? <span className="st-pill">{o.label}</span> : <span className="st-pill st-pill-gray">{OPTION_NAME[i]}</span>}{(o.hint || THUMB_KIND[o.label]) && <span className="st-option-hint">{o.hint || THUMB_KIND[o.label]}</span>}<span className="st-option-check"><Check size={16} /></span></div>
        <strong className="st-thumb-text">{o.text}</strong>{o.why && <span className="st-why">{o.why}</span>}</button>)}</div>
      <div className="st-field"><label>직접 쓸게요 <small>적으면 이게 썸네일 카피가 돼요</small></label><input className="st-input" value={custom} onChange={e => { setCustom(e.target.value); debounced(e.target.value) }} placeholder="내가 쓸 썸네일 제목" /></div>
    </section>}
  </div>
}

// 저장 내역 also sits in the top bar (next to the theme switch), so it stays in reach however far the student scrolls.
// Stages mount after the plan loads, so the top bar's slot is already on the page.
function TopAction({ children }) {
  const [slot] = useState(() => document.getElementById('st-top-actions'))
  return slot ? createPortal(children, slot) : children
}

// 저장 내역 for the cover and the first line: the version in use plus every version it replaced (chat revisions, own text, other options).
const pickText = (field, v) => v ? `${v.text || ''}${field === 'hook' && v.onScreen ? `\n자막 · ${v.onScreen}` : ''}` : ''
function PickHistory({ field, title, session, restore, top = false }) {
  const [show, setShow] = useState(false)
  const f = session[field]
  if (!f?.history?.length) return null
  const applied = f.applied && f.custom === f.applied.text
  const option = f.options?.[f.chosen ?? 0]
  const current = applied ? { note: '훅ai와 고친 안', text: pickText(field, f.applied) } : f.custom ? { note: '직접 쓴 안', text: f.custom } : { note: OPTION_NAME[f.chosen ?? 0], text: pickText(field, field === 'hook' ? { text: option?.spoken, onScreen: option?.onScreen } : option) }
  const versions = [{ ...current, at: session.updatedAt }, ...f.history.map((h, i) => ({ note: h.note, at: h.at, text: pickText(field, h.value), load: () => restore(field, i) }))]
  return <>
    {top ? <TopAction><button type="button" className="st-btn st-btn-sm" onClick={() => setShow(true)}><History size={15} />저장 내역 · {versions.length}</button></TopAction>
      : <button type="button" className="st-btn st-btn-sm" onClick={() => setShow(true)}><History size={15} />저장 내역 · {versions.length}</button>}
    {show && <HistoryModal title={title} versions={versions} onClose={() => setShow(false)} />}
  </>
}

// A blank named in brackets is asked for only while it is still in the text in use: one the student has since written
// out of the script (or that sits only in a version that is not the open one) kept being asked for.
function openBlanks(session) {
  const inUse = JSON.stringify([chosenOf(session.thumbnail), session.opening, session.script?.edited || session.script?.options?.[session.script?.chosen ?? 0]?.lines, session.filming, session.caption?.edited || chosenOf(session.caption)])
  return (session.placeholders || []).filter(p => { const blanks = String(p).match(/\[[^\]\n]{1,30}\]/g); return !blanks || blanks.some(b => inUse.includes(b)) })
}
// What the student fills in before filming: a blank left in the text, or something only the speaker can say (their own
// result or verdict), which comes as a whole sentence. One to a line, so two sentences do not run together.
function FillNote({ items, before = '촬영', small = false }) {
  return <div className={`st-note st-note-warn${small ? ' st-small' : ''}`}><strong>{before} 전에 채워 주세요</strong>
    <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>{items.map(p => <li key={p} style={{ listStyle: 'disc' }}>{p}</li>)}</ul></div>
}
// 저장 내역: every version of the script or caption, newest first, with the whole text so a student can read before loading one.
const when = value => value ? new Date(value).toLocaleString('ko-KR', { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }) : ''
function HistoryModal({ title, versions, onClose }) {
  return <div className="st-modal" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className="st-modal-box st-versions" role="dialog" aria-label={`${title} 저장 내역`}>
      <div className="st-row" style={{ justifyContent: 'space-between' }}><div><h2><History size={22} /> 저장 내역</h2><p className="st-muted">저장된 버전을 보고 원하는 것을 불러올 수 있어요.</p></div><button type="button" className="st-icon-btn" aria-label="닫기" onClick={onClose}><X size={20} /></button></div>
      {versions.map((v, i) => <article className="st-version" key={i}>
        <div className="st-version-head">
          <div className="st-row" style={{ gap: 8, flexWrap: 'wrap' }}><strong>버전 {versions.length - i}</strong>{i === 0 && <span className="st-pill st-pill-green">최신</span>}{v.note && <span className="st-pill st-pill-gray">{v.note}</span>}</div>
          {i === 0 ? <span className="st-muted st-small">지금 보고 있는 버전</span> : <button type="button" className="st-btn st-btn-sm" onClick={() => { v.load(); onClose() }}><RotateCcw size={15} />불러오기</button>}
        </div>
        <div className="st-muted st-small">{when(v.at)}{v.at ? ' · ' : ''}{v.text.replace(/\s+/g, '').length} 글자</div>
        <pre className="st-version-text">{v.text}</pre>
      </article>)}
    </div>
  </div>
}
// 점검 전 초안 (the plans of the account that looks after 훅ai's quality only; the server leaves it off everyone else's):
// the script as it was first written, what the reads found in it, and which versions were then written again.
function ReviewModal({ reviews, onClose }) {
  return <div className="st-modal" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className="st-modal-box st-versions" role="dialog" aria-label="점검 전 초안">
      <div className="st-row" style={{ justifyContent: 'space-between' }}><div><h2><ScanSearch size={22} /> 점검 전 초안</h2><p className="st-muted">훅ai가 처음 쓴 대본과 점검에서 걸린 점이에요. 이 계정에서만 보여요.</p></div><button type="button" className="st-icon-btn" aria-label="닫기" onClick={onClose}><X size={20} /></button></div>
      {reviews.map((r, n) => <div className="st-stack" key={n}>
        <article className="st-version">
          <div className="st-version-head"><strong>걸린 점 {r.found.length}개</strong><span className="st-muted st-small">{when(r.at)}</span></div>
          <pre className="st-version-text">{r.found.map((f, i) => `${i + 1}. ${f}`).join('\n')}</pre>
        </article>
        {r.versions.map((v, i) => { const again = !r.rewrote || r.rewrote.includes(i); return <article className="st-version" key={i}>
          <div className="st-version-head">
            <div className="st-row" style={{ gap: 8, flexWrap: 'wrap' }}><strong>{v.label || `${i + 1}안`}</strong><span className={`st-pill ${again ? 'st-pill-gray' : 'st-pill-green'}`}>{again ? '다시 씀' : '통과 · 그대로 둠'}</span></div>
            <span className="st-muted st-small">{v.lines.join('').replace(/\s+/g, '').length} 글자</span>
          </div>
          <pre className="st-version-text">{v.lines.join('\n')}</pre>
        </article> })}
      </div>)}
    </div>
  </div>
}
const scriptText = lines => (lines || []).map(l => l.spoken).join('\n')
// Same character-count estimate as the old 대본작업실, recomputed from the words as they are typed.
const totalSeconds = lines => (lines || []).reduce((sum, l) => sum + estimateLineSeconds(l.spoken), 0)
const captionText = c => c ? `${c.text || ''}${c.hashtags?.length ? `\n\n${c.hashtags.map(t => `#${t}`).join(' ')}` : ''}` : ''

// 출처 보기: a line whose content 훅ai took from its web research is underlined with a * (the line names the research
// items it leans on, the script keeps their text and page), and the pages are listed under the script.
const citedLine = (line, script) => Boolean(line?.cites?.length && script?.sources?.some(x => line.cites.includes(x.ref)))
const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '원문' } }
function ScriptSources({ lines, script }) {
  const [open, setOpen] = useState(false)
  const byRef = new Map((script?.sources || []).map(x => [x.ref, x]))
  const cited = (lines || []).map(l => ({ spoken: l.spoken, items: (l.cites || []).map(c => byRef.get(c)).filter(Boolean) })).filter(l => l.items.length)
  if (!cited.length) return null
  return <div className="st-sources">
    <div className="st-row" style={{ gap: 10, flexWrap: 'wrap' }}><button type="button" className="st-btn st-btn-sm" aria-expanded={open} onClick={() => setOpen(o => !o)}><BookOpen size={15} />출처 보기 · {cited.length}{open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}</button>
      <span className="st-muted st-small">밑줄과 <b className="st-cite-star">*</b> 표시가 있는 문장은 훅ai가 웹에서 조사한 자료를 바탕으로 쓴 내용이에요.</span></div>
    {open && <ol className="st-sources-list">{cited.map((l, i) => <li key={i}><strong>“{l.spoken}”</strong>
      {l.items.map(x => <div key={x.ref} className="st-source"><span>{x.text}</span>{/^https:\/\//.test(x.url || '') ? <a href={x.url} target="_blank" rel="noopener noreferrer">{hostOf(x.url)}에서 원문 보기</a> : <span className="st-muted st-small">원문 주소가 남아 있지 않아요</span>}</div>)}</li>)}</ol>}
  </div>
}

// Line editor shared by the 대본 stage and the finished plan: sentences, captions and seconds are editable in place.
function ScriptEditor({ session, save, onQuick, title = '대본' }) {
  const s = session.script
  const [lines, setLines] = useState(s.edited || s.options[s.chosen ?? 0]?.lines || [])
  const [showReview, setShowReview] = useState(false)
  const debounced = useDebouncedSave(v => save({ script: { edited: v } }))
  const edit = (i, patch) => setLines(ls => { const next = ls.map((l, j) => j === i ? { ...l, ...patch, seconds: estimateLineSeconds(patch.spoken ?? l.spoken) } : l); debounced(next); return next })
  const total = totalSeconds(lines)
  const [showHistory, setShowHistory] = useState(false)
  // Lines change order by dragging their handle (or the arrow keys on it). While dragging, the list shows where the line
  // will land; the order is saved when it is let go.
  const list = useRef(null)
  const [drag, setDrag] = useState(null)
  const moveLine = (from, to) => setLines(ls => { if (from === to) return ls; const next = [...ls]; const [l] = next.splice(from, 1); next.splice(to, 0, l); debounced(next); return next })
  // The line follows the pointer while the others slide out of its way; let go, it glides into its slot and the new
  // order is saved. Rows stay in their original order on screen during the drag; only their position moves.
  const startDrag = (e, from) => {
    e.preventDefault()
    const rects = [...list.current.children].map(r => r.getBoundingClientRect())
    const gap = rects.length > 1 ? rects[1].top - rects[0].bottom : 8
    const size = rects[from].height + gap
    const centers = rects.map(r => r.top + window.scrollY + r.height / 2)
    const startY = e.clientY + window.scrollY
    let to = from, dy = 0
    setDrag({ from, to, dy, size })
    const move = ev => {
      if (ev.clientY < 90) window.scrollBy(0, -14); else if (ev.clientY > window.innerHeight - 90) window.scrollBy(0, 14)
      dy = ev.clientY + window.scrollY - startY
      to = centers.filter((y, k) => k !== from && y < centers[from] + dy).length
      setDrag({ from, to, dy, size })
    }
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up)
      const slot = to > from ? rects.slice(from + 1, to + 1).reduce((a, r) => a + r.height + gap, 0) : -rects.slice(to, from).reduce((a, r) => a + r.height + gap, 0)
      setDrag({ from, to, dy: slot, size, settling: true })
      setTimeout(() => { moveLine(from, to); setDrag(null) }, 200)
    }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
  }
  const rowStyle = i => {
    if (!drag) return undefined
    const { from, to, dy, size, settling } = drag
    if (i === from) return { transform: `translateY(${dy}px)`, transition: settling ? 'transform .2s ease' : 'none', position: 'relative', zIndex: 2 }
    const shift = from < to && i > from && i <= to ? -size : from > to && i >= to && i < from ? size : 0
    return { transform: `translateY(${shift}px)`, transition: 'transform .2s ease' }
  }
  const versions = [{ note: s.edited ? '직접 수정' : OPTION_NAME[s.chosen ?? 0], at: session.updatedAt, text: scriptText(lines) },
    ...(s.history || []).map((h, i) => ({ note: h.note, at: h.at, text: scriptText(h.value), load: () => save({ script: { restore: i } }) }))]
  return <section className="st-card st-stack st-editor-anchor" id={title === '대본' ? 'st-script-editor' : undefined}>
    <div className="st-card-head"><h3>{title} <span className="st-pill st-pill-gray" style={{ marginLeft: 6 }}>예상 {total}초</span></h3><div className="st-row"><CopyButton text={lines.map(l => l.spoken).join('\n')} />{s.review?.length > 0 && <button type="button" className="st-btn st-btn-sm" onClick={() => setShowReview(true)}><ScanSearch size={15} />점검 전 초안</button>}{s.history?.length > 0 && <><button type="button" className="st-btn st-btn-sm" onClick={() => setShowHistory(true)}><History size={15} />저장 내역 · {s.history.length + 1}</button><TopAction><button type="button" className="st-btn st-btn-sm" onClick={() => setShowHistory(true)}><History size={15} />저장 내역 · {s.history.length + 1}</button></TopAction></>}{s.edited && <button type="button" className="st-btn st-btn-sm" onClick={() => save({ script: { chosen: s.chosen ?? 0 } })}><RotateCcw size={15} />원래대로</button>}</div></div>
    <p className="st-muted st-small">문장을 눌러 바로 고칠 수 있어요. 왼쪽 손잡이(⋮⋮)를 끌면 문장 순서가 바뀌어요. 고치면 자동으로 저장돼요. 초는 글자 수로 계산한 예상 길이라 고치는 대로 바뀌어요.</p>
    <div className="st-lines" ref={list}>{lines.map((l, i) => <div className={`st-line${drag && drag.from === i ? ' is-dragging' : ''}`} style={rowStyle(i)} key={i}>
      <div className="st-line-part"><button type="button" className="st-line-grip" aria-label={`${i + 1}번째 문장 순서 옮기기 (끌거나 위·아래 화살표)`} title="끌어서 순서 바꾸기"
        onPointerDown={e => startDrag(e, i)} onKeyDown={e => { if (e.key === 'ArrowUp' && i > 0) { e.preventDefault(); moveLine(i, i - 1) } else if (e.key === 'ArrowDown' && i < lines.length - 1) { e.preventDefault(); moveLine(i, i + 1) } }}><GripVertical size={18} /></button>
        <small>{estimateLineSeconds(l.spoken)}초</small></div>
      <div className="st-line-cell"><textarea className={citedLine(l, s) ? 'is-cited' : undefined} value={l.spoken} rows={Math.max(1, Math.ceil(l.spoken.length / 34))} onChange={e => edit(i, { spoken: e.target.value })} aria-label={`${i + 1}번째 문장`} />{citedLine(l, s) && <b className="st-cite-star" title="훅ai가 조사한 자료를 바탕으로 쓴 문장이에요. 아래 '출처 보기'에서 확인할 수 있어요.">*</b>}</div>
      <button type="button" className="st-icon-btn" style={{ width: 36, height: 36 }} aria-label="이 문장 삭제" onClick={() => setLines(ls => { const next = ls.filter((_, j) => j !== i); debounced(next); return next })}><X size={16} /></button>
    </div>)}</div>
    <ScriptSources lines={lines} script={s} />
    {/* The total again at the bottom, so it stays in sight after scrolling through a long script. */}
    <div className="st-quick"><span className="st-quick-total">전체 예상 {total}초</span>{onQuick && ['첫 문장 더 세게', '더 짧게', '더 길게', '더 친근하게', '마무리 멘트 바꾸기'].map(q => <button type="button" key={q} className="st-chip st-chip-soft" onClick={() => onQuick(q)}>{q}</button>)}</div>
    {showHistory && <HistoryModal title="대본" versions={versions} onClose={() => setShowHistory(false)} />}
    {showReview && <ReviewModal reviews={s.review} onClose={() => setShowReview(false)} />}
  </section>
}

// After picking A·B·C, the page moves down to the editor where the picked one can be changed.
const toEditor = id => setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80)

// 먼저 된 안부터: the versions 훅ai has written so far, to read while the rest are written and checked.
// Nothing here can be chosen or edited yet: a version's lines may still change when its check ends.
function ScriptPreview({ preview }) {
  const versions = preview?.versions || []
  if (!versions.some(v => v?.lines?.length)) return null
  return <section className="st-card st-stack"><div><h3>먼저 된 안부터 읽어 보세요</h3><p className="st-muted">훅ai가 다 쓴 안부터 보여 드려요. '다듬는 중'인 안은 문장이 조금 바뀔 수 있고, 세 안이 다 되면 고르고 고칠 수 있어요.</p></div>
    <div className="st-options st-options-scripts">{versions.map((v, i) => <div key={i} className="st-option" style={v?.lines?.length ? undefined : { opacity: .6 }}>
      <div className="st-option-top"><span className="st-pill">{OPTION_NAME[i]}</span>{v?.lines?.length > 0 && <span className="st-muted st-small">예상 {totalSeconds(v.lines)}초</span>}<span className={`st-pill ${v?.checked ? '' : 'st-pill-gray'}`} style={{ marginRight: 0 }}>{!v?.lines?.length ? '쓰는 중' : v.checked ? '완성' : '다듬는 중'}</span></div>
      {v?.label && <strong style={{ fontSize: 16 }}>{optionTitle(v.label)}</strong>}
      {v?.lines?.length > 0 && <ol className="st-option-lines">{v.lines.map((l, j) => <li key={j}>{l.spoken}</li>)}</ol>}</div>)}</div></section>
}

function ScriptStage({ session, save, onQuick }) {
  const s = session.script
  return <div className="st-stack">
    <section className="st-card st-stack"><div><h3>대본 3안</h3><p className="st-muted">첫 문장부터 마무리까지 전체 대본이에요. {s.options[0]?.reference ? 'A안은 레퍼런스의 성공 공식을 그대로 따랐고, B·C안은 다른 방식이에요. ' : ''}비교해서 하나를 고르면 아래에서 바로 고칠 수 있어요.</p></div>
      <div className="st-options st-options-scripts">{s.options.map((o, i) => <button type="button" key={i} className="st-option" aria-pressed={s.chosen === i} onClick={() => save({ script: { chosen: i } }).then(() => toEditor('st-script-editor'))}>
        <div className="st-option-top"><span className="st-pill">{OPTION_NAME[i]}</span><span className="st-muted st-small">예상 {totalSeconds(o.lines)}초</span><span className="st-option-check"><Check size={16} /></span></div>
        <strong style={{ fontSize: 16 }}>{optionTitle(o.label)}</strong>
        <ol className="st-option-lines">{o.lines.map((l, j) => citedLine(l, s) ? <li key={j} className="is-cited"><span>{l.spoken}</span><b className="st-cite-star">*</b></li> : <li key={j}>{l.spoken}</li>)}</ol>
        <span className="st-why">{o.why}</span></button>)}</div></section>
    <ScriptEditor session={session} save={save} onQuick={onQuick} />
  </div>
}

function FilmingStage({ session, save }) {
  const f = session.filming
  const [memo, setMemo] = useState(session.memo || '')
  const [checked, setChecked] = useState({})
  const debounced = useDebouncedSave(v => save({ memo: v }))
  return <div className="st-stack">
    <section className="st-card"><div className="st-card-head"><h3>촬영 세팅</h3></div><div className="st-kv"><span>장소</span><div>{f.location}</div></div>{f.props?.length > 0 && <div className="st-kv"><span>준비물</span><div className="st-chips">{f.props.map(p => <span key={p} className="st-pill st-pill-gray" style={{ fontSize: 15 }}>{p}</span>)}</div></div>}<div className="st-kv"><span>카메라</span><div>{f.camera}</div></div><div className="st-kv"><span>조명</span><div>{f.lighting}</div></div><div className="st-kv"><span>편집</span><div>{f.editing}</div></div></section>
    <section className="st-card st-stack"><div className="st-card-head"><h3>스토리보드 <span className="st-muted st-small">· {f.storyboard.length}컷</span></h3></div>
      <ol className="st-board">{f.storyboard.map(s => <li key={s.scene}><div className="st-board-top"><strong>#{s.scene}</strong><span>{s.seconds}초</span></div><strong>{s.shot}</strong><span>{s.action}</span>{s.onScreen && <span className="st-on">{s.onScreen}</span>}{s.spoken && <span className="st-muted">“{s.spoken}”</span>}</li>)}</ol></section>
    {f.editingPlan && <section className="st-card st-stack"><div className="st-card-head"><h3>편집</h3><p>자막·컷·효과·사운드</p></div><div className="st-kv"><span>자막 스타일</span><div>{f.editingPlan.subtitleStyle}</div></div><div className="st-kv"><span>컷·템포</span><div>{f.editingPlan.cuts}</div></div><div className="st-kv"><span>전환</span><div>{f.editingPlan.transitions}</div></div><div className="st-kv"><span>효과</span><div>{f.editingPlan.effects}</div></div><div className="st-kv"><span>사운드</span><div>{f.editingPlan.sound}</div></div>
      {f.editingPlan.checklist?.length > 0 && <ul className="st-check">{f.editingPlan.checklist.map((c, i) => <li key={`e${i}`}><label><input type="checkbox" checked={!!checked[`e${i}`]} onChange={e => setChecked(p => ({ ...p, [`e${i}`]: e.target.checked }))} /><span>{c}</span></label></li>)}</ul>}</section>}
    {f.checklist?.length > 0 && <section className="st-card st-stack"><h3>촬영 전 체크</h3><ul className="st-check">{f.checklist.map((c, i) => <li key={i}><label><input type="checkbox" checked={!!checked[i]} onChange={e => setChecked(p => ({ ...p, [i]: e.target.checked }))} /><span>{c}</span></label></li>)}</ul></section>}
    <section className="st-card st-stack" style={{ gap: 8 }}><h3>내 메모</h3><p className="st-muted st-small">촬영 장소, 준비물, 아이디어를 적어두세요. 기획안에 같이 저장돼요.</p><textarea className="st-textarea" style={{ minHeight: 110 }} value={memo} onChange={e => { setMemo(e.target.value); debounced(e.target.value) }} placeholder="예) 토요일 오전 창가에서 촬영, 링라이트 빌리기" aria-label="촬영 메모" /></section>
  </div>
}

function CaptionStage({ session, save }) {
  const c = session.caption
  const current = c.edited || c.options[c.chosen ?? 0]
  const [text, setText] = useState(current.text)
  const [tags, setTags] = useState((current.hashtags || []).map(t => `#${t}`).join(' '))
  const debounced = useDebouncedSave((t, h) => save({ caption: { edited: { text: t, hashtags: h.split(/[\s,]+/).map(x => x.replace(/^#/, '')).filter(Boolean) } } }))
  const [showHistory, setShowHistory] = useState(false)
  const versions = [{ note: c.edited ? '직접 수정' : OPTION_NAME[c.chosen ?? 0], at: session.updatedAt, text: captionText({ text, hashtags: tags.split(/[\s,]+/).map(x => x.replace(/^#/, '')).filter(Boolean) }) },
    ...(c.history || []).map((h, i) => ({ note: h.note, at: h.at, text: captionText(h.value), load: () => save({ caption: { restore: i } }) }))]
  return <div className="st-stack">
    <section className="st-card st-stack"><div><h3>캡션 3안</h3><p className="st-muted">하나를 고르고 아래에서 고쳐요.</p></div>
      <div className="st-options">{c.options.map((o, i) => <button type="button" key={i} className="st-option" aria-pressed={!c.edited && c.chosen === i} onClick={() => save({ caption: { chosen: i } }).then(() => toEditor('st-caption-editor'))}><div className="st-option-top"><span className="st-pill">{OPTION_NAME[i]}</span><span className="st-option-check"><Check size={16} /></span></div><strong style={{ fontSize: 16, whiteSpace: 'pre-wrap' }}>{o.text}</strong><span className="st-why">{o.why}</span></button>)}</div></section>
    <section className="st-card st-stack st-editor-anchor" id="st-caption-editor"><div className="st-card-head"><h3>캡션</h3><div className="st-row"><CopyButton text={`${text}\n\n${tags.split(/[\s,]+/).filter(Boolean).map(t => t.startsWith('#') ? t : `#${t}`).join(' ')}`} />{c.history?.length > 0 && <><button type="button" className="st-btn st-btn-sm" onClick={() => setShowHistory(true)}><History size={15} />저장 내역 · {c.history.length + 1}</button><TopAction><button type="button" className="st-btn st-btn-sm" onClick={() => setShowHistory(true)}><History size={15} />저장 내역 · {c.history.length + 1}</button></TopAction></>}</div></div>
      <textarea className="st-textarea" value={text} onChange={e => { setText(e.target.value); debounced(e.target.value, tags) }} aria-label="캡션 본문" />
      <div className="st-field"><label>해시태그</label><input className="st-input" value={tags} onChange={e => { setTags(e.target.value); debounced(text, e.target.value) }} placeholder="#선크림추천 #지성피부" /></div>
      {showHistory && <HistoryModal title="캡션" versions={versions} onClose={() => setShowHistory(false)} />}</section>
  </div>
}

// 릴스·캐러셀 동시 제작 (내부 전용): the same plan, told again as a carousel.
function CarouselFromPlan({ session }) {
  const { go, toast } = useStudio()
  const [busy, setBusy] = useState(false)
  const start = async () => {
    setBusy(true)
    try { const r = await studio.createSession({ format: 'carousel', fromPlan: session.id }); go('carousel', { id: r.session.id }) }
    catch (e) { toast({ kind: 'failed', title: '캐러셀을 시작하지 못했어요', body: e.message }); setBusy(false) }
  }
  return <button type="button" className="st-btn st-btn-big" disabled={busy} onClick={start}><GalleryHorizontalEnd size={20} />{busy ? '여는 중…' : '이 기획으로 캐러셀도 만들기'}</button>
}

function DoneStage({ session, onSaveFormula, save, version }) {
  const { go, features } = useStudio()
  const thumb = chosenOf(session.thumbnail), hook = session.opening
  const cap = session.caption?.edited || chosenOf(session.caption)
  return <div className="st-stack">
    <div className="st-note" style={{ fontSize: 17 }}>👏 기획안이 완성됐어요. 아래에서 한눈에 보고, 마음에 드는 공식은 저장해 두세요.</div>
    <div className="st-row"><button type="button" className="st-btn st-btn-primary st-btn-big" onClick={() => go('print', { session: session.id })}><Printer size={20} />PDF로 받기 · 인쇄</button><button type="button" className="st-btn st-btn-big" onClick={() => go('new')}><Sparkles size={20} />새 기획안</button>{features?.carouselMaker && <CarouselFromPlan session={session} />}</div>
    {thumb && <section className="st-card st-stack"><div className="st-card-head"><h3>썸네일 카피</h3><div className="st-row"><CopyButton text={thumb?.text} /></div></div><strong style={{ fontSize: 22 }}>{thumb?.text}</strong></section>}
    <section className="st-card st-stack"><div className="st-card-head"><h3>첫 문장</h3><div className="st-row"><CopyButton text={hook?.spoken} /><button type="button" className="st-btn st-btn-sm" onClick={() => onSaveFormula('hook')}><Save size={15} />이 공식 저장</button></div></div><strong style={{ fontSize: 18 }}>“{hook?.spoken}”</strong></section>
    <div className="st-row" style={{ justifyContent: 'flex-end', marginBottom: -8 }}><button type="button" className="st-btn st-btn-sm" onClick={() => onSaveFormula('structure')}><Save size={15} />전개 공식 저장</button></div>
    <ScriptEditor key={`${version}-${session.script?.chosen}-${session.script?.edited ? 'e' : 'o'}-${session.script?.history?.length || 0}`} session={session} save={save} />
    {session.filming && <section className="st-card st-stack"><div className="st-card-head"><h3>촬영/편집</h3><button type="button" className="st-btn st-btn-sm" onClick={() => onSaveFormula('filming')}><Save size={15} />촬영/편집 공식 저장</button></div><ol className="st-board">{session.filming.storyboard.map(s => <li key={s.scene}><div className="st-board-top"><strong>#{s.scene}</strong><span>{s.seconds}초</span></div><strong>{s.shot}</strong><span>{s.action}</span></li>)}</ol>{session.memo && <p className="st-muted" style={{ whiteSpace: 'pre-wrap' }}>메모: {session.memo}</p>}</section>}
    {session.filming?.editingPlan && <section className="st-card st-stack"><div className="st-card-head"><h3>편집</h3></div><div className="st-kv"><span>자막</span><div>{session.filming.editingPlan.subtitleStyle}</div></div><div className="st-kv"><span>컷·템포</span><div>{session.filming.editingPlan.cuts}</div></div><div className="st-kv"><span>효과</span><div>{session.filming.editingPlan.effects}</div></div><div className="st-kv"><span>사운드</span><div>{session.filming.editingPlan.sound}</div></div></section>}
    {cap && <section className="st-card st-stack"><div className="st-card-head"><h3>캡션</h3><div className="st-row"><CopyButton text={`${cap.text}\n\n${(cap.hashtags || []).map(t => `#${t}`).join(' ')}`} /><button type="button" className="st-btn st-btn-sm" onClick={() => onSaveFormula('caption')}><Save size={15} />캡션 공식 저장</button></div></div><p style={{ whiteSpace: 'pre-wrap' }}>{cap.text}</p><p style={{ color: 'var(--st-accent-text)' }}>{(cap.hashtags || []).map(t => `#${t}`).join(' ')}</p></section>}
    {openBlanks(session).length > 0 && <FillNote items={openBlanks(session)} />}
  </div>
}

function AskCard({ ask, onAnswer, busy }) {
  const [text, setText] = useState('')
  const q = ask.questions[ask.index]
  return <section className="st-card st-stack st-ask" style={{ borderColor: 'var(--st-accent-soft-2)' }}>
    <div className="st-row"><HookAvatar size={38} /><div><h3>훅ai가 먼저 물어봐요</h3><p className="st-muted st-small">지어내지 않으려고요. 답을 받으면 바로 만들어요. ({ask.index + 1}/{ask.questions.length})</p></div></div>
    <p style={{ fontSize: 19, fontWeight: 700 }}>{q.question}</p>
    {q.chips?.length > 0 && <div className="st-chips">{q.chips.map(c => <button type="button" key={c} className="st-chip" disabled={busy} onClick={() => onAnswer(c)}>{c}</button>)}</div>}
    <form className="st-row" onSubmit={e => { e.preventDefault(); if (text.trim()) { onAnswer(text.trim()); setText('') } }}>
      <input className="st-input" style={{ flex: 1 }} value={text} onChange={e => setText(e.target.value)} placeholder="여기에 답을 적어주세요" aria-label="답변" disabled={busy} />
      <button type="submit" className="st-btn st-btn-primary" disabled={busy || !text.trim()}>답하기<ArrowRight size={18} /></button>
    </form>
  </section>
}

// ---------- wizard ----------
// 기획 on the Mac (the accounts it is tried on): who writes this plan right now, a Mac or the API, and how the last day went.
function PlanDeskNote() {
  const [state, setState] = useState(null)
  useEffect(() => {
    let on = true
    const read = () => studio.planDesk().then(d => { if (on) setState(d) }).catch(() => {})
    read(); const timer = setInterval(read, 30000)
    return () => { on = false; clearInterval(timer) }
  }, [])
  if (!state) return null
  // Short on the page (the row is narrow on a phone); the last day's count shows on hover.
  return <span className={`st-pill ${state.online > 0 ? 'st-pill-green' : 'st-pill-gray'}`} style={{ whiteSpace: 'nowrap' }}
    title={`지난 24시간: 맥이 쓴 호출 ${state.written}번, 맥이 못 써서 API로 넘어간 호출 ${state.passed}번`}>{state.online > 0 ? `맥에서 기획 · ${state.online}대 켜짐` : 'API로 기획 · 맥 꺼짐'}</span>
}

export default function PlanWizard({ sessionId }) {
  const { go, toast, features } = useStudio()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [chatBusy, setChatBusy] = useState(false)
  const [chatOpen, setChatOpen] = useState(wide)
  const [version, setVersion] = useState(0)
  const [appliedId, setAppliedId] = useState(null)
  const [pending, setPending] = useState(null)
  const session = data?.session
  const carousel = session?.format === 'carousel'
  const STAGES = stagesFor(session?.format), ORDER = STAGES.map(([id]) => id), skippable = carousel ? NO_SKIP : SKIPPABLE
  // The student's other plans, to switch to one (or start a new one) without going back to 내 기획안.
  const [others, setOthers] = useState([])
  useEffect(() => { studio.sessions().then(d => setOthers((d.sessions || []).filter(s => s.id !== sessionId))).catch(() => {}) }, [sessionId])
  const sameKind = others.filter(s => (s.format === 'carousel') === carousel)
  const load = useCallback(() => studio.session(sessionId).then(setData).catch(e => setError(e.message)), [sessionId])
  useEffect(() => { load() }, [load])
  const running = session?.job?.status === 'running'
  useEffect(() => { if (!running) return undefined; const t = setInterval(load, 3000); return () => clearInterval(t) }, [running, load])
  // A new plan opens before 훅ai's first message is written; the chat shows 훅ai typing until it arrives.
  const awaitingOpener = Boolean(data && data.messages.length === 0)
  useEffect(() => { if (!awaitingOpener) return undefined; const t = setInterval(load, 2000); return () => clearInterval(t) }, [awaitingOpener, load])

  const save = useCallback(async patch => { try { const r = await studio.patchSession(sessionId, patch); setData(d => ({ ...d, session: r.session, ...(r.images ? { images: r.images } : {}) })) } catch (e) { toast({ kind: 'failed', title: '저장 실패', body: e.message }) } }, [sessionId, toast])
  // The student's message shows at once, above 훅ai's typing dots, until the saved conversation comes back.
  // 훅ai writes its answer in the background; the conversation is checked every 2 s until the answer to this message is in.
  const send = async (typed, { openChat = true, attachments = [] } = {}) => {
    const names = attachments.map(a => `「${a.name}」`).join(', ')
    const text = !attachments.length ? typed : typed ? `${typed}\n(올린 자료: ${names})` : `자료를 올렸어요: ${names}`
    setChatBusy(true); setPending(text); if (openChat) setChatOpen(true)
    try {
      // Files sent in the chat join the plan's materials, which every step of 훅ai reads; the newest are kept when over five.
      if (attachments.length) { const r = await studio.patchSession(sessionId, { attachments: [...(data.session.attachments || []), ...attachments].slice(-5) }); setData(d => ({ ...d, session: r.session })) }
      const r = await studio.chat(sessionId, text)
      setData(d => ({ ...d, messages: mergeMessages(d.messages, r.messages) })); setPending(null)
      if (!r.pending) { load(); return true }
      // (An account whose plans a Mac writes waits longer: the Mac drafts, reads its draft and rewrites before it answers.)
      const mine = r.messages[0].id, until = Date.now() + (features?.macPlan ? 25 : 8) * 60000
      for (;;) {
        await new Promise(resolve => setTimeout(resolve, 2000))
        const d = await studio.session(sessionId).catch(() => null)
        const reply = d?.messages.slice(d.messages.findIndex(m => m.id === mine) + 1).find(m => m.role === 'hookai')
        if (d) setData(d)
        if (reply) { if (reply.meta?.failed) toast({ kind: 'failed', title: '훅ai가 답하지 못했어요', body: '같은 말을 한 번만 다시 보내주세요.' }); return true }
        if (Date.now() > until) { toast({ kind: 'failed', title: '답이 늦어지고 있어요', body: '잠시 뒤 화면을 새로 고치면 답이 보일 거예요.' }); return true }
      }
    } catch (e) { toast({ kind: 'failed', title: '훅ai가 답하지 못했어요', body: e.message }); return false } finally { setChatBusy(false); setPending(null) }
  }
  const pickTopic = async topic => { if (!wide()) setChatOpen(false); try { const r = await studio.setTopic(sessionId, topic); setData(d => ({ ...d, session: r.session })); load() } catch (e) { toast({ kind: 'failed', title: '주제를 정하지 못했어요', body: e.message }) } }
  const toStage = async (stage, regenerate = false) => { if (!wide()) setChatOpen(false); try { const r = await studio.stage(sessionId, stage, regenerate); setData(d => ({ ...d, session: r.session })); setVersion(v => v + 1); load(); toTop() } catch (e) { toast({ kind: 'failed', title: '이동하지 못했어요', body: e.message }) } }
  // Skipping the stage being written: stop it, then move on to the stage after it.
  const skipRunning = async () => { const stage = session.stage; try { await studio.cancelStage(sessionId) } catch { /* moving on anyway */ } toStage(ORDER[ORDER.indexOf(stage) + 1]) }
  // A press by mistake: stop waiting and go back to the screen before it (the plan keeps what it had).
  const cancel = async () => { try { const r = await studio.cancelStage(sessionId); setData(d => ({ ...d, session: r.session })); setVersion(v => v + 1); load() } catch (e) { toast({ kind: 'failed', title: '취소하지 못했어요', body: e.message }) } }
  const apply = async messageId => { try { const r = await studio.apply(sessionId, messageId); setData(d => ({ ...d, session: r.session })); setVersion(v => v + 1); setAppliedId(messageId); toast({ kind: 'ready', title: '적용했어요', body: '화면에 반영됐어요.' }) } catch (e) { toast({ kind: 'failed', title: '적용 실패', body: e.message }) } }
  // Loading a saved cover or first line redraws the stage so every box shows the loaded version.
  const restorePick = async (field, index) => { await save({ [field]: { restore: index } }); setVersion(v => v + 1) }
  const saveFormula = async kind => { try { const r = await studio.saveFormula({ kind, sessionId }); toast({ kind: 'ready', title: r.duplicate ? '이미 내 공식에 있어요' : '내 공식에 저장했어요', body: r.formula.title, action: { label: '내 공식 보기', onClick: () => go('formulas') } }) } catch (e) { toast({ kind: 'failed', title: '저장 실패', body: e.message }) } }

  const [briefLive, setBriefLive] = useState('')
  useEffect(() => { if (session?.brief) setBriefLive(session.brief) }, [session?.brief])
  if (error) return <div className="st-error">{error}</div>
  if (!session) return <p className="st-muted">불러오는 중…</p>
  const idx = ORDER.indexOf(session.stage)
  // A stage passed without being made; pressing it in the stepper makes it now.
  const skipped = id => skippable.has(id) && !session[id]
  const hasTopic = Boolean(session.topic?.title)
  // No separate topic box: the first sentence of what the student wrote becomes the topic when they move on.
  const briefTopic = () => briefLive.split(/[.!?\n]/).map(t => t.trim()).find(Boolean)?.slice(0, 60) || ''
  const startFromBrief = async () => { await save({ brief: briefLive }); pickTopic({ title: briefTopic(), category: session.topic?.category || '기타', facts: [], fromBrief: true }) }
  // The student rewrote what the reel is about after a topic was set: the old topic no longer applies.
  const topicStale = hasTopic && briefLive.trim() !== '' && briefLive.trim() !== String(session.topic?.brief ?? session.brief ?? '').trim()
  const stageReady = session.stage === 'topic' ? hasTopic : session.stage === 'done' ? true : Boolean(session[session.stage])
  const failed = session.job?.status === 'failed'
  const generating = running && session.job?.stage === session.stage
  const elapsed = session.job?.startedAt ? (Date.now() - Date.parse(session.job.startedAt)) / 1000 : 0
  const nextLabelOf = stage => (carousel ? { topic: '표지 제목 만들기', cover: '본문 기획하기', body: '슬라이드로 나누기', slides: '디자인하기', design: '캡션 만들기', caption: '완성하기' }
    : { topic: '썸네일 카피 만들기', thumbnail: '첫 문장·대본 만들기', script: '촬영·편집 기획', filming: '캡션 만들기', caption: '완성하기' })[stage]
  const nextLabel = nextLabelOf(session.stage)
  // The big button at the topic stage follows what the student did: a topic already set, a topic 훅ai just offered
  // in the chat, what they wrote in the box, or a conversation still going (which 훅ai is then asked to settle).
  const lastHookai = data.messages.findLast(m => m.role === 'hookai')
  const offered = session.stage === 'topic' && lastHookai?.stage === 'topic' ? lastHookai.meta?.topic || null : null
  const candidates = session.stage === 'topic' && lastHookai?.stage === 'topic' && lastHookai.meta?.proposals?.length > 0
  const talked = data.messages.some(m => m.role === 'user' && m.stage === 'topic')
  const topicStep = hasTopic && !topicStale ? { label: nextLabelOf(session.stage), run: () => toStage(ORDER[1]) }
    : offered ? { label: '훅ai가 정리한 주제로 시작', run: () => pickTopic(offered), disabled: chatBusy }
      : briefTopic() ? { label: '이 내용으로 바로 시작', run: startFromBrief }
        : candidates ? { label: '채팅에서 주제 후보 고르기', run: () => setChatOpen(true) }
          : talked ? { label: '지금까지 말한 내용으로 주제 정하기', run: () => send('지금까지 말한 내용으로 주제를 정해줘'), disabled: chatBusy }
            : { label: '담고 싶은 내용을 적거나 훅ai와 이야기해 주세요', disabled: true }
  const key = `${version}-${session.stage}`
  return <div className="st-wizard">
    <div className="st-wizard-main">
      <div className="st-row" style={{ justifyContent: 'space-between' }}>
        <div className="st-row" style={{ gap: 4, flexWrap: 'nowrap', minWidth: 0 }}>
          <button type="button" className="st-btn st-btn-ghost" onClick={() => go(carousel ? 'carousels' : 'plans')}><ArrowLeft size={20} />{carousel ? '캐러셀 만들기' : '내 기획안'}</button>
          {/* Each plan opens in its own window, so several plans can be made at once while this one keeps going. */}
          <details className="st-plan-switch">
            <summary className="st-btn st-btn-ghost st-btn-sm">{carousel ? '다른 캐러셀' : '다른 기획안'}<ChevronDown size={16} /></summary>
            <div className="st-plan-switch-menu" role="menu">
              <a role="menuitem" href={carousel ? '/studio?p=carousels' : '/studio?p=new'} target="_blank" rel="noreferrer"><Plus size={15} />{carousel ? '새 캐러셀 만들기 (새 창)' : '새 기획안 만들기 (새 창)'}</a>
              {sameKind.map(s => <a role="menuitem" key={s.id} href={carousel ? `/studio?p=carousel&id=${s.id}` : `/studio?p=plan&session=${s.id}`} target="_blank" rel="noreferrer">{s.title || (carousel ? '제목 없는 캐러셀' : '제목 없는 기획안')}{s.jobStatus === 'running' ? <em> · 만드는 중</em> : null}</a>)}
            </div>
          </details>
          {features?.planDesk && <PlanDeskNote />}
        </div>
        {hasTopic && !topicStale && <strong className="st-muted st-wizard-title" style={{ fontSize: 15 }}>{session.topic.title}</strong>}
        <button type="button" className="st-btn st-btn-ghost st-chat-toggle" onClick={() => setChatOpen(o => !o)}><MessageSquareText size={18} />훅ai</button>
      </div>
      <nav className="st-stepper" aria-label="기획 단계">{STAGES.map(([id, label], i) => <span key={id} style={{ display: 'contents' }}>{i > 0 && <span className="st-step-gap" />}<button type="button" className={`st-step${i < idx && !skipped(id) ? ' is-done' : ''}`} aria-current={id === session.stage ? 'step' : undefined} disabled={i > idx} title={i < idx && skipped(id) ? '건너뛴 단계예요. 누르면 지금 만들어요.' : undefined} onClick={() => i < idx && toStage(id)}><i>{i < idx && !skipped(id) ? <Check size={15} /> : i + 1}</i>{label}{i < idx && skipped(id) ? <small className="st-muted"> 건너뜀</small> : null}</button></span>)}</nav>
      {(Object.keys(data.sources || {}).length > 0 || data.plan) && <div className="st-chips">
        {data.plan && <a className="st-pill st-pill-link" style={{ fontSize: 14 }} href={`/studio?p=plan&session=${data.plan.id}`} target="_blank" rel="noreferrer" title="이 릴스 기획안과 같은 이야기로 만들어요. 기획안을 고치면 다음 단계부터 반영돼요.">릴스 기획안 · {data.plan.title || '제목 없음'}</a>}
        {Object.entries(data.sources || {}).map(([slot, s]) => carousel
        ? <a key={slot} className="st-pill st-pill-gray st-pill-link" style={{ fontSize: 14 }} href={s.permalink || `/studio?p=reference&ref=${encodeURIComponent(s.id)}`} target="_blank" rel="noreferrer">{CAROUSEL_SLOTS[slot]} · {s.label}</a>
        : s.kind === 'reel'
        // A reference video opens in a new tab (Instagram, or its 레퍼런스 분석 page for an uploaded video), so the plan being written stays as it is.
        ? <a key={slot} className="st-pill st-pill-gray st-pill-link" style={{ fontSize: 14 }} href={s.permalink || `/studio?p=reference&ref=${encodeURIComponent(s.id)}`} target="_blank" rel="noreferrer" title="레퍼런스 영상 보기"><Play size={13} />{SLOT_LABELS[slot]} · {s.label}</a>
        : <span key={slot} className="st-pill st-pill-gray" style={{ fontSize: 14 }}>{SLOT_LABELS[slot]} · {s.label}</span>)}</div>}
      {session.ask && session.ask.stage === session.stage && !generating ? <AskCard ask={session.ask} busy={chatBusy} onAnswer={a => send(a, { openChat: false })} />
        : generating ? <div className="st-stack">{session.stage === 'script' && <ScriptPreview preview={session.job?.preview} />}<HookLoader title={`훅ai가 ${STAGES.find(([id]) => id === session.stage)?.[1]} 만드는 중`} stages={GEN_STAGES} stageIndex={genStage(session.job?.doing, elapsed)} startedAt={session.job.startedAt}
            reason={waitReason(session.job?.doing, { stage: session.stage, researched: Boolean(session.topic?.research?.facts?.length || session.topic?.research?.reviews?.length) })} />
            <div className="st-row" style={{ justifyContent: 'center', gap: 8 }}>
              <button type="button" className="st-btn st-btn-ghost" onClick={cancel}><X size={18} />취소하고 돌아가기</button>
              {skippable.has(session.stage) && <button type="button" className="st-btn st-btn-ghost" onClick={skipRunning}>이 단계 건너뛰기<ArrowRight size={18} /></button>}
            </div></div>
        : failed ? <div className="st-card st-stack"><div className="st-error">{session.job.error}</div><button type="button" className="st-btn st-btn-primary" onClick={() => toStage(session.stage, true)}><RotateCcw size={18} />다시 만들기</button></div>
        : session.stage === 'topic' ? <TopicStage session={session} save={save} onSuggest={brief => send(brief ? `주제 제안해줘. 내용: ${brief.slice(0, 1500)}` : '주제 제안해줘')} onBrief={setBriefLive}
            onPickSaved={t => pickTopic({ title: t.title, angle: t.angle, promise: t.promise, category: t.category || '기타', facts: [] })} />
        : !stageReady ? (failed ? null : <HookLoader title="준비 중" stages={GEN_STAGES} stageIndex={0} />)
        : carousel ? (session.stage === 'cover' ? <CoverStage key={key} carousel={session} save={save} />
          : session.stage === 'body' ? <BodyStage key={`${key}-${session.body.chosen}-${session.body.edited ? 'e' : 'o'}`} carousel={session} save={save} />
          : session.stage === 'slides' ? <SlidesStage key={`${key}-${session.slides.template}`} carousel={session} save={save} onRedo={() => toStage('slides', true)} />
          : session.stage === 'design' ? <DesignStage key={key} carousel={session} images={data.images || {}} save={save} />
          : session.stage === 'caption' ? <CarouselCaptionStage key={`${key}-${session.caption.chosen}-${session.caption.edited ? 'e' : 'o'}`} carousel={session} save={save} />
          : <CarouselDone carousel={session} images={data.images || {}} />)
        : session.stage === 'thumbnail' ? <ThumbnailStage key={`${version}-${session.thumbnail.applied?.text || ''}`} session={session} save={save} restore={restorePick} />
        : session.stage === 'script' ? <ScriptStage key={`${version}-${session.script.chosen}-${session.script.edited ? 'e' : 'o'}-${session.script.history?.length || 0}`} session={session} save={save} onQuick={send} />
        : session.stage === 'filming' ? <FilmingStage session={session} save={save} />
        : session.stage === 'caption' ? <CaptionStage key={`${version}-${session.caption.chosen}-${session.caption.edited ? 'e' : 'o'}-${session.caption.history?.length || 0}`} session={session} save={save} />
        : <DoneStage session={session} onSaveFormula={saveFormula} save={save} version={version} />}
      {(carousel ? session.placeholders || [] : openBlanks(session)).length > 0 && session.stage !== 'done' && session.stage !== 'topic' && <FillNote items={carousel ? session.placeholders : openBlanks(session)} before={carousel ? '올리기' : '촬영'} small />}
      {session.stage !== 'done' && !generating && <div className="st-wizard-foot">
        {idx > 0 && <button type="button" className="st-btn st-btn-ghost st-btn-big" onClick={() => toStage(ORDER[idx - 1])}><ArrowLeft size={20} />이전</button>}
        {session.stage !== 'topic' && session.stage !== 'design' && stageReady && <button type="button" className="st-btn st-btn-ghost st-btn-big" onClick={() => toStage(session.stage, true)}><RotateCcw size={18} />다시</button>}
        {session.stage === 'topic' ? <button type="button" className="st-btn st-btn-primary st-btn-big" disabled={topicStep.disabled} onClick={topicStep.run}>{topicStep.label}<ArrowRight size={20} /></button>
          : <button type="button" className="st-btn st-btn-primary st-btn-big" disabled={!stageReady} onClick={() => toStage(ORDER[idx + 1])}>{nextLabel}<ArrowRight size={20} /></button>}
        {skippable.has(ORDER[idx + 1]) && (session.stage === 'topic' ? hasTopic && !topicStale : stageReady) && <button type="button" className="st-btn st-btn-ghost st-btn-big" onClick={() => toStage(ORDER[idx + 2])}>{STAGES.find(([id]) => id === ORDER[idx + 1])?.[1]} 건너뛰기</button>}
      </div>}
    </div>
    <ChatPanel session={session} messages={data.messages} pending={pending} busy={chatBusy || awaitingOpener} onSend={send} onPickTopic={pickTopic} onApply={apply} appliedId={appliedId} open={chatOpen} setOpen={setChatOpen} />
  </div>
}

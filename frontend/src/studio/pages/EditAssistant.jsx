import { useCallback, useEffect, useRef, useState } from 'react'
import { Wand2, LoaderCircle, Send, Download, Undo2 } from 'lucide-react'
import { studio } from '../api'

// 훅ai에게 통째로 맡기기: the student hands the video over and 훅ai edits it (what stays, the 편집 틀, the words on
// screen); after that they ask for changes in words. 훅ai works on the server for a few minutes, so this panel follows
// it, and when it is done the page takes the new edit in as one step the student can undo.
const HAND_OVER = '이 영상을 통째로 맡길게요.'
const ASKS = ['제목을 더 짧게 바꿔줘', '다른 느낌의 틀로 바꿔줘', '강조를 조금 줄여줘']

export default function EditAssistant({ media, save, onEdited, onBusy, onExport, toast }) {
  const [chat, setChat] = useState(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const followed = useRef(null)   // the run this page saw working, so its result is taken in once
  const end = useRef(null)
  const busy = chat?.run?.status === 'running'

  const take = useCallback(next => {
    setChat(next)
    const run = next.run
    if (run?.status === 'running') followed.current = run.id
    else if (run && followed.current === run.id) {
      followed.current = null
      if (run.status === 'done' && run.changed) onEdited()
    }
  }, [onEdited])
  useEffect(() => { studio.assistant(media.id).then(take).catch(() => setChat({ messages: [], run: null, left: 0 })) }, [media.id, take])
  useEffect(() => {
    if (!busy) return undefined
    const timer = setInterval(() => { studio.assistant(media.id).then(take).catch(() => {}) }, 2500)
    return () => clearInterval(timer)
  }, [busy, media.id, take])
  useEffect(() => { onBusy(busy || sending) }, [busy, sending, onBusy])
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [chat?.messages.length, busy])

  const send = async message => {
    const words = message.trim()
    if (!words || busy || sending) return
    setSending(true)
    try {
      const revision = await save()
      if (revision === null) return
      take(await studio.askAssistant(media.id, revision, words))
      setText('')
    } catch (e) { toast({ kind: 'failed', title: '훅ai에게 전하지 못했어요', body: e.message }) } finally { setSending(false) }
  }

  if (!chat) return <p className="st-muted">불러오는 중…</p>
  const started = chat.messages.length > 0
  const failed = chat.run?.status === 'failed'
  return <div className="st-ea">
    {!started && <article className="st-ve-note">
      <strong>훅ai에게 통째로 맡기기</strong>
      <p>남길 말과 뺄 곳을 정하고, 영상에 맞는 편집 틀을 골라 제목·자막 강조·카드·마무리·캡션까지 훅ai가 편집해요. 3~5분쯤 걸리고, 끝나면 왼쪽 영상에서 바로 볼 수 있어요.</p>
      <label className="st-ea-wish">원하는 느낌이 있으면 적어 주세요 (안 적어도 돼요)
        <textarea rows={2} maxLength={1000} value={text} placeholder="예: 깔끔하게, 제목은 짧게" onChange={e => setText(e.target.value)} /></label>
      <button type="button" className="st-btn st-btn-primary st-btn-lg" disabled={sending} onClick={() => send(text.trim() ? `${HAND_OVER} ${text.trim()}` : HAND_OVER)}>{sending ? <LoaderCircle size={20} className="st-spin" /> : <Wand2 size={20} />}이 영상 맡기기</button>
    </article>}

    {started && <ol className="st-ea-talk" aria-live="polite">
      {chat.messages.map((m, i) => <li key={i} className={m.role === 'user' ? 'is-me' : 'is-ai'}>{m.role !== 'user' && <b>훅ai</b>}<p>{m.text}</p></li>)}
      {busy && <li className="is-ai is-working"><b>훅ai</b><p><LoaderCircle size={16} className="st-spin" /> {chat.run.step || '편집하는 중'}…<small>3~5분쯤 걸려요. 끝날 때까지 편집 화면은 잠시 잠겨 있어요.</small></p></li>}
      {failed && <li className="is-ai is-failed"><b>훅ai</b><p>{chat.run.error}</p></li>}
      <li ref={end} aria-hidden="true" />
    </ol>}

    {started && !busy && <>
      {chat.run?.status === 'done' && <div className="st-ea-after">
        <span className="st-muted st-small"><Undo2 size={14} /> 마음에 안 들면 위의 되돌리기를 누르세요.</span>
        <button type="button" className="st-btn st-btn-sm st-btn-primary" onClick={onExport}><Download size={15} />이대로 영상 받기</button>
      </div>}
      <div className="st-ea-asks">{ASKS.map(ask => <button type="button" key={ask} className="st-btn st-btn-sm" disabled={sending} onClick={() => send(ask)}>{ask}</button>)}</div>
      <form className="st-ea-form" onSubmit={e => { e.preventDefault(); void send(text) }}>
        <textarea rows={2} maxLength={1000} value={text} placeholder="고칠 곳을 말로 알려 주세요. 예: 처음 인사는 빼줘" aria-label="훅ai에게 할 말" onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text) } }} />
        <button type="submit" className="st-btn st-btn-primary" disabled={sending || !text.trim()}>{sending ? <LoaderCircle size={18} className="st-spin" /> : <Send size={18} />}보내기</button>
      </form>
      <p className="st-muted st-small">오늘 이 영상으로 {chat.left}번 더 말할 수 있어요.</p>
    </>}
  </div>
}

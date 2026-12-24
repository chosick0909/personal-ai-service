import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Copy, ListChecks, Quote, RefreshCw, Sparkles, Type, UserRound, Wand2 } from 'lucide-react'
import HookAvatar from '../studio/HookAvatar'
import { apiFetch } from '../lib/api'
import '../studio/studio.css'
import './profile.css'

// 프로필 만들기 (/profile): anyone writes who they are and what they post, and 훅ai writes the Instagram profile that
// makes a visitor follow (name line + four bio lines, three takes) and the cover titles of three posts to make first.
// The free taste of 훅ai's copywriting, leading to the studio, where the same craft plans the whole reel.
const KEEP = 'hookai:profile-maker'
const STEPS = ['같은 분야에서 터진 계정들의 프로필 감각을 읽고 있어요', '이름 칸에 넣을 검색 키워드를 고르고 있어요', '팔로우할 이유가 보이는 소개글을 쓰고 있어요', '첫 콘텐츠 제목을 다듬고 있어요', '글자 수와 사실을 한 번 더 확인하고 있어요']
const count = text => String(text || '').length
const errorText = payload => payload?.error?.message || payload?.message || '프로필을 만들지 못했어요. 잠시 후 다시 시도해 주세요.'

function CopyButton({ text, label }) {
  const [done, setDone] = useState(false)
  return <button type="button" className="st-btn st-btn-sm pm-copy" onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }) }}>
    {done ? <Check size={15} /> : <Copy size={15} />}{done ? '복사했어요' : label}</button>
}

function ProfilePreview({ profile, nickname, goal, limits }) {
  const bio = profile.lines.join('\n')
  const handle = (nickname || profile.name.split('|')[0] || 'my.account').trim().replace(/\s+/g, '_').toLowerCase().slice(0, 20)
  return <div className="pm-phone">
    <div className="pm-phone-top"><strong>{handle}</strong></div>
    <div className="pm-phone-head">
      <div className="pm-avatar">{(nickname || profile.name).trim().slice(0, 1)}</div>
      <div className="pm-stats"><span><b>0</b>게시물</span><span><b>0</b>팔로워</span><span><b>0</b>팔로잉</span></div>
    </div>
    <p className="pm-name">{profile.name}</p>
    <p className="pm-bio">{bio}</p>
    {goal && <p className="pm-link">🔗 내 프로필 링크</p>}
    <div className="pm-phone-btns"><span>팔로우</span><span>메시지</span></div>
    <div className="pm-counts"><span className={count(profile.name) > limits.name ? 'is-over' : ''}>이름 칸 {count(profile.name)}/{limits.name}자</span><span className={count(bio) > limits.bio ? 'is-over' : ''}>소개글 {count(bio)}/{limits.bio}자</span></div>
  </div>
}

// embedded: shown inside the studio (its menu, title and sign-in are the studio's); onPlan opens the studio's new plan.
const GETS = [[UserRound, '팔로우를 부르는 프로필 3안'], [ListChecks, '줄마다 왜 이렇게 썼는지'], [Type, '먼저 올릴 콘텐츠 제목 3개']]

export default function ProfileMaker({ embedded = false, onPlan }) {
  const [result, setResult] = useState(() => { try { return JSON.parse(sessionStorage.getItem(KEEP) || 'null') } catch { return null } })
  const [form, setForm] = useState(() => ({ about: '', topic: '', nickname: '', goal: '', ...(result?.input || {}) }))
  // Two pages: the form, and the result (shown once there is one, until the visitor goes back to edit).
  const [view, setView] = useState(() => result ? 'result' : 'form')
  const [pick, setPick] = useState(0)
  const [busy, setBusy] = useState(false)
  const [step, setStep] = useState(0)
  const [error, setError] = useState('')
  const [quota, setQuota] = useState(null)
  const top = useRef(null)
  useEffect(() => { if (!embedded) document.title = '프로필 만들기 · 훅ai'; apiFetch('/api/profile-maker', { timeoutMs: 15000 }).then(r => r.json()).then(setQuota).catch(() => {}) }, [])
  useEffect(() => { if (!busy) return; setStep(0); const t = setInterval(() => setStep(s => Math.min(STEPS.length - 1, s + 1)), 12000); return () => clearInterval(t) }, [busy])
  const go = next => { setView(next); setTimeout(() => top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30) }
  const set = key => e => setForm(f => ({ ...f, [key]: e.target.value }))
  const ready = form.about.trim().length >= 2 && form.topic.trim().length >= 2 && !busy && quota?.left !== 0
  const make = async () => {
    if (!ready) return
    setBusy(true); setError(''); go('form')
    try {
      const response = await apiFetch('/api/profile-maker', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form), timeoutMs: 300000 })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) { setError(errorText(payload)); return }
      const value = { ...payload, input: form }
      setResult(value); setPick(0); setQuota(q => q ? { ...q, left: payload.left ?? q.left } : q)
      try { sessionStorage.setItem(KEEP, JSON.stringify(value)) } catch { /* private mode */ }
      go('result')
    } catch { setError('연결이 끊겼어요. 잠시 후 다시 시도해 주세요.') } finally { setBusy(false) }
  }
  const profile = result?.profiles?.[pick]
  // Not open to this visitor yet (tried on chosen accounts first).
  if (quota?.enabled === false) return embedded ? null : <main className="st pm" style={{ gridTemplateColumns: '1fr' }}>
    <header className="pm-top"><a href="/" className="pm-logo">훅ai</a></header>
    <div className="st-empty"><strong>프로필 만들기는 곧 열려요</strong><span>조금만 기다려 주세요.</span><a className="st-btn" href="/">홈으로</a></div></main>
  // The studio sends a visitor who is not signed in through its own sign-in and back.
  const studio = '/studio?p=new'
  const quotaText = quota && !quota.unlimited ? (quota.left > 0 ? `오늘 ${quota.left}번 더 만들 수 있어요` : '오늘 만들 수 있는 3번을 다 썼어요. 내일 다시 만들어 주세요.') : ''
  const Shell = embedded ? 'div' : 'main'
  const input = result?.input || form
  return <Shell className={embedded ? 'pm pm-embedded' : 'st pm'} style={embedded ? undefined : { gridTemplateColumns: '1fr' }}>
    {!embedded && <header className="pm-top"><a href="/" className="pm-logo">훅ai</a><a className="st-btn st-btn-sm" href="/studio">{quota?.signedIn ? '스튜디오로 가기' : '로그인'}</a></header>}
    <div ref={top} className="pm-anchor" />

    {view === 'form' && <div className="pm-home">
      <section className="pm-hero">
        <HookAvatar size={64} />
        <h1>보자마자 팔로우하게 되는<br /><em>인스타 프로필, 훅ai가 써 드려요</em></h1>
        <p className="pm-sub">나를 소개하는 말과 올리는 콘텐츠만 적어 주세요. 50만 조회를 넘긴 계정들의 프로필을 분야별로 학습한 훅ai가 이름 칸·소개글과 첫 콘텐츠 제목까지 써 드려요.</p>
        <ul className="pm-gets">{GETS.map(([Icon, text]) => <li key={text}><Icon size={16} />{text}</li>)}</ul>
      </section>

      {busy ? <section className="pm-composer pm-wait" aria-live="polite">
        <div className="pm-wait-face"><HookAvatar size={56} /></div>
        <strong>훅ai가 프로필을 쓰고 있어요</strong>
        <div className="pm-progress"><span style={{ width: `${Math.round((step + 1) / STEPS.length * 100)}%` }} /></div>
        <ol>{STEPS.map((text, i) => <li key={i} className={i < step ? 'is-done' : i === step ? 'is-now' : ''}><span className="pm-tick">{i < step ? <Check size={13} /> : i + 1}</span>{text}</li>)}</ol>
        <p className="st-muted st-small">이 화면을 그대로 두면 결과 화면으로 넘어가요.</p>
      </section> : <section className="pm-composer">
        <label className="pm-about">
          <span className="pm-label">나를 소개해 주세요<span className="pm-need">필수</span></span>
          <textarea rows={3} maxLength={600} value={form.about} onChange={set('about')} placeholder="예: 아이 둘 키우는 워킹맘이고 영양사로 8년 일했어요. 퇴근하고 30분 안에 만드는 집밥을 올려요." />
        </label>
        <div className="pm-fields">
          <label className="pm-field pm-field-wide"><span className="pm-label">어떤 콘텐츠를 올리나요?<span className="pm-need">필수</span></span>
            <input maxLength={300} value={form.topic} onChange={set('topic')} placeholder="예: 30분 집밥 레시피, 아이 식단" /></label>
          <label className="pm-field"><span className="pm-label">부르는 이름<small>있으면</small></span>
            <input maxLength={30} value={form.nickname} onChange={set('nickname')} placeholder="예: 집밥쌤" /></label>
          <label className="pm-field"><span className="pm-label">프로필 링크로 보낼 곳<small>있으면</small></span>
            <input maxLength={200} value={form.goal} onChange={set('goal')} placeholder="예: 무료 식단표, 공구, 강의 신청" /></label>
        </div>
        {error && <p className="pm-error">{error}</p>}
        <div className="pm-composer-foot">
          <p className="st-muted st-small">적은 사실만 씁니다. 연차·숫자·성과는 적어 주셔야 들어가요.<br />적은 내용과 결과는 더 나은 카피를 위해 저장돼요.{quotaText && <><br /><b>{quotaText}</b></>}</p>
          <button type="button" className="st-btn st-btn-primary st-btn-lg" disabled={!ready} onClick={make}><Wand2 size={20} />프로필 만들기</button>
        </div>
      </section>}
      {result && !busy && <button type="button" className="pm-back-link" onClick={() => go('result')}>지난 결과 보기<ArrowRight size={16} /></button>}
    </div>}

    {view === 'result' && profile && <div className="pm-done">
      <section className="pm-done-head">
        <HookAvatar size={44} />
        <div className="pm-done-text">
          <h2>훅ai가 쓴 프로필이에요</h2>
          <p className="st-muted">{result.field && <span className="st-pill">{result.field}</span>}<span className="pm-done-input">{input.topic} · {input.about}</span></p>
        </div>
        <div className="pm-done-actions">
          <button type="button" className="st-btn st-btn-sm" onClick={() => go('form')}><ArrowLeft size={16} />다시 입력하기</button>
          <button type="button" className="st-btn st-btn-sm" disabled={!ready} onClick={make}><RefreshCw size={16} />같은 내용으로 다시 만들기</button>
        </div>
      </section>
      {quotaText && <p className="st-muted st-small pm-quota-right">{quotaText}</p>}

      <section className="pm-board">
        <div className="pm-stage">
          <div className="st-seg pm-angles" role="tablist">{result.profiles.map((p, i) => <button key={i} type="button" role="tab" aria-selected={pick === i} className={pick === i ? 'is-on' : ''} onClick={() => setPick(i)}>{i + 1}안 · {p.label}</button>)}</div>
          <ProfilePreview profile={profile} nickname={result.input?.nickname} goal={result.input?.goal} limits={result.limits || { name: 30, bio: 150 }} />
          <div className="pm-copies"><CopyButton text={profile.name} label="이름 칸 복사" /><CopyButton text={profile.lines.join('\n')} label="소개글 복사" /></div>
          <p className="pm-stage-note">인스타그램 → 프로필 편집 → '이름'과 '소개'에 붙여 넣으면 돼요.{profile.nameMade ? ' 부르는 이름은 훅ai가 지었어요. 쓰고 있는 이름이 있으면 바꿔 넣으세요.' : ''}</p>
        </div>
        <div className="pm-reasons">
          <div className="pm-why"><Quote size={22} /><div><span>이 프로필을 보면 팔로우하게 되는 이유</span><p>{profile.why}</p></div></div>
          {(profile.nameWhy || profile.lineWhys?.length > 0) && <div className="pm-lines">
            <h3>한 줄씩, 왜 이렇게 썼는지</h3>
            <ol>
              {profile.nameWhy && <li><span className="pm-mark">이름</span><div><b>{profile.name}</b><p>{profile.nameWhy}</p></div></li>}
              {profile.lines.map((line, i) => profile.lineWhys?.[i] ? <li key={i}><span className="pm-mark">{i + 1}줄</span><div><b>{line}</b><p>{profile.lineWhys[i]}</p></div></li> : null)}
            </ol>
          </div>}
        </div>
      </section>

      <section className="pm-titles">
        <header><h2>이 계정에서 먼저 올릴 콘텐츠</h2><p className="st-muted">프로필이 한 약속을 첫 콘텐츠로 증명하는 주제예요. 썸네일 문구로 그대로 쓸 수 있게 썼어요.</p></header>
        <div className="pm-covers">{result.titles.map((t, i) => <article key={i} className="pm-cover">
          <div className="pm-cover-face"><small>{String(i + 1).padStart(2, '0')}</small><span>{t.title}</span></div>
          <div className="pm-cover-why"><span className="st-pill">{t.principle}</span><p>{t.why}</p><CopyButton text={t.title} label="제목 복사" /></div>
        </article>)}</div>
      </section>

      <section className="pm-next">
        <HookAvatar size={52} />
        <div><strong>이 제목으로 첫 릴스 대본까지 받아 보세요</strong>
          <p>훅ai 스튜디오는 같은 카피 감각으로 첫 문장, 촬영 대본, 캡션까지 한 편을 통째로 기획해요.</p></div>
        {onPlan ? <button type="button" className="st-btn st-btn-lg pm-next-btn" onClick={onPlan}>훅ai로 첫 릴스 기획하기<ArrowRight size={20} /></button> : <a className="st-btn st-btn-lg pm-next-btn" href={studio}>훅ai로 첫 릴스 기획하기<ArrowRight size={20} /></a>}
      </section>
    </div>}
  </Shell>
}

import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, Copy, LoaderCircle, Sparkles, Wand2 } from 'lucide-react'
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
export default function ProfileMaker({ embedded = false, onPlan }) {
  const [form, setForm] = useState({ about: '', topic: '', nickname: '', goal: '' })
  const [result, setResult] = useState(() => { try { return JSON.parse(sessionStorage.getItem(KEEP) || 'null') } catch { return null } })
  const [pick, setPick] = useState(0)
  const [busy, setBusy] = useState(false)
  const [step, setStep] = useState(0)
  const [error, setError] = useState('')
  const [quota, setQuota] = useState(null)
  const top = useRef(null)
  useEffect(() => { if (!embedded) document.title = '프로필 만들기 · 훅ai'; apiFetch('/api/profile-maker', { timeoutMs: 15000 }).then(r => r.json()).then(setQuota).catch(() => {}) }, [])
  useEffect(() => { if (!busy) return; setStep(0); const t = setInterval(() => setStep(s => Math.min(STEPS.length - 1, s + 1)), 9000); return () => clearInterval(t) }, [busy])
  const set = key => e => setForm(f => ({ ...f, [key]: e.target.value }))
  const ready = form.about.trim().length >= 2 && form.topic.trim().length >= 2 && !busy && quota?.left !== 0
  const make = async () => {
    if (!ready) return
    setBusy(true); setError('')
    try {
      const response = await apiFetch('/api/profile-maker', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form), timeoutMs: 300000 })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) { setError(errorText(payload)); return }
      const value = { ...payload, input: form }
      setResult(value); setPick(0); setQuota(q => q ? { ...q, left: payload.left ?? q.left } : q)
      try { sessionStorage.setItem(KEEP, JSON.stringify(value)) } catch { /* private mode */ }
      setTimeout(() => top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
    } catch { setError('연결이 끊겼어요. 잠시 후 다시 시도해 주세요.') } finally { setBusy(false) }
  }
  const profile = result?.profiles?.[pick]
  // Not open to this visitor yet (tried on chosen accounts first).
  if (quota?.enabled === false) return embedded ? null : <main className="st pm" style={{ gridTemplateColumns: '1fr' }}>
    <header className="pm-top"><a href="/" className="pm-logo">훅ai</a></header>
    <div className="st-empty"><strong>프로필 만들기는 곧 열려요</strong><span>조금만 기다려 주세요.</span><a className="st-btn" href="/">홈으로</a></div></main>
  // The studio sends a visitor who is not signed in through its own sign-in and back.
  const studio = '/studio?p=new'
  const Shell = embedded ? 'div' : 'main'
  return <Shell className={embedded ? 'pm pm-embedded' : 'st pm'} style={embedded ? undefined : { gridTemplateColumns: '1fr' }}>
    {!embedded && <><header className="pm-top"><a href="/" className="pm-logo">훅ai</a><a className="st-btn st-btn-sm" href="/studio">{quota?.signedIn ? '스튜디오로 가기' : '로그인'}</a></header>
    <section className="pm-hero">
      <span className="st-pill"><Sparkles size={14} />무료 · 가입 없이</span>
      <h1>팔로우할 수밖에 없는 프로필,<br />훅ai가 써 드려요</h1>
      <p className="st-muted">나를 소개하는 말과 올리는 콘텐츠만 적으면, 50만 조회를 넘긴 계정들의 프로필 감각으로 이름 칸·소개글과 첫 콘텐츠 제목까지 바로 써 드려요.</p>
    </section></>}

    <section className="st-card pm-form">
      <label><span>나를 소개해 주세요<span className="pm-need">필수</span></span>
        <textarea rows={4} maxLength={600} value={form.about} onChange={set('about')} placeholder="예: 아이 둘 키우는 워킹맘이고 영양사로 8년 일했어요. 퇴근하고 30분 안에 만드는 집밥을 올려요." /></label>
      <label><span>어떤 콘텐츠를 올리나요?<span className="pm-need">필수</span></span>
        <input maxLength={300} value={form.topic} onChange={set('topic')} placeholder="예: 30분 집밥 레시피, 아이 식단" /></label>
      <div className="pm-row">
        <label><span>부르는 이름 <small>(있으면)</small></span><input maxLength={30} value={form.nickname} onChange={set('nickname')} placeholder="예: 집밥쌤" /></label>
        <label><span>프로필 링크로 보낼 곳 <small>(있으면)</small></span><input maxLength={200} value={form.goal} onChange={set('goal')} placeholder="예: 무료 식단표, 공구, 강의 신청" /></label>
      </div>
      <p className="st-muted st-small">적은 사실만 씁니다. 연차·숫자·성과는 적어 주셔야 들어가요.</p>
      {error && <p className="pm-error">{error}</p>}
      <button type="button" className="st-btn st-btn-primary st-btn-lg" disabled={!ready} onClick={make}>
        {busy ? <><LoaderCircle size={20} className="st-spin" />{STEPS[step]}</> : <><Wand2 size={20} />{result ? '다시 만들기' : '프로필 만들기'}</>}</button>
      {quota && !quota.unlimited && <p className="st-muted st-small pm-quota">{quota.left > 0 ? `오늘 ${quota.left}번 더 만들 수 있어요` : '오늘 만들 수 있는 3번을 다 썼어요. 내일 다시 만들어 주세요.'}</p>}
    </section>

    {profile && <section className="pm-result" ref={top}>
      <h2>훅ai가 쓴 프로필 3안</h2>
      <div className="pm-tabs" role="tablist">{result.profiles.map((p, i) => <button key={i} type="button" role="tab" aria-selected={pick === i} className={pick === i ? 'is-on' : ''} onClick={() => setPick(i)}>{i + 1}안 · {p.label}</button>)}</div>
      <div className="pm-take">
        <ProfilePreview profile={profile} nickname={result.input?.nickname} goal={result.input?.goal} limits={result.limits || { name: 30, bio: 150 }} />
        <div className="pm-take-side">
          <div className="st-card pm-why"><strong>이 프로필을 보면 팔로우하게 되는 이유</strong><p>{profile.why}</p></div>
          {(profile.nameWhy || profile.lineWhys?.length > 0) && <div className="st-card pm-lines">
            <strong>한 줄씩, 왜 이렇게 썼는지</strong>
            <ol>
              {profile.nameWhy && <li><span className="pm-line-text"><em>이름 칸</em>{profile.name}</span><p>{profile.nameWhy}</p></li>}
              {profile.lines.map((line, i) => profile.lineWhys?.[i] ? <li key={i}><span className="pm-line-text"><em>{i + 1}줄</em>{line}</span><p>{profile.lineWhys[i]}</p></li> : null)}
            </ol>
          </div>}
          <div className="pm-copies"><CopyButton text={profile.name} label="이름 칸 복사" /><CopyButton text={profile.lines.join('\n')} label="소개글 복사" /></div>
          {profile.nameMade && <p className="st-muted st-small">부르는 이름은 훅ai가 지었어요. 쓰고 있는 이름이 있으면 바꿔 넣으세요.</p>}
          <p className="st-muted st-small">인스타그램 → 프로필 편집 → '이름'과 '소개'에 붙여 넣으면 돼요.</p>
        </div>
      </div>

      <h2>이 계정에서 먼저 올릴 콘텐츠</h2>
      <p className="st-muted">프로필이 한 약속을 첫 콘텐츠로 증명하는 주제예요. 썸네일에 그대로 쓸 수 있게 썼어요.</p>
      <div className="pm-covers">{result.titles.map((t, i) => <article key={i} className="pm-cover">
        <div className="pm-cover-face"><span>{t.title}</span></div>
        <div className="pm-cover-why"><span className="st-pill">{t.principle}</span><p>{t.why}</p><CopyButton text={t.title} label="제목 복사" /></div>
      </article>)}</div>

      <div className="st-card pm-next">
        <div><strong>이 제목으로 대본까지 받아 보세요</strong>
          <p className="st-muted">훅ai 스튜디오는 같은 카피 감각으로 첫 문장, 촬영 대본, 캡션까지 한 편을 통째로 기획해요.</p></div>
        {onPlan ? <button type="button" className="st-btn st-btn-primary st-btn-lg" onClick={onPlan}>훅ai로 첫 릴스 기획하기<ArrowRight size={20} /></button> : <a className="st-btn st-btn-primary st-btn-lg" href={studio}>훅ai로 첫 릴스 기획하기<ArrowRight size={20} /></a>}
      </div>
    </section>}
  </Shell>
}

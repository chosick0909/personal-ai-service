import { useEffect, useState } from 'react'
import { creatorRequest } from '../lib/creatorApi'
import { rememberMemberProfile as remember } from '../lib/memberProfile'
import { FabricBackgroundOverlay } from './FabricBackground'
import { FABRIC_DARK_BACKGROUND } from '../styles/fabricBackground'

// 이름·전화번호 입력: asked once right after sign-in, of new and existing members alike. A Google sign-up has no form,
// and the name its profile carries is often not a real one. The consent wording below goes with CONSENT_VERSION in
// backend/src/creator-tools/member-profile.js: change both together.

// 010-1234-5678 as it is typed; a number from abroad (+…) is left as written.
function formatPhone(value) {
  if (value.trim().startsWith('+')) return value.replace(/[^\d+\s-]/g, '').slice(0, 20)
  const d = value.replace(/\D/g, '').slice(0, 11)
  if (d.length < 4) return d
  if (d.length < 8) return `${d.slice(0, 3)}-${d.slice(3)}`
  return `${d.slice(0, 3)}-${d.slice(3, d.length - 4)}-${d.slice(-4)}`
}

export default function MemberProfileGate({ user, onDone, onLogout }) {
  const userId = user?.id || ''
  const [asking, setAsking] = useState(false)
  const [name, setName] = useState(() => String(user?.user_metadata?.display_name || ''))
  const [phone, setPhone] = useState('')
  const [consent, setConsent] = useState(false)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let stale = false
    creatorRequest('/member-profile').then(result => {
      if (stale) return
      if (result?.required) return setAsking(true)
      if (result?.profile) remember(userId)
      onDone()
    // Nobody is held here because the check itself failed; it runs again on the next visit.
    }).catch(() => { if (!stale) onDone() })
    return () => { stale = true }
  // onDone is a new function on every render of the caller; the check belongs to the member, not to it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  if (!asking) {
    return <main className="hk-brand relative flex min-h-screen items-center justify-center bg-[#0F1117] px-5 text-[#F3F4F6]">
      <div className="rounded-[24px] border border-[#2F3543] bg-[#121722] px-6 py-5 text-sm text-[#AEB6C5] shadow-[0_18px_50px_rgba(0,0,0,0.32)]">작업 공간을 준비하는 중...</div>
    </main>
  }

  const submit = async event => {
    event.preventDefault()
    if (saving) return
    if (name.trim().length < 2) return setError('이름을 입력해 주세요.')
    if (phone.replace(/\D/g, '').length < 9) return setError('휴대폰 번호를 입력해 주세요.')
    if (!consent) return setError('개인정보 수집·이용에 동의해 주세요.')
    setSaving(true)
    setError('')
    try {
      await creatorRequest('/member-profile', { method: 'PUT', body: { name, phone, consent: true } })
      remember(userId)
      onDone()
    } catch (failure) {
      // The server's own sentence for a name or number it turned down; anything else gets a plain one.
      const known = ['INVALID_NAME', 'INVALID_PHONE', 'CONSENT_REQUIRED', 'PROFILE_UNAVAILABLE'].includes(failure?.code)
      setError(known ? String(failure.message).replace(/^\[[^\]]+\]\s*/, '').replace(/\s*·\s*requestId:.+$/i, '').trim() : '저장하지 못했어요. 잠시 후 다시 시도해 주세요.')
      setSaving(false)
    }
  }

  return <main className="hk-brand relative flex min-h-screen items-center justify-center overflow-hidden bg-[#0D0F14] px-6 py-10" style={FABRIC_DARK_BACKGROUND}>
    <FabricBackgroundOverlay />
    <form onSubmit={submit} noValidate className="hk-auth-card relative w-full max-w-[440px] overflow-hidden rounded-[34px] border border-[#3a414f] bg-[linear-gradient(180deg,rgba(19,23,32,0.96)_0%,rgba(15,19,28,0.94)_100%)] p-8 shadow-[0_34px_90px_rgba(0,0,0,0.62)] backdrop-blur-xl">
      <h1 className="text-center text-[28px] font-bold leading-tight tracking-[-0.04em] text-[#F8FAFC]">이름과 휴대폰 번호를<br />알려주세요</h1>
      <p className="mt-3 text-center text-sm leading-6 text-[#9CA3AF]">수강생 확인과 서비스 안내에 사용해요.<br />한 번만 입력하면 돼요.</p>

      <div className="mt-8 grid gap-4">
        <label className="grid gap-2">
          <span className="text-sm font-medium text-[#CBD5E1]">이름 (실명)</span>
          <input value={name} onChange={event => { setName(event.target.value); setError('') }} placeholder="홍길동" autoComplete="name" maxLength={30}
            className="warp-input h-12 rounded-2xl px-4 text-sm outline-none transition" />
        </label>
        <label className="grid gap-2">
          <span className="text-sm font-medium text-[#CBD5E1]">휴대폰 번호</span>
          <input value={phone} onChange={event => { setPhone(formatPhone(event.target.value)); setError('') }} placeholder="010-1234-5678" type="tel" inputMode="tel" autoComplete="tel"
            className="warp-input h-12 rounded-2xl px-4 text-sm outline-none transition" />
        </label>
        <div className="mt-1 grid gap-2">
          <div className="flex items-start justify-between gap-3">
            <label className="inline-flex items-start gap-2 text-sm leading-5 text-[#CBD5E1]">
              <input type="checkbox" checked={consent} onChange={event => { setConsent(event.target.checked); setError('') }}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border border-[#4B5563] bg-[#171B24] accent-[#D1D5DB]" />
              [필수] 개인정보 수집·이용에 동의합니다.
            </label>
            <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)} className="shrink-0 text-xs leading-5 text-[#A1A8B5] underline underline-offset-2">{open ? '접기' : '내용 보기'}</button>
          </div>
          {open && <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-xs leading-5 text-[#AEB6C5]">
            <dt className="font-medium text-[#CBD5E1]">수집 항목</dt><dd>이름, 휴대폰 번호</dd>
            <dt className="font-medium text-[#CBD5E1]">수집 목적</dt><dd>수강생 본인 확인, 서비스 안내 및 문의 응대</dd>
            <dt className="font-medium text-[#CBD5E1]">보관 기간</dt><dd>회원 탈퇴 시까지</dd>
            <dd className="col-span-2">동의하지 않을 수 있으며, 동의하지 않으면 서비스를 이용할 수 없습니다.</dd>
          </dl>}
        </div>
      </div>

      {error ? <div role="alert" className="mt-4 text-sm text-[#dc2626]">{error}</div> : null}

      <button type="submit" disabled={saving}
        className="btn-solid-contrast mt-8 flex h-12 w-full items-center justify-center rounded-2xl text-sm font-semibold transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-70">
        {saving ? '저장하는 중…' : '입력하고 시작하기'}
      </button>
      <p className="mt-5 text-center text-xs text-[#9CA3AF]">
        {user?.email ? <>{user.email} 계정으로 로그인했어요. </> : null}
        <button type="button" onClick={() => onLogout?.()} className="underline underline-offset-2">다른 계정으로 로그인</button>
      </p>
    </form>
  </main>
}

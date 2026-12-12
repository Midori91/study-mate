import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { useApp } from './app'
import { currentSubscription } from './push'

// 開發人員模式：暫時登入一組測試帳號，結束時刪除並切回真實帳號
const REAL_KEY = 'dev:real-session'
const MODE_KEY = 'dev:mode'

export const devMode = () => {
  try { return JSON.parse(localStorage.getItem(MODE_KEY) || 'null') } catch { return null }
}
export const isDevEmail = (email) => /^studymate-dev-/.test(email || '')

if (devMode()) document.documentElement.classList.add('dev-mode')

async function call(body) {
  const { data, error } = await supabase.functions.invoke('dev-mode', { body })
  if (error) {
    let msg = error.message
    try { msg = (await error.context.json()).error ?? msg } catch { /* 用預設訊息 */ }
    throw new Error(msg)
  }
  return data
}

async function loginWith(tokenHash) {
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' })
  if (error) throw new Error('切換帳號失敗：' + error.message)
}

const goHome = () => { window.location.hash = '#/'; window.location.reload() }

export async function enterDev(pin) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('請先登入')
  const res = await call({ action: 'enter', pin })
  // 先把真實帳號的登入資訊收好，結束時要切回來
  localStorage.setItem(REAL_KEY, JSON.stringify({ access_token: session.access_token, refresh_token: session.refresh_token }))
  await loginWith(res.token_hash)
  localStorage.setItem(MODE_KEY, JSON.stringify({ role: 'me' }))
  goHome()
}

export async function switchRole(to) {
  const res = await call({ action: 'switch', to })
  await loginWith(res.token_hash)
  localStorage.setItem(MODE_KEY, JSON.stringify({ role: to }))
  goHome()
}

// force：測試資料刪不掉（例如沒網路）也照樣切回真實帳號，下次進入時會自動補清
export async function exitDev({ force = false } = {}) {
  let cleaned = true
  try { await call({ action: 'exit' }) } catch (e) { if (!force) throw e; cleaned = false }

  const real = JSON.parse(localStorage.getItem(REAL_KEY) || 'null')
  localStorage.removeItem(MODE_KEY)
  localStorage.removeItem(REAL_KEY)
  document.documentElement.classList.remove('dev-mode')

  const { error } = real ? await supabase.auth.setSession(real) : { error: true }
  if (error) {
    await supabase.auth.signOut({ scope: 'local' })  // 真實帳號登入過期：重新登入就好
  } else {
    if (!cleaned) await call({ action: 'exit' }).catch(() => {})
    // 測試時如果開過通知，把這支手機的通知還給真實帳號
    const sub = await currentSubscription().catch(() => null)
    if (sub) {
      const j = sub.toJSON()
      await supabase.rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_ua: navigator.userAgent })
    }
  }
  window.location.hash = '#/settings'
  window.location.reload()
}

// 頂端的開發人員模式橫幅
export function DevBanner() {
  const { user } = useApp()
  const mode = devMode()
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [err, setErr] = useState('')

  // 標記還在、但其實已經不是測試帳號（例如登入過期後重新登入）→ 清掉標記
  useEffect(() => {
    if (mode && !isDevEmail(user.email)) {
      localStorage.removeItem(MODE_KEY)
      document.documentElement.classList.remove('dev-mode')
    }
  }, [mode, user.email])

  if (!mode || !isDevEmail(user.email)) return null

  const run = async (fn) => {
    setBusy(true); setErr('')
    try { await fn() } catch (e) { setErr(e.message); setBusy(false) }
  }

  return (
    <div className="dev-banner" role="status">
      <span className="dev-title">🧪 開發人員模式</span>
      <span className="dev-role">{mode.role === 'partner' ? '你現在是「測試夥伴」' : '你現在是「測試的我」'}</span>
      <span className="grow" />
      {err ? (
        <>
          <span className="dev-err" title={err}>{err}</span>
          <button className="dev-btn" disabled={busy} onClick={() => run(() => exitDev({ force: true }))}>強制離開</button>
        </>
      ) : confirm ? (
        <>
          <button className="dev-btn" disabled={busy} onClick={() => setConfirm(false)}>取消</button>
          <button className="dev-btn danger" disabled={busy} onClick={() => run(() => exitDev())}>{busy ? '清除中…' : '確定刪除測試資料'}</button>
        </>
      ) : (
        <>
          <button className="dev-btn" disabled={busy} onClick={() => run(() => switchRole(mode.role === 'partner' ? 'me' : 'partner'))}>
            {busy ? '切換中…' : mode.role === 'partner' ? '換回測試的我' : '換成測試夥伴'}
          </button>
          <button className="dev-btn" disabled={busy} onClick={() => setConfirm(true)}>結束</button>
        </>
      )}
    </div>
  )
}

// 輸入 PIN 的視窗
export function DevPinSheet({ onClose }) {
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e) {
    e.preventDefault()
    setBusy(true); setErr('')
    try { await enterDev(pin) } catch (e2) { setErr(e2.message); setBusy(false) }
  }
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form className="sheet stack-sm" onClick={(e) => e.stopPropagation()} onSubmit={submit} role="dialog" aria-label="開發人員模式">
        <h2>🧪 開發人員模式</h2>
        <p className="muted small">會建立兩個只屬於你的測試帳號（測試的我＋測試夥伴），所有功能都能正常用，不會通知或影響你的讀書夥伴。結束時所有測試資料都會刪除。</p>
        <label className="field">
          <span className="q">PIN</span>
          <input type="password" inputMode="numeric" autoComplete="off" autoFocus value={pin} onChange={(e) => setPin(e.target.value)} />
        </label>
        {err && <p className="note error">{err}</p>}
        <div className="row gap">
          <button type="button" className="btn outline grow" onClick={onClose}>取消</button>
          <button className="btn primary grow" disabled={busy || !pin}>{busy ? '建立測試帳號中…' : '進入'}</button>
        </div>
      </form>
    </div>
  )
}

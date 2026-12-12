import { useState } from 'react'
import { supabase } from '../lib/supabase'

// mode：login 登入、signup 註冊、forgot 忘記密碼
export default function Login() {
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const siteUrl = window.location.href.split('#')[0].split('?')[0]

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setMsg('')
    if (mode === 'login') {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) setMsg(error.message === 'Invalid login credentials' ? '帳號或密碼錯誤' : error.message)
    } else if (mode === 'signup') {
      const { data, error } = await supabase.auth.signUp({
        email, password,
        options: { data: { display_name: name || email.split('@')[0] }, emailRedirectTo: siteUrl },
      })
      if (error) setMsg(error.message)
      else if (!data.session) setMsg('註冊成功！請到信箱點確認連結，再回來登入。')
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: siteUrl })
      if (error) setMsg(/rate limit/i.test(error.message) ? '寄太多次了，過一陣子再試' : error.message)
      else setMsg('如果這個 Email 有註冊過，會收到一封重設密碼的信。點信裡的連結就能設定新密碼（記得也看看垃圾郵件）。')
    }
    setBusy(false)
  }

  const go = (m) => { setMode(m); setMsg('') }
  const titles = { login: '登入', signup: '註冊', forgot: '寄重設密碼信' }

  return (
    <div className="screen login">
      <div className="login-hero">
        <img src="./icon.svg" alt="" width="64" height="64" />
        <h1>國考讀書夥伴</h1>
        <p className="muted">每天一張小卡，兩個人一起撐到考試</p>
      </div>
      <form className="card form" onSubmit={submit}>
        {mode === 'forgot' && <p className="muted small">輸入註冊時用的 Email，我們會寄一封信給你設定新密碼。</p>}
        {mode === 'signup' && (
          <label className="field">
            <span>你的名字（夥伴會看到）</span>
            <input value={name} onChange={(e) => setName(e.target.value)} required />
          </label>
        )}
        <label className="field">
          <span>Email</span>
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        {mode !== 'forgot' && (
          <label className="field">
            <span>密碼</span>
            <input type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={6}
              value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
        )}
        {msg && <p className="note">{msg}</p>}
        <button className="btn primary block" disabled={busy}>{titles[mode]}</button>
        {mode === 'login' && <button type="button" className="btn link" onClick={() => go('forgot')}>忘記密碼？</button>}
        <button type="button" className="btn link" onClick={() => go(mode === 'login' ? 'signup' : 'login')}>
          {mode === 'login' ? '還沒有帳號？註冊' : '回到登入'}
        </button>
      </form>
    </div>
  )
}

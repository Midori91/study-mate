import { useState } from 'react'
import { supabase } from '../lib/supabase'

export default function Login() {
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setMsg('')
    if (mode === 'login') {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) setMsg(error.message === 'Invalid login credentials' ? '帳號或密碼錯誤' : error.message)
    } else {
      const { data, error } = await supabase.auth.signUp({
        email, password,
        options: { data: { display_name: name || email.split('@')[0] }, emailRedirectTo: window.location.href.split('#')[0] },
      })
      if (error) setMsg(error.message)
      else if (!data.session) setMsg('註冊成功！請到信箱點確認連結，再回來登入。')
    }
    setBusy(false)
  }

  return (
    <div className="screen login">
      <div className="login-hero">
        <img src="./icon.svg" alt="" width="64" height="64" />
        <h1>國考讀書夥伴</h1>
        <p className="muted">每天一張小卡，兩個人一起撐到考試</p>
      </div>
      <form className="card form" onSubmit={submit}>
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
        <label className="field">
          <span>密碼</span>
          <input type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={6}
            value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {msg && <p className="note">{msg}</p>}
        <button className="btn primary block" disabled={busy}>{mode === 'login' ? '登入' : '註冊'}</button>
        <button type="button" className="btn link" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setMsg('') }}>
          {mode === 'login' ? '還沒有帳號？註冊' : '已經有帳號？登入'}
        </button>
      </form>
    </div>
  )
}

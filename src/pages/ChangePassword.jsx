import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { TopBar } from '../components/ui'

// 修改密碼（設定頁進來），或從「忘記密碼」信件連結回來時設定新密碼（recovery）
export default function ChangePassword({ recovery = false, onDone }) {
  const nav = useNavigate()
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [show, setShow] = useState(false)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setMsg('')
    if (pw.length < 6) { setMsg('密碼至少要 6 個字元'); return }
    if (pw !== pw2) { setMsg('兩次輸入的密碼不一樣'); return }
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: pw })
    setBusy(false)
    if (error) {
      const m = error.message || ''
      if (/different from the old/i.test(m)) setMsg('新密碼不能跟舊密碼一樣')
      else if (/reauthenticat|recent/i.test(m)) setMsg('為了安全，請先登出再重新登入一次，然後馬上回來修改密碼')
      else if (/weak|pwned|leaked/i.test(m)) setMsg('這個密碼太常見或強度不夠，換一個更長、更特別的密碼')
      else setMsg('修改失敗：' + m)
      return
    }
    setDone(true)
  }

  const finish = () => (onDone ? onDone() : nav('/settings', { replace: true }))

  return (
    <div className="screen">
      <TopBar title={recovery ? '設定新密碼' : '修改密碼'} back={recovery ? false : '/settings'} />
      <main className="scroll pad stack">
        {done ? (
          <section className="card stack-sm center">
            <span className="big-emoji">✅</span>
            <b>密碼已經更新</b>
            <span className="muted small">下次登入請用新密碼。其他已經登入的裝置不會被登出。</span>
            <button className="btn primary block" onClick={finish}>{recovery ? '開始使用' : '完成'}</button>
          </section>
        ) : (
          <form className="card stack" onSubmit={submit}>
            {recovery && <p className="muted small">你是從「忘記密碼」的信件連結進來的，設定一組新密碼就能繼續使用。</p>}
            <label className="field">
              <span className="q">新密碼</span>
              <input type={show ? 'text' : 'password'} autoComplete="new-password" minLength={6} required
                value={pw} onChange={(e) => setPw(e.target.value)} />
            </label>
            <label className="field">
              <span className="q">再輸入一次</span>
              <input type={show ? 'text' : 'password'} autoComplete="new-password" minLength={6} required
                value={pw2} onChange={(e) => setPw2(e.target.value)} />
            </label>
            <label className="check-row small">
              <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />顯示密碼
            </label>
            {msg && <p className="note error">{msg}</p>}
            <button className="btn primary block" disabled={busy}>{busy ? '更新中…' : '更新密碼'}</button>
          </form>
        )}
      </main>
    </div>
  )
}

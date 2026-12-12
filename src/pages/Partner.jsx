import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useApp } from '../lib/app'
import { Avatar, TopBar } from '../components/ui'

export default function Partner() {
  const { pair, partner, refresh } = useApp()
  const [code, setCode] = useState('')
  const [msg, setMsg] = useState('')

  async function create() {
    const { error } = await supabase.rpc('create_pair')
    if (error) setMsg(error.message)
    await refresh()
  }
  async function join(e) {
    e.preventDefault()
    const { error } = await supabase.rpc('join_pair', { p_code: code })
    if (error) setMsg(error.message)
    else { setMsg('配對成功！'); await refresh() }
  }
  async function copy() {
    const text = `一起來用國考讀書夥伴！\n網址：${location.href.split('#')[0]}\n註冊後到「設定 → 讀書夥伴」輸入邀請碼：${pair.invite_code}`
    try { await navigator.clipboard.writeText(text); setMsg('已複製邀請訊息') } catch { setMsg('邀請碼：' + pair.invite_code) }
  }

  return (
    <div className="screen">
      <TopBar title="讀書夥伴" />
      <main className="scroll pad stack">
        {partner ? (
          <section className="card row gap">
            <Avatar partner name={partner.display_name} />
            <div><b>{partner.display_name}</b><div className="muted small">已配對・{(partner.subjects ?? []).join('、') || '還沒填考科'}</div></div>
          </section>
        ) : pair ? (
          <section className="card stack-sm center">
            <span className="muted small">把邀請碼傳給朋友</span>
            <div className="invite-code">{pair.invite_code}</div>
            <button className="btn primary block" onClick={copy}>複製邀請訊息</button>
            <span className="muted small">朋友註冊後輸入這組邀請碼就會配對</span>
          </section>
        ) : (
          <>
            <section className="card stack-sm">
              <b>我先建立邀請碼</b>
              <span className="muted small">建立後傳給朋友</span>
              <button className="btn primary block" onClick={create}>建立邀請碼</button>
            </section>
            <form className="card stack-sm" onSubmit={join}>
              <b>朋友給了我邀請碼</b>
              <input aria-label="邀請碼" placeholder="輸入 6 位邀請碼" value={code} onChange={(e) => setCode(e.target.value)} maxLength={6} />
              <button className="btn outline block">配對</button>
            </form>
          </>
        )}
        {msg && <p className="note">{msg}</p>}
      </main>
    </div>
  )
}

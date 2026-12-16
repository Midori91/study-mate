import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useApp } from '../lib/app'
import { compressImage } from '../lib/image'
import { short, timeOf } from '../lib/dates'
import { Icon, Photo, TabBar, Toast } from '../components/ui'

export default function AI() {
  const { user, profile } = useApp()
  const [threads, setThreads] = useState([])
  const [threadId, setThreadId] = useState(null)
  const [messages, setMessages] = useState([])
  const [text, setText] = useState('')
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [subject, setSubject] = useState('')
  const [busy, setBusy] = useState(false)
  const [panel, setPanel] = useState(null) // 'history' | 'saved'
  const [saved, setSaved] = useState([])
  const [toast, setToast] = useState('')
  const [remaining, setRemaining] = useState(null)
  const fileRef = useRef()
  const endRef = useRef()

  const loadThreads = useCallback(async () => {
    const { data } = await supabase.from('ai_threads').select('*').order('updated_at', { ascending: false }).limit(50)
    setThreads(data ?? [])
  }, [])

  const loadMessages = useCallback(async (id) => {
    if (!id) { setMessages([]); return }
    const { data } = await supabase.from('ai_messages').select('*').eq('thread_id', id).order('created_at')
    setMessages(data ?? [])
  }, [])

  useEffect(() => { loadThreads() }, [loadThreads])
  useEffect(() => { loadMessages(threadId) }, [threadId, loadMessages])
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages, busy])
  useEffect(() => {
    if (!file) { setPreview(null); return }
    const u = URL.createObjectURL(file)
    setPreview(u)
    return () => URL.revokeObjectURL(u)
  }, [file])

  async function ask(questionText = text) {
    const q = questionText.trim()
    if (!q && !file) return
    const keepFile = file   // 失敗時把文字和照片放回輸入框，按送出就能再問一次
    setBusy(true)
    try {
      let image_path = null
      if (file) {
        const blob = await compressImage(file)
        image_path = `${user.id}/${Date.now()}.jpg`
        const { error } = await supabase.storage.from('ai').upload(image_path, blob, { contentType: 'image/jpeg' })
        if (error) throw error
      }
      // 先在畫面上顯示自己的問題
      setMessages((m) => [...m, { id: 'tmp', role: 'user', content: q || '（請看照片）', image_path, created_at: new Date().toISOString() }])
      setText('')
      setFile(null)
      const { data, error } = await supabase.functions.invoke('ask-claude', {
        body: { thread_id: threadId, text: q, image_path, subject: subject || undefined },
      })
      if (error) {
        let msg = error.message
        try { msg = (await error.context.json()).error ?? msg } catch { /* 用預設訊息 */ }
        throw new Error(msg)
      }
      setRemaining(data.remaining)
      if (data.thread_id !== threadId) setThreadId(data.thread_id)
      else await loadMessages(data.thread_id)
      loadThreads()
    } catch (e) {
      setToast(e.message)
      setMessages((m) => m.filter((x) => x.id !== 'tmp'))
      setText(q)
      setFile(keepFile)
      loadMessages(threadId)
    }
    setBusy(false)
  }

  async function toggleSaved(m) {
    await supabase.from('ai_messages').update({ saved: !m.saved }).eq('id', m.id)
    setMessages((list) => list.map((x) => (x.id === m.id ? { ...x, saved: !m.saved } : x)))
    setToast(m.saved ? '已從錯題移除' : '已存到我的錯題')
  }

  async function openSaved() {
    const { data } = await supabase.from('ai_messages').select('*').eq('saved', true).order('created_at', { ascending: false })
    setSaved(data ?? [])
    setPanel('saved')
  }

  async function deleteThread(id) {
    await supabase.from('ai_threads').delete().eq('id', id)
    if (id === threadId) setThreadId(null)
    loadThreads()
  }

  return (
    <div className="screen with-tabs">
      <header className="home-head">
        <div>
          <h1>問 AI</h1>
          <div className="muted small row"><Icon name="lock" size={13} stroke={2} />這裡的紀錄只有你看得到</div>
        </div>
        <div className="row">
          <button className="icon-btn" aria-label="我的錯題" onClick={openSaved}><Icon name="star" /></button>
          <button className="icon-btn" aria-label="歷史紀錄" onClick={() => setPanel('history')}><Icon name="history" /></button>
          <button className="icon-btn" aria-label="新對話" onClick={() => { setThreadId(null); setMessages([]) }}><Icon name="plus" /></button>
        </div>
      </header>

      <main className="scroll pad chat">
        {messages.length === 0 && !busy && (
          <div className="empty">
            <b>拍題目或筆記來問</b>
            <span className="muted small">會一步步解說，必要時提到法條或觀念。{remaining != null ? `今天還能問 ${remaining} 次。` : ''}</span>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={'msg ' + m.role}>
            {m.image_path && <Photo bucket="ai" path={m.image_path} alt="題目照片" className="msg-photo" />}
            <div className="bubble">{m.content}</div>
            {m.role === 'assistant' && (
              <div className="row gap">
                <button className="chip" onClick={() => toggleSaved(m)}>{m.saved ? '已存錯題' : '存到我的錯題'}</button>
                <button className="chip" disabled={busy} onClick={() => ask('請根據剛剛這題，出一題觀念類似的新題目給我練習，先不要給答案。')}>再出一題類似的</button>
              </div>
            )}
          </div>
        ))}
        {busy && <div className="msg assistant"><div className="bubble muted">思考中…</div></div>}
        <div ref={endRef} />
      </main>

      {preview && (
        <div className="attach">
          <img src={preview} alt="要上傳的照片" />
          <button className="icon-btn small" aria-label="移除照片" onClick={() => setFile(null)}><Icon name="close" size={16} /></button>
        </div>
      )}
      <form className="composer" onSubmit={(e) => { e.preventDefault(); ask() }}>
        <button type="button" className="icon-btn outline" aria-label="拍照或選照片" onClick={() => fileRef.current.click()}><Icon name="camera" size={20} /></button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) setFile(f); e.target.value = '' }} />
        {profile?.subjects?.length > 0 && !threadId && (
          <select aria-label="科目" value={subject} onChange={(e) => setSubject(e.target.value)} className="subject-select">
            <option value="">科目</option>
            {profile.subjects.map((s) => <option key={s}>{s}</option>)}
          </select>
        )}
        <label htmlFor="ask" className="sr-only">問題</label>
        <input id="ask" placeholder="拍題目或直接打字問…" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="icon-btn primary" aria-label="送出" disabled={busy}><Icon name="send" size={20} stroke={2} /></button>
      </form>

      {panel && (
        <div className="sheet-backdrop" onClick={() => setPanel(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={panel === 'history' ? '歷史紀錄' : '我的錯題'}>
            <div className="row between"><h2>{panel === 'history' ? '歷史紀錄' : '我的錯題'}</h2>
              <button className="icon-btn" aria-label="關閉" onClick={() => setPanel(null)}><Icon name="close" /></button></div>
            {panel === 'history' && (threads.length === 0 ? <p className="muted">還沒有紀錄</p> : threads.map((t) => (
              <div key={t.id} className="list-row">
                <button className="grow text-left" onClick={() => { setThreadId(t.id); setPanel(null) }}>
                  <b className="ellipsis">{t.title || '對話'}</b>
                  <span className="muted small">{short(new Date(t.updated_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' }))}{t.subject ? '・' + t.subject : ''}</span>
                </button>
                <button className="btn link small danger" onClick={() => deleteThread(t.id)}>刪除</button>
              </div>
            )))}
            {panel === 'saved' && (saved.length === 0 ? <p className="muted">還沒有存錯題，在 AI 回答下面按「存到我的錯題」</p> : saved.map((m) => (
              <button key={m.id} className="list-row text-left" onClick={() => { setThreadId(m.thread_id); setPanel(null) }}>
                <span className="clamp small">{m.content}</span>
                <span className="muted tiny">{timeOf(m.created_at)}</span>
              </button>
            )))}
          </div>
        </div>
      )}
      <Toast message={toast} onDone={() => setToast('')} />
      <TabBar />
    </div>
  )
}

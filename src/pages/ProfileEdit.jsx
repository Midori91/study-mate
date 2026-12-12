import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useApp } from '../lib/app'
import { Icon, TopBar } from '../components/ui'

export default function ProfileEdit() {
  const { user, profile, refresh } = useApp()
  const nav = useNavigate()
  const [f, setF] = useState({
    display_name: profile?.display_name ?? '',
    exam_name: profile?.exam_name ?? '',
    exam_date: profile?.exam_date ?? '',
    subjects: profile?.subjects ?? [],
  })
  const [newSubject, setNewSubject] = useState('')
  const [err, setErr] = useState('')

  function addSubject() {
    const s = newSubject.trim()
    if (s && !f.subjects.includes(s)) setF({ ...f, subjects: [...f.subjects, s] })
    setNewSubject('')
  }

  async function save() {
    const { error } = await supabase.from('profiles').update({
      display_name: f.display_name.trim() || '我',
      exam_name: f.exam_name.trim() || null,
      exam_date: f.exam_date || null,
      subjects: f.subjects,
    }).eq('id', user.id)
    if (error) { setErr(error.message); return }
    await refresh()
    nav('/settings', { replace: true })
  }

  return (
    <div className="screen">
      <TopBar title="個人資料" right={<button className="btn primary small" onClick={save}>儲存</button>} />
      <main className="scroll pad stack">
        <section className="card stack">
          <label className="field"><span className="q">名字（夥伴會看到）</span>
            <input value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} /></label>
          <label className="field"><span className="q">考試名稱</span>
            <input value={f.exam_name} placeholder="例如：高考三級" onChange={(e) => setF({ ...f, exam_name: e.target.value })} /></label>
          <label className="field"><span className="q">考試日期（首頁會顯示倒數）</span>
            <input type="date" value={f.exam_date} onChange={(e) => setF({ ...f, exam_date: e.target.value })} /></label>
          <div className="field"><span className="q">我的考科</span>
            <div className="chips">
              {f.subjects.map((s) => (
                <span key={s} className="chip blue on">{s}
                  <button type="button" className="chip-x" aria-label={'移除 ' + s}
                    onClick={() => setF({ ...f, subjects: f.subjects.filter((x) => x !== s) })}><Icon name="close" size={12} stroke={2.5} /></button>
                </span>
              ))}
            </div>
            <div className="row gap">
              <input className="grow" aria-label="新增科目" placeholder="輸入科目，例如：行政法" value={newSubject}
                onChange={(e) => setNewSubject(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSubject() } }} />
              <button type="button" className="btn outline small" onClick={addSubject}>加入</button>
            </div>
          </div>
          {err && <p className="note error">{err}</p>}
        </section>
      </main>
    </div>
  )
}

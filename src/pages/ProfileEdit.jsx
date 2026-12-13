import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { forgetUrl, supabase } from '../lib/supabase'
import AvatarCropper from '../components/AvatarCropper'
import { useApp } from '../lib/app'
import { Avatar, Icon, TopBar } from '../components/ui'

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
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [cropFile, setCropFile] = useState(null)   // 選好照片後先開裁切畫面
  const fileRef = useRef()

  function pickAvatar(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) setCropFile(file)
  }
  // 裁好就直接存，不用再按「儲存」
  async function saveAvatar(blob) {
    setCropFile(null)
    setAvatarBusy(true)
    setErr('')
    try {
      const path = `${user.id}/${Date.now()}.jpg`
      const { error } = await supabase.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg' })
      if (error) throw error
      const { error: upErr } = await supabase.from('profiles').update({ avatar_path: path }).eq('id', user.id)
      if (upErr) throw upErr
      if (profile?.avatar_path) { await supabase.storage.from('avatars').remove([profile.avatar_path]); forgetUrl('avatars', profile.avatar_path) }
      await refresh()
    } catch (e2) {
      setErr('頭像上傳失敗：' + e2.message)
    }
    setAvatarBusy(false)
  }
  async function removeAvatar() {
    if (!profile?.avatar_path) return
    setAvatarBusy(true)
    await supabase.from('profiles').update({ avatar_path: null }).eq('id', user.id)
    await supabase.storage.from('avatars').remove([profile.avatar_path])
    forgetUrl('avatars', profile.avatar_path)
    await refresh()
    setAvatarBusy(false)
  }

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
        <section className="card avatar-edit">
          <button type="button" className="avatar-btn" aria-label="更換頭像" disabled={avatarBusy} onClick={() => fileRef.current.click()}>
            <Avatar size={84} />
            <span className="avatar-cam"><Icon name="camera" size={16} stroke={2} /></span>
          </button>
          <div className="stack-sm grow">
            <b>{avatarBusy ? '處理中…' : '頭像'}</b>
            <span className="muted small">夥伴會在小卡和留言看到你的頭像</span>
            <div className="row gap">
              <button type="button" className="btn outline small" disabled={avatarBusy} onClick={() => fileRef.current.click()}>換照片</button>
              {profile?.avatar_path && <button type="button" className="btn link small danger" disabled={avatarBusy} onClick={removeAvatar}>移除</button>}
            </div>
          </div>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={pickAvatar} />
        </section>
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
      {cropFile && <AvatarCropper file={cropFile} onCancel={() => setCropFile(null)} onDone={saveAvatar} />}
    </div>
  )
}

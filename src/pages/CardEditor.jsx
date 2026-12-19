import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { forgetUrl, supabase } from '../lib/supabase'
import { useApp } from '../lib/app'
import { isoDow, short, today, addDays } from '../lib/dates'
import { compressImage } from '../lib/image'
import { cardCheer, streakOf } from '../lib/cheer'
import { Chips, Icon, Photo } from '../components/ui'
import { HARD_TAGS, tagLabel } from '../lib/moods'

const PERIOD = { daily: '每日', weekly: '每週', monthly: '每月' }
export const MAX_PHOTOS = 6

export default function CardEditor() {
  const { user, profile } = useApp()
  const nav = useNavigate()
  const day = today()
  const [card, setCard] = useState(null)
  const [form, setForm] = useState({ subjects: [], hard_tags: [], hard_text: '', good_text: '' })
  const [goals, setGoals] = useState([])
  const [logs, setLogs] = useState({})
  const [customTags, setCustomTags] = useState([])   // 自己新增過的困難點分類
  const [newTag, setNewTag] = useState(null)         // null：沒在輸入；字串：正在輸入的新分類
  // 照片清單：{ path } 是已上傳的，{ file, url } 是這次新加的
  const [photos, setPhotos] = useState([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const cameraRef = useRef()
  const galleryRef = useRef()

  useEffect(() => {
    (async () => {
      const [{ data: c }, { data: g }, { data: l }, { data: past }] = await Promise.all([
        supabase.from('cards').select('*').eq('user_id', user.id).eq('day', day).maybeSingle(),
        supabase.from('goals').select('*').eq('user_id', user.id).eq('archived', false).order('created_at'),
        supabase.from('goal_logs').select('*').eq('user_id', user.id).eq('day', day),
        supabase.from('cards').select('hard_tags').eq('user_id', user.id).order('day', { ascending: false }).limit(90),
      ])
      // 以前小卡用過的自訂分類，下次也會出現在選項裡
      const used = [...new Set([...(past ?? []).flatMap((x) => x.hard_tags ?? []), ...(c?.hard_tags ?? [])])]
      setCustomTags(used.filter((t) => !HARD_TAGS.includes(t)))
      if (c) {
        setCard(c)
        setPhotos((c.photo_paths ?? []).map((path) => ({ key: path, path })))
        setForm({ subjects: c.subjects ?? [], hard_tags: c.hard_tags ?? [], hard_text: c.hard_text ?? '', good_text: c.good_text ?? '' })
      }
      setGoals((g ?? []).filter((x) => x.period !== 'daily' || x.weekdays.includes(isoDow(day))))
      const map = {}
      for (const x of l ?? []) map[x.goal_id] = { done: x.done, amount: Number(x.amount) || 0 }
      setLogs(map)
    })()
  }, [user.id, day])

  // 離開頁面時釋放預覽圖
  const photosRef = useRef(photos)
  photosRef.current = photos
  useEffect(() => () => photosRef.current.forEach((p) => p.url && URL.revokeObjectURL(p.url)), [])

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))
  const setLog = (id, patch) => setLogs((m) => ({ ...m, [id]: { done: false, amount: 0, ...m[id], ...patch } }))

  async function save() {
    if (photos.length === 0) { setErr('請至少拍一張筆記或考古題的照片'); return }
    setBusy(true)
    setErr('')
    const uploaded = []
    try {
      const photo_paths = []
      for (const [i, p] of photos.entries()) {
        if (p.path) { photo_paths.push(p.path); continue }
        const blob = await compressImage(p.file)
        const newPath = `${user.id}/${day}-${Date.now()}-${i}.jpg`
        const { error } = await supabase.storage.from('cards').upload(newPath, blob, { contentType: 'image/jpeg' })
        if (error) throw error
        uploaded.push(newPath)
        photo_paths.push(newPath)
      }
      const row = { user_id: user.id, day, photo_paths, ...form, updated_at: new Date().toISOString() }
      const { error: cardErr } = await supabase.from('cards').upsert(row, { onConflict: 'user_id,day' })
      if (cardErr) throw cardErr
      // 刪掉這次移除的舊照片
      const removed = (card?.photo_paths ?? []).filter((x) => !photo_paths.includes(x))
      if (removed.length) {
        await supabase.storage.from('cards').remove(removed)
        removed.forEach((x) => forgetUrl('cards', x))
      }

      const logRows = Object.entries(logs).map(([goal_id, v]) => ({
        goal_id, user_id: user.id, day, done: !!v.done, amount: Number(v.amount) || 0,
      }))
      if (logRows.length) {
        const { error: logErr } = await supabase.from('goal_logs').upsert(logRows, { onConflict: 'goal_id,day' })
        if (logErr) throw logErr
      }
      // 第一次發布今天的小卡 → 回首頁時跳出鼓勵卡片
      let cheer = null
      if (!card) {
        const [{ data: recent }, { data: off }] = await Promise.all([
          supabase.from('cards').select('day').eq('user_id', user.id).gte('day', addDays(day, -120)),
          supabase.from('leaves').select('day').eq('user_id', user.id).gte('day', addDays(day, -120)),
        ])
        cheer = cardCheer({ streak: streakOf((recent ?? []).map((r) => r.day), day, (off ?? []).map((r) => r.day)), hardTags: form.hard_tags })
      }
      nav('/', { replace: true, state: cheer ? { cheer } : null })
    } catch (e) {
      if (uploaded.length) await supabase.storage.from('cards').remove(uploaded)
      setErr(e.message?.includes('row-level security') ? '過了午夜，這張卡已經鎖定了' : '儲存失敗：' + e.message)
      setBusy(false)
    }
  }

  function pick(e) {
    const files = [...(e.target.files ?? [])]
    e.target.value = ''
    const room = MAX_PHOTOS - photos.length
    if (files.length > room) setErr(`一張小卡最多 ${MAX_PHOTOS} 張照片`)
    else setErr('')
    const added = files.slice(0, Math.max(room, 0)).map((file, i) => ({ key: `new-${Date.now()}-${i}`, file, url: URL.createObjectURL(file) }))
    setPhotos((list) => [...list, ...added])
  }
  function addTag() {
    const t = (newTag ?? '').trim()
    if (t) {
      if (!HARD_TAGS.includes(t) && !customTags.includes(t)) setCustomTags((list) => [...list, t])
      setForm((f) => ({ ...f, hard_tags: f.hard_tags.includes(t) ? f.hard_tags : [...f.hard_tags, t] }))
    }
    setNewTag(null)
  }
  function removePhoto(key) {
    setPhotos((list) => {
      const p = list.find((x) => x.key === key)
      if (p?.url) URL.revokeObjectURL(p.url)
      return list.filter((x) => x.key !== key)
    })
  }
  function moveFirst(key) {
    setPhotos((list) => [list.find((x) => x.key === key), ...list.filter((x) => x.key !== key)])
  }

  return (
    <div className="screen">
      <header className="topbar">
        <button className="btn link" onClick={() => nav(-1)}>取消</button>
        <h1>今天的小卡 {short(day)}</h1>
        <button className="btn primary small" onClick={save} disabled={busy}>{busy ? '儲存中…' : card ? '儲存' : '發布'}</button>
      </header>

      <main className="scroll pad stack">
        <div className="stack-sm">
          <div className="row between">
            <b className="small">照片 {photos.length}/{MAX_PHOTOS}</b>
            {photos.length > 1 && <span className="muted small">點照片設為封面</span>}
          </div>
          <div className="photo-grid">
            {photos.map((p, i) => (
              <div key={p.key} className="photo-tile">
                <button type="button" className="tile-btn" aria-label={i === 0 ? '封面照片' : '設為封面'} onClick={() => moveFirst(p.key)}>
                  {p.url ? <img src={p.url} alt="" className="photo" /> : <Photo path={p.path} alt="" />}
                </button>
                {i === 0 && photos.length > 1 && <span className="cover-tag">封面</span>}
                <button type="button" className="tile-x" aria-label="移除這張照片" onClick={() => removePhoto(p.key)}><Icon name="close" size={14} stroke={2.5} /></button>
              </div>
            ))}
            {photos.length < MAX_PHOTOS && (
              <>
                <button type="button" className="photo-add" onClick={() => cameraRef.current.click()}><Icon name="camera" size={22} />拍照</button>
                <button type="button" className="photo-add" onClick={() => galleryRef.current.click()}><Icon name="gallery" size={22} />從相簿選</button>
              </>
            )}
          </div>
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={pick} />
          <input ref={galleryRef} type="file" accept="image/*" multiple hidden onChange={pick} />
        </div>

        {profile?.subjects?.length > 0 && (
          <fieldset className="field">
            <legend>今天讀的科目</legend>
            <Chips options={[...profile.subjects, '考古題']} value={form.subjects} onChange={set('subjects')} />
          </fieldset>
        )}

        <div className="field">
          <label htmlFor="hard" className="hard">今天的困難點</label>
          <div className="chips">
            <Chips options={[...HARD_TAGS, ...customTags].map((t) => [t, tagLabel(t)])} value={form.hard_tags} onChange={set('hard_tags')} tone="orange" />
            {newTag === null ? (
              <button type="button" className="chip orange add-chip" aria-label="新增困難點分類" onClick={() => setNewTag('')}>＋</button>
            ) : (
              <span className="new-tag">
                <input autoFocus maxLength={8} aria-label="新的困難點分類" placeholder="例如：體力"
                  value={newTag} onChange={(e) => setNewTag(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag() } if (e.key === 'Escape') setNewTag(null) }} />
                <button type="button" className="chip orange on" onClick={addTag}>加入</button>
                <button type="button" className="chip" aria-label="取消" onClick={() => setNewTag(null)}>✕</button>
              </span>
            )}
          </div>
          <textarea id="hard" rows={3} placeholder="心態、吸收狀況、時間不夠…" value={form.hard_text}
            onChange={(e) => set('hard_text')(e.target.value)} />
        </div>

        <div className="field">
          <label htmlFor="good" className="good">今天做得好的地方</label>
          <textarea id="good" rows={2} placeholder="再小的進步都算" value={form.good_text}
            onChange={(e) => set('good_text')(e.target.value)} />
        </div>

        <div className="card stack-sm">
          <b className="small">今日目標</b>
          {goals.length === 0 && <span className="muted small">還沒有目標，可以到「設定 → 我的目標」新增</span>}
          {goals.map((g) => {
            const v = logs[g.id] ?? { done: false, amount: 0 }
            return g.kind === 'check' ? (
              <label key={g.id} className="check-row">
                <input type="checkbox" checked={!!v.done} onChange={(e) => setLog(g.id, { done: e.target.checked })} />
                <span className={'period ' + g.period}>{PERIOD[g.period]}</span>{g.title}
              </label>
            ) : (
              <div key={g.id} className="check-row">
                <span className={'period ' + g.period}>{PERIOD[g.period]}</span>
                <span className="grow">{g.title}</span>
                <span className="muted small">{g.period === 'daily' ? '' : '今天 +'}</span>
                <input type="number" inputMode="decimal" min="0" className="num" aria-label={g.title + ' 數量'}
                  value={v.amount || ''} onChange={(e) => setLog(g.id, { amount: e.target.value })} />
                <span className="muted small">{g.period === 'daily' ? `/ ${g.target} ` : ''}{g.unit}</span>
              </div>
            )
          })}
        </div>
        {err && <p className="note error">{err}</p>}
        <p className="muted small center">當天都能再編輯；過了午夜就鎖定</p>
      </main>
    </div>
  )
}

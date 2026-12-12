import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { DOW_SHORT } from '../lib/dates'
import { Chips, Segmented } from '../components/ui'
import { PERIOD } from './Settings'

const UNITS = ['題', '小時', '章', '頁']
const ALL = [1, 2, 3, 4, 5, 6, 7]

export default function GoalEdit() {
  const { id } = useParams()
  const isNew = id === 'new'
  const nav = useNavigate()
  const [g, setG] = useState({ period: 'daily', title: '', kind: 'check', target: '', unit: '題', weekdays: ALL })
  const [err, setErr] = useState('')

  useEffect(() => {
    if (isNew) return
    supabase.from('goals').select('*').eq('id', id).maybeSingle().then(({ data }) => {
      if (data) setG({ ...data, target: data.target ?? '', unit: data.unit ?? '題' })
    })
  }, [id, isNew])

  const set = (k) => (v) => setG((x) => ({ ...x, [k]: v }))
  const dayMode = g.weekdays.length === 7 ? 'all' : g.weekdays.join() === '1,2,3,4,5' ? 'weekday' : 'custom'

  async function save() {
    if (!g.title.trim()) { setErr('請填目標內容'); return }
    if (g.kind === 'count' && !(Number(g.target) > 0)) { setErr('請填目標數量'); return }
    if (g.period === 'daily' && g.weekdays.length === 0) { setErr('至少選一天'); return }
    const row = {
      period: g.period, title: g.title.trim(), kind: g.kind,
      target: g.kind === 'count' ? Number(g.target) : null,
      unit: g.kind === 'count' ? g.unit : null,
      weekdays: g.weekdays,
    }
    const { error } = isNew ? await supabase.from('goals').insert(row) : await supabase.from('goals').update(row).eq('id', id)
    if (error) setErr(error.message)
    else nav('/settings', { replace: true })
  }

  async function archive() {
    await supabase.from('goals').update({ archived: true }).eq('id', id)
    nav('/settings', { replace: true })
  }

  return (
    <div className="screen">
      <header className="topbar">
        <button className="btn link" onClick={() => nav(-1)}>取消</button>
        <h1>{isNew ? '新增目標' : '編輯目標'}</h1>
        <button className="btn primary small" onClick={save}>儲存</button>
      </header>
      <main className="scroll pad stack">
        <section className="card stack">
          <div className="field"><span className="q">週期</span>
            <Segmented options={Object.entries(PERIOD)} value={g.period} onChange={set('period')} /></div>
          <label className="field"><span className="q">目標內容</span>
            <input value={g.title} onChange={(e) => set('title')(e.target.value)} placeholder="例如：考古題、行政法第 3 章" /></label>
          <div className="field"><span className="q">怎麼算完成</span>
            <Chips multi={false} options={[['check', '打勾完成'], ['count', '達到數量']]} value={g.kind} onChange={set('kind')} />
            {g.kind === 'count' && (
              <div className="row gap">
                <input type="number" inputMode="decimal" min="0" className="num" aria-label="目標數量" value={g.target} onChange={(e) => set('target')(e.target.value)} />
                <select aria-label="單位" value={g.unit} onChange={(e) => set('unit')(e.target.value)}>
                  {UNITS.map((u) => <option key={u}>{u}</option>)}
                </select>
              </div>
            )}
          </div>
          {g.period === 'daily' && (
            <div className="field"><span className="q">哪幾天要做</span>
              <Segmented options={[['all', '每天'], ['weekday', '平日'], ['custom', '自選']]} value={dayMode}
                onChange={(m) => set('weekdays')(m === 'all' ? ALL : m === 'weekday' ? [1, 2, 3, 4, 5] : g.weekdays.length === 7 ? [6, 7] : g.weekdays)} />
              {dayMode === 'custom' && (
                <Chips options={ALL.map((d) => [d, '週' + DOW_SHORT[d]])} value={g.weekdays}
                  onChange={(v) => set('weekdays')([...v].sort())} />
              )}
            </div>
          )}
          <p className="muted small">
            {g.period === 'daily' ? '每天在小卡上勾選或填數量。' : g.period === 'weekly'
              ? '每天在小卡上填當天做了多少，會自動加總到這週。' : '每天在小卡上填當天做了多少，會自動加總到這個月；不算進每週達成率。'}
          </p>
          {err && <p className="note error">{err}</p>}
        </section>
        {!isNew && <button className="btn outline danger" onClick={archive}>封存這個目標</button>}
      </main>
    </div>
  )
}

import { useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { useApp } from './app'
import { addDays, today, short, DOW_SHORT, isoDow } from './dates'
import { notifyPartner } from './push'
import { Chips } from '../components/ui'

export const LEAVE_PER_MONTH = 3

export const REASONS = {
  sick: { emoji: '🤒', text: '生病' },
  work: { emoji: '💼', text: '加班' },
  family: { emoji: '🏠', text: '家裡有事' },
  trip: { emoji: '✈️', text: '出遊' },
  rest: { emoji: '😴', text: '休息日' },
  other: { emoji: '📝', text: '其他' },
}
export const reasonText = (r) => `${REASONS[r]?.emoji ?? '🌴'} ${REASONS[r]?.text ?? '請假'}`

// 補請只能到昨天；取消也一樣
export const canChange = (day) => day >= addDays(today(), -1)

const monthOf = (d) => d.slice(0, 7)
const dayText = (d) => `${short(d)}（${DOW_SHORT[isoDow(d)]}）`

// 請假的視窗：選日期、天數、原因
export function LeaveSheet({ initialDay, onClose, onDone }) {
  const { user } = useApp()
  const t = today()
  const [start, setStart] = useState(initialDay ?? t)
  const [count, setCount] = useState(1)
  const [reason, setReason] = useState('rest')
  const [note, setNote] = useState('')
  const [mine, setMine] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    supabase.from('leaves').select('day').eq('user_id', user.id).gte('day', addDays(t, -40))
      .then(({ data }) => setMine((data ?? []).map((r) => r.day)))
  }, [user.id, t])

  const days = useMemo(() => Array.from({ length: count }, (_, i) => addDays(start, i)), [start, count])
  // 每個月還剩幾天（這次已經請過的日子不重複扣）
  const left = useMemo(() => {
    if (!mine) return []
    return [...new Set(days.map(monthOf))].map((m) => {
      const used = mine.filter((d) => monthOf(d) === m).length
      const adding = days.filter((d) => monthOf(d) === m && !mine.includes(d)).length
      return { m, left: LEAVE_PER_MONTH - used, adding }
    })
  }, [mine, days])
  const over = left.find((x) => x.adding > x.left)

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setErr('')
    const { error } = await supabase.rpc('request_leave', { p_days: days, p_reason: reason, p_note: note.trim() })
    if (error) { setErr(error.message); setBusy(false); return }
    notifyPartner('leave', { day: start, count: String(count) })
    onDone?.(days)
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form className="sheet stack-sm leave-sheet" onClick={(e) => e.stopPropagation()} onSubmit={submit} role="dialog" aria-label="請假">
        <h2>🌴 請假</h2>
        <p className="muted small">請假的日子不列入目標達成率和分享天數，連續天數也不會中斷。每個月最多 {LEAVE_PER_MONTH} 天，可以補請昨天。</p>

        <div className="row gap leave-when">
          <label className="field grow">
            <span className="q">從哪天開始</span>
            <input type="date" value={start} min={addDays(t, -1)} max={addDays(t, 60)}
              onChange={(e) => e.target.value && setStart(e.target.value)} />
          </label>
          <div className="field">
            <span className="q">請幾天</span>
            <Chips multi={false} value={count} onChange={setCount} options={[[1, '1 天'], [2, '2 天'], [3, '3 天']]} />
          </div>
        </div>
        <p className="small leave-range">
          {count === 1 ? dayText(start) : `${dayText(start)} ～ ${dayText(days[days.length - 1])}，共 ${count} 天`}
        </p>

        <div className="field">
          <span className="q">原因</span>
          <Chips multi={false} value={reason} onChange={setReason}
            options={Object.entries(REASONS).map(([k, v]) => [k, `${v.emoji} ${v.text}`])} />
        </div>
        <label className="field">
          <span className="q">想說的話（選填）</span>
          <input value={note} maxLength={60} placeholder="例如：發燒在家休息，明天補回來" onChange={(e) => setNote(e.target.value)} />
        </label>

        {mine && (
          <p className={'small ' + (over ? 'note error' : 'muted')}>
            {left.map((x) => `${Number(x.m.slice(5))} 月還剩 ${Math.max(x.left, 0)} 天`).join('、')}
            {over ? `，不夠請 ${over.adding} 天` : ''}
          </p>
        )}
        {err && <p className="note error">{err}</p>}
        <div className="row gap">
          <button type="button" className="btn outline grow" onClick={onClose}>取消</button>
          <button className="btn primary grow" disabled={busy || !mine || !!over}>{busy ? '送出中…' : '確定請假'}</button>
        </div>
      </form>
    </div>
  )
}

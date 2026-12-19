import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useApp } from '../lib/app'
import { useLive } from '../lib/live'
import { addDays, today, short, DOW_SHORT, isoDow } from '../lib/dates'
import { LEAVE_PER_MONTH, LeaveSheet, canChange, reasonText } from '../lib/leave'
import { Toast, TopBar } from '../components/ui'

// 設定 → 請假：本月剩幾天、即將請假、最近請過的假（兩個人的）
export default function Leave() {
  const { user, partner } = useApp()
  const t = today()
  const [rows, setRows] = useState(null)
  const [open, setOpen] = useState(false)
  const [toast, setToast] = useState('')

  const load = useCallback(async () => {
    const ids = [user.id, partner?.id].filter(Boolean)
    const { data } = await supabase.from('leaves').select('*').in('user_id', ids).gte('day', addDays(t, -60)).order('day')
    setRows(data ?? [])
  }, [user.id, partner?.id, t])
  useEffect(() => { load() }, [load])
  useLive(['leaves'], load, [load])

  async function cancel(day) {
    const { error } = await supabase.rpc('cancel_leave', { p_day: day })
    if (error) setToast(error.message)
    else { setToast('已取消請假'); load() }
  }

  const mine = (rows ?? []).filter((r) => r.user_id === user.id)
  const used = mine.filter((r) => r.day.slice(0, 7) === t.slice(0, 7)).length
  const upcoming = mine.filter((r) => r.day >= t)
  const past = (rows ?? []).filter((r) => r.day < t).reverse()
  const theirsUpcoming = (rows ?? []).filter((r) => r.user_id !== user.id && r.day >= t)
  const when = (d) => `${short(d)}（${DOW_SHORT[isoDow(d)]}）`
  const nameOf = (uid) => (uid === user.id ? '我' : partner?.display_name ?? '夥伴')

  return (
    <div className="screen">
      <TopBar title="請假" />
      <main className="scroll pad stack">
        <section className="card stack-sm">
          <div className="row gap" style={{ alignItems: 'baseline' }}>
            <b className="grow">本月已請 {used} / {LEAVE_PER_MONTH} 天</b>
            <button className="btn primary small" onClick={() => setOpen(true)} disabled={!rows}>＋ 請假</button>
          </div>
          <div className="bar"><i className="green-bar" style={{ width: Math.min(100, (used / LEAVE_PER_MONTH) * 100) + '%' }} /></div>
          <p className="muted small">請假的日子不列入目標達成率、分享天數和飲料賭約，連續天數也不會中斷。可以補請昨天，那天已經上傳小卡就不用請。</p>
        </section>

        {rows === null ? <div className="empty">載入中…</div> : <>
          <section className="stack-sm">
            <h2 className="section-head">我接下來的請假</h2>
            <div className="card list leave-list">
              {upcoming.length === 0 && <div className="list-row muted small">目前沒有</div>}
              {upcoming.map((r) => (
                <div key={r.id} className="list-row">
                  <span className="when">{r.day === t ? '今天' : when(r.day)}</span>
                  <span className="grow">{reasonText(r.reason)}{r.note && <span className="muted small">・{r.note}</span>}</span>
                  {canChange(r.day) && <button className="btn link small" onClick={() => cancel(r.day)}>取消</button>}
                </div>
              ))}
            </div>
          </section>

          {partner && theirsUpcoming.length > 0 && (
            <section className="stack-sm">
              <h2 className="section-head">{partner.display_name} 接下來的請假</h2>
              <div className="card list leave-list">
                {theirsUpcoming.map((r) => (
                  <div key={r.id} className="list-row">
                    <span className="when">{r.day === t ? '今天' : when(r.day)}</span>
                    <span className="grow">{reasonText(r.reason)}{r.note && <span className="muted small">・{r.note}</span>}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="stack-sm">
            <h2 className="section-head">最近兩個月</h2>
            <div className="card list leave-list">
              {past.length === 0 && <div className="list-row muted small">還沒有請過假</div>}
              {past.map((r) => (
                <div key={r.id} className="list-row">
                  <span className="when">{when(r.day)}</span>
                  <span className="grow">{reasonText(r.reason)}{r.note && <span className="muted small">・{r.note}</span>}</span>
                  <span className="muted small">{nameOf(r.user_id)}</span>
                  {canChange(r.day) && r.user_id === user.id && <button className="btn link small" onClick={() => cancel(r.day)}>取消</button>}
                </div>
              ))}
            </div>
          </section>
        </>}
      </main>
      {open && <LeaveSheet onClose={() => setOpen(false)} onDone={() => { setOpen(false); setToast('已請假，夥伴會收到通知'); load() }} />}
      <Toast message={toast} onDone={() => setToast('')} />
    </div>
  )
}

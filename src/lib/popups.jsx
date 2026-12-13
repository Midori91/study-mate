import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from './supabase'
import { useApp } from './app'
import { addDays, isoDow, short, today, weekStart } from './dates'

// 打開網站時跳出的小卡：
// 1. 新的一週第一次打開 → 上週結算結果＋飲料賭約（每週一次）
// 2. 週日打開、這週的週結算還沒送出 → 提醒小卡（可以勾「這週不再提醒」；永久關掉在設定 → 通知）

export const SUNDAY_OFF_KEY = 'popup:sunday-off'           // 設定裡永久關掉
const weekOffKey = (uid, ws) => `popup:sunday-skip:${uid}:${ws}`   // 只有這週不再提醒
const TREND = { up: '📈 進步', same: '➖ 差不多', down: '📉 退步' }

export function WeeklyPopups() {
  const { user, partner, pair } = useApp()
  const nav = useNavigate()
  const [queue, setQueue] = useState([])
  const [dontRemind, setDontRemind] = useState(false)

  useEffect(() => {
    let alive = true
    ;(async () => {
      const t = today()
      const ws = weekStart(t)
      const last = addDays(ws, -7)
      const list = []

      // 1. 上週結果（每個帳號每週只跳一次）
      const seenKey = `popup:results:${user.id}:${last}`
      if (!localStorage.getItem(seenKey)) {
        const r = await lastWeekResults(user.id, partner, pair, last)
        localStorage.setItem(seenKey, '1')
        if (r) list.push({ type: 'results', week: last, ...r })
      }

      // 2. 週日提醒（同一次打開只跳一次）
      const sessionKey = `popup:sunday:${user.id}:${ws}`
      if (isoDow(t) === 7 && localStorage.getItem(SUNDAY_OFF_KEY) !== '1' && !localStorage.getItem(weekOffKey(user.id, ws)) && !sessionStorage.getItem(sessionKey)) {
        const { data } = await supabase.from('weekly_reviews').select('submitted_at')
          .eq('user_id', user.id).eq('week_start', ws).maybeSingle()
        sessionStorage.setItem(sessionKey, '1')
        if (!data?.submitted_at) list.push({ type: 'sunday', week: ws })
      }
      if (alive && list.length) setQueue(list)
    })()
    return () => { alive = false }
  }, [user.id, partner?.id, pair?.id])

  const current = queue[0]
  if (!current) return null
  const next = () => setQueue((q) => q.slice(1))
  const go = (week) => { next(); nav('/review', { state: { week } }) }

  if (current.type === 'sunday') {
    const skipWeek = () => { if (dontRemind) localStorage.setItem(weekOffKey(user.id, current.week), '1') }
    const close = () => { skipWeek(); next() }
    return (
      <div className="cheer-backdrop" onClick={close} role="dialog" aria-label="週回顧提醒">
        <div className="cheer-card" onClick={(e) => e.stopPropagation()}>
          <div className="cheer-emoji" aria-hidden="true">📅</div>
          <h2>今天是週日，來寫週回顧吧</h2>
          <p>花 5 分鐘回顧這週：哪裡進步、哪裡卡住、下週想怎麼調整。{partner ? `寫完就能看到 ${partner.display_name} 的。` : ''}</p>
          <label className="check-row remind-check">
            <input type="checkbox" checked={dontRemind} onChange={(e) => setDontRemind(e.target.checked)} />這週不再提醒
          </label>
          <button className="btn primary block" onClick={() => { skipWeek(); go(current.week) }}>去寫週回顧</button>
          <button className="btn link block" onClick={close}>晚點再說</button>
        </div>
      </div>
    )
  }

  // 上週結果
  const { people, bet } = current
  return (
    <div className="cheer-backdrop" onClick={next} role="dialog" aria-label="上週結算">
      <div className="cheer-card results-card" onClick={(e) => e.stopPropagation()}>
        <div className="cheer-emoji" aria-hidden="true">📊</div>
        <h2>上週結算</h2>
        <p className="muted small">{short(current.week)} – {short(addDays(current.week, 6))}</p>
        <div className="result-rows">
          {people.map((p) => (
            <div key={p.id} className={'result-row' + (p.me ? ' me' : '')}>
              <b>{p.name}</b>
              <span className="result-rate">{p.rate == null ? '—' : Math.round(p.rate) + '%'}</span>
              <span className="muted small">分享 {p.shares}/7 天{p.trend ? '・' + TREND[p.trend] : ''}</span>
            </div>
          ))}
        </div>
        {bet && <div className={'bet-result ' + bet.tone}><span aria-hidden="true">🧋</span>{bet.text}</div>}
        <button className="btn primary block" onClick={() => go(current.week)}>看上週回顧</button>
        <button className="btn link block" onClick={next}>關閉</button>
      </div>
    </div>
  )
}

async function lastWeekResults(myId, partner, pair, week) {
  if (pair) await supabase.rpc('settle_my_weeks')
  const people = []
  for (const [id, name, me] of [[myId, '我', true], [partner?.id, partner?.display_name, false]]) {
    if (!id) continue
    const { data } = await supabase.rpc('week_stats', { p_user: id, p_week: week, p_until: null })
    const s = data?.[0]
    people.push({ id, name, me, rate: s?.goal_rate ?? null, shares: s?.share_days ?? 0, goals: s?.goal_count ?? 0 })
  }
  // 看得到的週結算（夥伴的要自己也送出才看得到）
  const { data: reviews } = await supabase.from('weekly_reviews').select('user_id,trend,submitted_at').eq('week_start', week)
  for (const p of people) p.trend = reviews?.find((r) => r.user_id === p.id && r.submitted_at)?.trend ?? null

  let bet = null
  if (pair) {
    const { data: results } = await supabase.from('bet_results').select('*').eq('pair_id', pair.id).eq('week_start', week)
    if (results?.length) {
      const nameOf = (id) => (id === myId ? '你' : partner?.display_name ?? '夥伴')
      const loser = results.find((r) => r.owes)
      if (results[0].cancelled) bet = { tone: 'even', text: '兩個人都沒達標，互相抵銷，這週一起加油！' }
      else if (!loser) bet = { tone: 'win', text: '兩個人都達標，這週不用請客 🎉' }
      else if (loser.user_id === myId) bet = { tone: 'lose', text: `你上週 ${Math.round(loser.rate)}%，要請 ${partner?.display_name ?? '夥伴'} 喝一杯` }
      else bet = { tone: 'win', text: `${nameOf(loser.user_id)} 上週 ${Math.round(loser.rate)}%，等著喝飲料吧！` }
    }
  }
  // 上週完全沒有紀錄（例如剛開始用）就不跳
  const hasData = people.some((p) => p.shares > 0 || p.goals > 0) || bet || reviews?.length
  return hasData ? { people, bet } : null
}

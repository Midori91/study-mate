import { useCallback, useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useLive } from '../lib/live'
import { useApp } from '../lib/app'
import { addDays, short, today, weekNumber, weekStart } from '../lib/dates'
import { Icon, Segmented, TabBar, Toast } from '../components/ui'
import { notifyPartner } from '../lib/push'
import { CheerCard, weeklyCheer } from '../lib/cheer'

const EMPTY = { trend: null, trend_note: '', behind: '', reason: '', adjust: '', question: '' }
const TREND = { up: '📈 進步', same: '➖ 差不多', down: '📉 退步' }

// 第 2–5 題依「跟上週比」的答案切換；存進同樣的四個欄位
const QUESTION_SETS = {
  up: {
    note: '進步在哪裡？例如：平日每天都有讀到',
    items: [
      ['behind', '2. 這週做對了什麼？', '哪個安排、方法讓你讀得比較順？'],
      ['reason', '3. 哪個習慣想繼續保持？', '例如：通勤背單字、早上先寫考古題'],
      ['adjust', '4. 下週想多挑戰什麼？', '在現在的基礎上，多加一點點就好'],
      ['question', '5. 想跟對方分享或請教的事', '你的好方法，或想問他的問題'],
    ],
  },
  same: {
    note: '說說這週的狀況',
    items: [
      ['behind', '2. 哪裡卡住、沒有往前？', '哪一科、哪一章，或哪個時段'],
      ['reason', '3. 你覺得卡住的原因是什麼？', '時間、方法、心態，還是太累？'],
      ['adjust', '4. 下週想試哪一個小改變？', '只改一件事，比較容易做到'],
      ['question', '5. 想請對方給你什麼建議？', '例如：你都怎麼排複習？'],
    ],
  },
  down: {
    note: '退步在哪裡？例如：民法只讀了一半',
    items: [
      ['behind', '2. 哪裡落後了？', '哪一科、落後多少'],
      ['reason', '3. 原因是什麼？', '加班、身體、心情，誠實寫就好'],
      ['adjust', '4. 下週要怎麼調整？', '先訂一個一定做得到的最小目標'],
      ['question', '5. 需要對方怎麼幫你？', '提醒、陪讀，或想問他的問題'],
    ],
  },
}

export default function Review() {
  const { user, partner, pair } = useApp()
  const t = today()
  const thisWeek = weekStart(t)
  const location = useLocation()
  const [ws, setWs] = useState(location.state?.week ?? thisWeek)
  useEffect(() => { if (location.state?.week) setWs(location.state.week) }, [location.state?.week])
  const [stats, setStats] = useState(null)
  const [bet, setBet] = useState(null)
  const [mine, setMine] = useState(EMPTY)
  const [mineRow, setMineRow] = useState(null)
  const [theirs, setTheirs] = useState(null)
  const [replies, setReplies] = useState([])
  const [reply, setReply] = useState('')
  const [toast, setToast] = useState('')
  const [editing, setEditing] = useState(null)   // null：照有沒有存過決定；存過就顯示成卡片
  const [cheer, setCheer] = useState(null)
  useEffect(() => { setEditing(null) }, [ws])

  // live：即時更新時不要蓋掉正在填寫的表單
  const load = useCallback(async (live) => {
    if (pair) await supabase.rpc('settle_my_weeks')
    const until = ws === thisWeek ? t : null
    const prev = addDays(ws, -7)
    const ids = [user.id, partner?.id].filter(Boolean)
    const statFor = async (uid, w, u) => (await supabase.rpc('week_stats', { p_user: uid, p_week: w, p_until: u })).data?.[0] ?? null
    const s = {}
    const { data: off } = await supabase.from('leaves').select('user_id,day').in('user_id', ids).gte('day', ws).lte('day', addDays(ws, 6))
    for (const uid of ids) s[uid] = { now: await statFor(uid, ws, until), prev: await statFor(uid, prev, null), leave: (off ?? []).filter((l) => l.user_id === uid).length }
    setStats(s)

    const { data: reviews } = await supabase.from('weekly_reviews').select('*').in('user_id', ids).eq('week_start', ws)
    const m = reviews?.find((r) => r.user_id === user.id) ?? null
    const o = reviews?.find((r) => r.user_id !== user.id) ?? null
    setMineRow(m)
    if (!live) setMine(m ? { ...EMPTY, ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, m[k] ?? EMPTY[k]])) } : EMPTY)
    setTheirs(o)
    if (o) {
      const { data: r } = await supabase.from('review_replies').select('*').eq('review_id', o.id).order('created_at')
      setReplies(r ?? [])
    } else setReplies([])

    if (pair) {
      const [{ data: set }, { data: results }, { data: all }] = await Promise.all([
        supabase.from('bet_settings').select('*').eq('pair_id', pair.id).maybeSingle(),
        supabase.from('bet_results').select('*').eq('pair_id', pair.id).eq('week_start', ws),
        supabase.from('bet_results').select('user_id,owes,paid_at').eq('pair_id', pair.id).eq('owes', true).is('paid_at', null),
      ])
      setBet({ set, results: results ?? [], unpaid: all ?? [] })
    }
  }, [ws, thisWeek, t, user.id, partner?.id, pair])

  useEffect(() => { load() }, [load])
  useLive(['weekly_reviews', 'review_replies', 'bet_results', 'bet_settings', 'cards', 'leaves'], () => load(true), [load])

  async function saveReview(submit) {
    const row = { user_id: user.id, week_start: ws, ...mine }
    if (submit) row.submitted_at = mineRow?.submitted_at ?? new Date().toISOString()
    const { error } = await supabase.from('weekly_reviews').upsert(row, { onConflict: 'user_id,week_start' })
    const firstSubmit = !error && submit && !mineRow?.submitted_at
    if (firstSubmit) notifyPartner('review')
    if (error) setToast('儲存失敗：' + error.message)
    else {
      setEditing(false)
      if (firstSubmit) setCheer(weeklyCheer(mine.trend))
      else setToast(submit ? '已更新週結算' : '已存成草稿')
    }
    load()
  }

  async function sendReply(e) {
    e.preventDefault()
    if (!reply.trim() || !theirs) return
    await supabase.from('review_replies').insert({ review_id: theirs.id, body: reply.trim() })
    setReply('')
    load()
  }

  async function markPaid(id) {
    await supabase.rpc('mark_bet_paid', { p_result: id })
    load()
  }

  const nameOf = (uid) => (uid === user.id ? '我' : partner?.display_name ?? '夥伴')
  const set = (k) => (e) => setMine((m) => ({ ...m, [k]: e.target.value }))

  return (
    <div className="screen with-tabs">
      <header className="home-head">
        <div>
          <div className="muted small">第 {weekNumber(ws)} 週・{short(ws)} – {short(addDays(ws, 6))}</div>
          <h1>週回顧</h1>
        </div>
        <div className="row">
          <button className="icon-btn small" aria-label="上一週" onClick={() => setWs(addDays(ws, -7))}><Icon name="back" size={18} /></button>
          <button className="icon-btn small" aria-label="下一週" disabled={ws >= thisWeek} onClick={() => setWs(addDays(ws, 7))}><Icon name="next" size={18} /></button>
        </div>
      </header>

      <main className="scroll pad stack">
        <section className="stat-grid">
          {[user.id, partner?.id].filter(Boolean).map((uid) => (
            <StatCard key={uid} name={nameOf(uid)} partner={uid !== user.id} s={stats?.[uid]} />
          ))}
        </section>

        {bet && <BetCard bet={bet} ws={ws} isCurrent={ws === thisWeek} stats={stats} user={user} nameOf={nameOf} onPaid={markPaid} />}

        {mineRow && !(editing ?? !mineRow) ? (
          <section className="card stack review-card">
            <div className="row between">
              <h2>我的週結算</h2>
              <div className="row gap">
                {mineRow.submitted_at
                  ? <span className="pill green">✓ 已送出</span>
                  : <span className="pill warn">草稿</span>}
                <button className="btn ghost small" onClick={() => setEditing(true)}>編輯</button>
              </div>
            </div>
            <ReviewSummary review={mineRow} />
            {!mineRow.submitted_at && (
              <>
                <button className="btn primary block" disabled={!mineRow.trend} onClick={() => saveReview(true)}>送出週結算</button>
                {!mineRow.trend && <p className="muted small center">先按「編輯」選第 1 題，才能送出</p>}
              </>
            )}
          </section>
        ) : (
        <section className="card stack">
          <div className="row between">
            <h2>我的週結算</h2>
            <span className="muted small">{mineRow?.submitted_at ? '已送出，仍可修改' : '兩人都送出才看得到對方的'}</span>
          </div>
          <div className="field">
            <span className="q">1. 跟上週比起來怎麼樣？</span>
            <Segmented options={Object.entries(TREND)} value={mine.trend} onChange={(v) => setMine((m) => ({ ...m, trend: v }))} />
            {mine.trend && (
              <textarea rows={2} aria-label="跟上週比較的說明" placeholder={QUESTION_SETS[mine.trend].note}
                value={mine.trend_note} onChange={set('trend_note')} />
            )}
          </div>
          {mine.trend ? (
            <div key={mine.trend} className="stack fade-in">
              {QUESTION_SETS[mine.trend].items.map(([k, q, hint]) => (
                <label key={k} className="field">
                  <span className="q">{q}</span>
                  <textarea rows={2} placeholder={hint} value={mine[k]} onChange={set(k)} />
                </label>
              ))}
            </div>
          ) : (
            <p className="muted small center">先選一個，下面的題目會跟著變</p>
          )}
          <div className="row gap">
            <button className="btn outline grow" onClick={() => saveReview(false)}>存草稿</button>
            <button className="btn primary grow" disabled={!mine.trend} onClick={() => saveReview(true)}>{mineRow?.submitted_at ? '更新' : '送出週結算'}</button>
          </div>
          {mineRow && <button className="btn link small" onClick={() => { setEditing(false); load() }}>取消編輯</button>}
        </section>
        )}

        {partner && (
          <section className="card stack">
            <h2>{partner.display_name}的週結算</h2>
            {!theirs ? (
              <p className="muted small">{mineRow?.submitted_at ? `${partner.display_name} 還沒送出` : '你送出之後就能看到'}</p>
            ) : (
              <>
                <ReviewSummary review={theirs} />
                <div className="stack-sm">
                  {replies.map((r) => (
                    <div key={r.id} className="reply"><b>{nameOf(r.user_id)}：</b>{r.body}</div>
                  ))}
                  <form className="row gap" onSubmit={sendReply}>
                    <input className="grow" aria-label="回覆" placeholder={theirs.trend === 'down' ? '給他一點打氣或建議…' : '回覆他的分享或問題…'} value={reply} onChange={(e) => setReply(e.target.value)} />
                    <button className="btn primary small">回覆</button>
                  </form>
                </div>
              </>
            )}
          </section>
        )}
      </main>
      <Toast message={toast} onDone={() => setToast('')} />
      <CheerCard cheer={cheer} onClose={() => setCheer(null)} />
      <TabBar />
    </div>
  )
}

// 週結算的卡片樣子（自己的、夥伴的都用這個）
function ReviewSummary({ review }) {
  const set = QUESTION_SETS[review.trend ?? 'same']
  return (
    <div className="stack-sm">
      <div className={'trend-banner ' + (review.trend ?? 'none')}>
        <b>{review.trend ? TREND[review.trend] : '還沒選跟上週比'}</b>
        {review.trend_note && <p>{review.trend_note}</p>}
      </div>
      {set.items.map(([k, q]) => (
        <div key={k} className="qa">
          <div className="q">{q.replace(/^\d\. /, '')}</div>
          <p className={review[k] ? '' : 'muted'}>{review[k] || '（沒有填）'}</p>
        </div>
      ))}
    </div>
  )
}

function StatCard({ name, partner, s }) {
  const rate = s?.now?.goal_rate
  const prev = s?.prev?.goal_rate
  const diff = rate != null && prev != null ? Math.round(rate - prev) : null
  return (
    <div className="card stat">
      <b className={partner ? 'orange-text' : 'blue-text'}>{name}</b>
      <div className="big">{rate == null ? '—' : Math.round(rate) + '%'}</div>
      <div className="muted small">目標達成率{diff != null ? `・比上週 ${diff >= 0 ? '+' : ''}${diff}%` : ''}</div>
      <div className="bar"><i className={partner ? 'orange' : ''} style={{ width: Math.min(rate ?? 0, 100) + '%' }} /></div>
      <div className="muted small">分享 {s?.now?.share_days ?? 0}/{7 - (s?.leave ?? 0)} 天{s?.leave ? `・請假 ${s.leave} 天` : ''}</div>
    </div>
  )
}

function BetCard({ bet, ws, isCurrent, stats, user, nameOf, onPaid }) {
  const { set, results, unpaid } = bet
  if (!set?.enabled && results.length === 0) return null
  const basisText = (set?.basis ?? results[0]?.basis) === 'shares' ? '分享天數' : '目標達成率'
  const threshold = results[0]?.threshold ?? set?.threshold
  const owedBy = (uid) => unpaid.filter((r) => r.user_id === uid).length
  const ids = Object.keys(stats ?? {})

  let headline
  if (results.length) {
    const loser = results.find((r) => r.owes)
    if (results[0].cancelled) headline = '兩個人都沒達標，這週互相抵銷'
    else if (loser) headline = `${nameOf(loser.user_id)}這週 ${Math.round(loser.rate)}%，要請${loser.user_id === user.id ? '對方' : '你'}喝一杯飲料`
    else headline = '兩個人都達標，這週不用請客'
  } else if (isCurrent) {
    const rateOf = (uid) => (set.basis === 'shares' ? stats?.[uid]?.now?.share_rate : stats?.[uid]?.now?.goal_rate)
    const behind = ids.filter((uid) => rateOf(uid) != null && rateOf(uid) < threshold)
    headline = behind.length ? `目前 ${behind.map(nameOf).join('、')} 低於 ${threshold}%，週日前還來得及` : '目前兩人都在門檻以上'
  } else headline = '這週沒有結算紀錄'

  const myLoss = results.find((r) => r.owes && !r.paid_at)
  return (
    <section className="card dark stack-sm">
      <div className="row between tiny-text"><span>飲料賭約・{basisText}低於 {threshold}%</span><span>每週日 23:59 結算</span></div>
      <div className="headline">{headline}</div>
      <div className="row gap wrap">
        {myLoss && <button className="btn light small" onClick={() => onPaid(myLoss.id)}>標記為已請客</button>}
        <span className="tiny-text">累計未請：{ids.map((uid) => `${nameOf(uid)} ${owedBy(uid)} 杯`).join('、')}</span>
      </div>
      {!results.length && !isCurrent && <span className="tiny-text">{short(ws)} 那週</span>}
    </section>
  )
}

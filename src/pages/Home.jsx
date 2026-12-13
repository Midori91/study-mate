import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useLive } from '../lib/live'
import { useApp } from '../lib/app'
import { addDays, daysBetween, isoDow, label, short, timeOf, today, weekStart } from '../lib/dates'
import { REACTIONS, tagLabel } from '../lib/moods'
import { Avatar, Icon, Photo, TabBar, Toast } from '../components/ui'
import { notifyPartner } from '../lib/push'
import { CheerCard, streakOf } from '../lib/cheer'

const SWIPE_DISTANCE = 80   // 滑超過這個距離就換一天
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function greeting() {
  const h = Number(new Date().toLocaleString('en-US', { timeZone: 'Asia/Taipei', hour: 'numeric', hour12: false })) % 24
  if (h < 5) return '夜深了'
  if (h < 11) return '早安'
  if (h < 14) return '午安'
  if (h < 18) return '下午好'
  return '晚安'
}

export default function Home() {
  const { user, profile, partner } = useApp()
  const nav = useNavigate()
  const location = useLocation()
  const cheer = location.state?.cheer ?? null
  const t = today()
  const [day, setDay] = useState(t)
  const [data, setData] = useState(null)
  const [toast, setToast] = useState('')

  // silent：即時更新時不要閃骨架畫面
  const load = useCallback(async (silent) => {
    if (!silent) setData(null)
    const ids = [user.id, partner?.id].filter(Boolean)
    const ws = weekStart(day)
    const [{ data: cards }, { data: goals }, { data: logs }, { data: recent }, { data: pokes }] = await Promise.all([
      supabase.from('cards').select('*').in('user_id', ids).eq('day', day),
      supabase.from('goals').select('*').eq('user_id', user.id).eq('period', 'daily').eq('archived', false),
      supabase.from('goal_logs').select('*').eq('user_id', user.id).eq('day', day),
      supabase.from('cards').select('user_id,day').in('user_id', ids).gte('day', addDays(t, -90)),
      supabase.from('pokes').select('*').eq('to_user', user.id).order('created_at', { ascending: false }).limit(1),
    ])
    const cardIds = (cards ?? []).map((c) => c.id)
    const [{ data: comments }, { data: reactions }] = cardIds.length
      ? await Promise.all([
        supabase.from('comments').select('card_id,user_id,created_at').in('card_id', cardIds),
        supabase.from('reactions').select('card_id,kind').in('card_id', cardIds),
      ])
      : [{ data: [] }, { data: [] }]
    const dayGoals = (goals ?? []).filter((g) => g.weekdays.includes(isoDow(day)))
    const doneCount = dayGoals.filter((g) => {
      const l = logs?.find((x) => x.goal_id === g.id)
      return l && (g.kind === 'check' ? l.done : Number(l.amount) >= Number(g.target || 0))
    }).length
    const daysOf = (uid) => (recent ?? []).filter((c) => c.user_id === uid).map((c) => c.day)
    const lastPoke = pokes?.[0]
    setData({
      day,
      mine: cards?.find((c) => c.user_id === user.id) ?? null,
      theirs: partner ? cards?.find((c) => c.user_id === partner.id) ?? null : null,
      comments: comments ?? [],
      reactions: reactions ?? [],
      goals: dayGoals.length ? { done: doneCount, total: dayGoals.length } : null,
      weekMine: daysOf(user.id).filter((d) => d >= ws && d <= addDays(ws, 6)).length,
      streakMine: streakOf(daysOf(user.id), t),
      streakTheirs: partner ? streakOf(daysOf(partner.id), t) : 0,
      poked: lastPoke && new Date(lastPoke.created_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' }) === t,
    })
  }, [day, user.id, partner?.id, t])

  useEffect(() => { load() }, [load])
  useLive(['cards', 'comments', 'reactions', 'pokes'], () => load(true), [load])

  // ───── 卡片跟著手指滑動，放開後整疊飛出去、新的一天從另一邊滑進來 ─────
  const deckRef = useRef(null)
  const drag = useRef(null)
  const moved = useRef(false)
  const [offset, setOffset] = useState(0)
  const [phase, setPhase] = useState('idle') // idle | dragging | out | in-start | in
  const [dir, setDir] = useState(0)

  const goTo = useCallback((delta) => {
    // delta = -1 前一天、+1 後一天
    const next = addDays(day, delta)
    if (next > t || phase === 'out') return
    if (reducedMotion()) { setDay(next); setOffset(0); return }
    const d = delta < 0 ? 1 : -1 // 前一天：往右飛出
    setDir(d)
    setPhase('out')
    navigator.vibrate?.(8)
    setTimeout(() => {
      setDay(next)
      setPhase('in-start')
      requestAnimationFrame(() => requestAnimationFrame(() => { setPhase('in'); setOffset(0) }))
      setTimeout(() => setPhase('idle'), 380)
    }, 200)
  }, [day, t, phase])

  function onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, active: false }
    moved.current = false
  }
  function onPointerMove(e) {
    const s = drag.current
    if (!s || s.id !== e.pointerId) return
    const dx = e.clientX - s.x
    const dy = e.clientY - s.y
    if (!s.active) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.2) {
        if (Math.abs(dy) > 12) drag.current = null // 是上下捲動，放棄
        return
      }
      s.active = true
      moved.current = true
      deckRef.current?.setPointerCapture?.(e.pointerId)
      setPhase('dragging')
    }
    // 已經是今天就不能再往後，加上阻力
    setOffset(dx < 0 && day >= t ? dx * 0.25 : dx)
  }
  function onPointerUp() {
    const s = drag.current
    drag.current = null
    if (!s?.active) return
    if (offset > SWIPE_DISTANCE) goTo(-1)
    else if (offset < -SWIPE_DISTANCE && day < t) goTo(1)
    else { setPhase('idle'); setOffset(0) }
  }
  // 剛滑完不要觸發點擊進入卡片
  const onClickCapture = (e) => { if (moved.current) { e.stopPropagation(); e.preventDefault(); moved.current = false } }

  let deckStyle
  if (phase === 'dragging') deckStyle = { transform: `translateX(${offset}px) rotate(${offset / 40}deg)`, transition: 'none' }
  else if (phase === 'out') deckStyle = { transform: `translateX(${dir * 110}%) rotate(${dir * 8}deg)`, opacity: 0, transition: 'transform .2s ease-in, opacity .2s ease-in' }
  else if (phase === 'in-start') deckStyle = { transform: `translateX(${-dir * 40}%) scale(.96)`, opacity: 0, transition: 'none' }
  else deckStyle = { transform: 'none', opacity: 1, transition: 'transform .35s cubic-bezier(.2,.9,.3,1.2), opacity .25s ease-out' }

  async function poke() {
    const { error } = await supabase.from('pokes').insert({ to_user: partner.id })
    if (!error) notifyPartner('poke')
    setToast(error ? '戳不到，稍後再試' : `👉 已經戳了${partner.display_name}一下`)
  }

  const countdown = profile?.exam_date ? daysBetween(t, profile.exam_date) : null
  const isToday = day === t
  const ready = data && data.day === day

  return (
    <div className="screen with-tabs home">
      <header className="home-head">
        <div>
          <div className="muted small">{greeting()}，{profile?.display_name ?? '你'}</div>
          <h1>{isToday ? '今天的小卡' : label(day)}</h1>
        </div>
        {countdown !== null && countdown >= 0 && (
          <div className="countdown"><b>D-{countdown}</b><span>距離{profile.exam_name || '考試'}</span></div>
        )}
      </header>

      <div className="day-nav">
        <button className="icon-btn small" aria-label="前一天" onClick={() => goTo(-1)}><Icon name="back" size={18} /></button>
        <label className="day-pill">
          <span>📆 {isToday ? '今天' : short(day)}</span>
          <input type="date" aria-label="選擇日期" value={day} max={t} onChange={(e) => e.target.value && setDay(e.target.value)} />
        </label>
        <button className="icon-btn small" aria-label="後一天" disabled={isToday} onClick={() => goTo(1)}><Icon name="next" size={18} /></button>
        {!isToday && <button className="btn link small" onClick={() => setDay(t)}>回到今天</button>}
        {ready && data.streakMine > 0 && <span className="streak">🔥 連續 {data.streakMine} 天</span>}
      </div>

      {isToday && ready && data.poked && !data.mine && (
        <div className="banner">👉 {partner?.display_name} 戳了你一下：今天的小卡還沒上傳喔</div>
      )}

      <main ref={deckRef} className="home-cards" style={deckStyle}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onClickCapture={onClickCapture}>
        {!ready ? (
          <>
            <div className="card home-card skeleton" />
            <div className="card home-card skeleton" />
          </>
        ) : (
          <div key={day} className="deck-inner">
            {/* 自己的卡 */}
            {data.mine ? (
              <CardSummary card={data.mine} who="me" title={(profile?.subjects ?? []).join('・') || '我的小卡'}
                comments={data.comments} reactions={data.reactions} userId={user.id} canEdit={isToday}
                onOpen={() => nav('/card/' + data.mine.id)} />
            ) : isToday ? (
              <section className="card home-card me upload-card">
                <div className="card-head">
                  <div className="who"><Avatar /><b>我</b></div>
                  <span className="pill warn">還沒打卡</span>
                </div>
                <Link to="/card/edit" className="upload-cta">
                  <span className="cta-icon"><Icon name="camera" size={30} /></span>
                  <b>上傳今天的筆記／考古題 ✏️</b>
                  <span className="muted small">拍幾張照片，寫下卡關的地方和做得好的地方</span>
                </Link>
                <div className="chips static">
                  {data.goals && <span className="pill blue">🎯 今日目標 {data.goals.done}/{data.goals.total}</span>}
                  <span className="pill blue">📅 本週 {data.weekMine}/7 天</span>
                </div>
              </section>
            ) : (
              <section className="card home-card me">
                <div className="card-head"><div className="who"><Avatar /><b>我</b></div></div>
                <div className="empty grow"><span className="big-emoji">🌙</span>這天休息了</div>
              </section>
            )}

            {/* 夥伴的卡 */}
            {!partner ? (
              <Link to="/settings/partner" className="card home-card invite">
                <span className="big-emoji">🤝</span>
                <b>邀請你的讀書夥伴</b>
                <span className="muted small">建立邀請碼傳給朋友，配對後就能看到彼此的小卡</span>
              </Link>
            ) : data.theirs ? (
              <CardSummary card={data.theirs} who="partner" name={partner.display_name}
                title={`${partner.display_name}｜${(partner.subjects ?? []).join('・')}`} streak={data.streakTheirs}
                comments={data.comments} reactions={data.reactions} userId={user.id}
                onOpen={() => nav('/card/' + data.theirs.id)} />
            ) : (
              <section className="card home-card partner">
                <div className="card-head">
                  <div className="who"><Avatar partner name={partner.display_name} /><b>{partner.display_name}</b></div>
                  <span className="pill">{isToday ? '還沒上傳' : '這天沒有上傳'}</span>
                </div>
                <div className="empty grow">
                  {isToday ? <>
                    <span className="big-emoji wobble">👀</span>
                    <span>{partner.display_name} 還在努力中</span>
                    <button className="btn ghost" onClick={poke}>👉 戳一下提醒他</button>
                  </> : <><span className="big-emoji">🌙</span>這天休息了</>}
                </div>
              </section>
            )}
          </div>
        )}
      </main>
      <p className="swipe-hint muted small">← 往右滑看前一天</p>
      <Toast message={toast} onDone={() => setToast('')} />
      <CheerCard cheer={cheer} onClose={() => nav('/', { replace: true, state: null })} />
      <TabBar />
    </div>
  )
}

function CardSummary({ card, who, name, title, streak, comments, reactions, userId, canEdit, onOpen }) {
  const nav = useNavigate()
  const mine = comments.filter((c) => c.card_id === card.id)
  const seen = Number(localStorage.getItem('seen:' + card.id) || 0)
  const unseen = mine.filter((c) => c.user_id !== userId && new Date(c.created_at).getTime() > seen).length
  const counts = REACTIONS.map((r) => ({ ...r, n: reactions.filter((x) => x.card_id === card.id && x.kind === r.kind).length }))
    .filter((r) => r.n > 0)
  const photos = card.photo_paths ?? []
  const isPartner = who === 'partner'

  return (
    <section className={'card home-card clickable ' + (isPartner ? 'partner' : 'me')} onClick={onOpen}
      role="link" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen()}>
      <div className="card-head">
        <div className="who">
          <Avatar partner={isPartner} name={name} />
          <b className="ellipsis">{isPartner ? title : '我｜' + title}</b>
          {isPartner && streak > 0 && <span className="streak small-streak">🔥 {streak}</span>}
        </div>
        {canEdit
          ? <button className="btn ghost small" onClick={(e) => { e.stopPropagation(); nav('/card/edit') }}>編輯</button>
          : <span className="muted small">{timeOf(card.created_at)}</span>}
      </div>
      <div className="summary-body">
        {photos.length ? (
          <div className={'polaroid-stack' + (photos.length > 1 ? ' multi' : '') + (isPartner ? ' tilt-right' : '')}>
            <div className="polaroid">
              <span className="tape" aria-hidden="true" />
              <Photo path={photos[0]} className="thumb" />
            </div>
            {photos.length > 1 && <span className="thumb-count">{photos.length} 張</span>}
          </div>
        ) : <div className="polaroid"><div className="photo thumb placeholder">沒有照片</div></div>}
        <div className="summary-text">
          {card.hard_text && (
            <div className="note-block hard-block">
              <div className="label hard">😵 卡關{card.hard_tags?.length ? '・' + card.hard_tags.map(tagLabel).join(' ') : ''}</div>
              <p className="clamp">{card.hard_text}</p>
            </div>
          )}
          {card.good_text && (
            <div className="note-block good-block">
              <div className="label good">🌟 做得好</div>
              <p className="clamp">{card.good_text}</p>
            </div>
          )}
        </div>
      </div>
      <div className="card-foot">
        <span className="reaction-row">
          {counts.length ? counts.map((r) => <span key={r.kind} className="reaction-pill">{r.emoji}<b>{r.n}</b></span>)
            : <span className="muted">{isPartner ? '給他一個 💪 吧' : '還沒有心情'}</span>}
        </span>
        <span className="foot-link">
          {unseen > 0 && <i className="dot" aria-label="有新留言" />}
          💬 {mine.length || ''} 留言<Icon name="next" size={14} stroke={2} />
        </span>
      </div>
    </section>
  )
}

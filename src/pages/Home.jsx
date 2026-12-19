import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useLive } from '../lib/live'
import { useApp } from '../lib/app'
import { addDays, daysBetween, isoDow, label, short, timeOf, today, weekStart } from '../lib/dates'
import { REACTIONS, tagLabel } from '../lib/moods'
import { Avatar, Icon, Photo, TabBar, Toast } from '../components/ui'
import { notifyPartner } from '../lib/push'
import { CheerCard, streakOf } from '../lib/cheer'
import { LeaveSheet, canChange, reasonText } from '../lib/leave'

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
  // 看的是哪一天記在網址上（#/?day=2026-12-18），點進小卡再返回時就會停在那天
  const [params, setParams] = useSearchParams()
  const paramDay = params.get('day')
  const day = paramDay && /^\d{4}-\d{2}-\d{2}$/.test(paramDay) && paramDay < t ? paramDay : t
  const setDay = useCallback((d) => setParams(d >= t ? {} : { day: d }, { replace: true }), [setParams, t])
  const [data, setData] = useState(null)
  const [toast, setToast] = useState('')
  const [leaveFor, setLeaveFor] = useState(null)   // 要請假的日期（打開請假視窗）

  // silent：即時更新時不要閃骨架畫面
  const load = useCallback(async (silent) => {
    if (!silent) setData(null)
    const ids = [user.id, partner?.id].filter(Boolean)
    const ws = weekStart(day)
    const [{ data: cards }, { data: goals }, { data: logs }, { data: recent }, { data: pokes }, { data: leaves }] = await Promise.all([
      supabase.from('cards').select('*').in('user_id', ids).eq('day', day),
      supabase.from('goals').select('*').eq('user_id', user.id).eq('period', 'daily').eq('archived', false),
      supabase.from('goal_logs').select('*').eq('user_id', user.id).eq('day', day),
      supabase.from('cards').select('user_id,day').in('user_id', ids).gte('day', addDays(t, -90)),
      supabase.from('pokes').select('*').eq('to_user', user.id).order('created_at', { ascending: false }).limit(1),
      supabase.from('leaves').select('user_id,day,reason,note').in('user_id', ids).gte('day', addDays(t, -90)),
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
    const leavesOf = (uid) => (leaves ?? []).filter((l) => l.user_id === uid).map((l) => l.day)
    const leaveOn = (uid) => (leaves ?? []).find((l) => l.user_id === uid && l.day === day) ?? null
    const lastPoke = pokes?.[0]
    setData({
      day,
      mine: cards?.find((c) => c.user_id === user.id) ?? null,
      theirs: partner ? cards?.find((c) => c.user_id === partner.id) ?? null : null,
      comments: comments ?? [],
      reactions: reactions ?? [],
      goals: dayGoals.length ? { done: doneCount, total: dayGoals.length } : null,
      weekMine: daysOf(user.id).filter((d) => d >= ws && d <= addDays(ws, 6)).length,
      weekLeave: leavesOf(user.id).filter((d) => d >= ws && d <= addDays(ws, 6)).length,
      streakMine: streakOf(daysOf(user.id), t, leavesOf(user.id)),
      streakTheirs: partner ? streakOf(daysOf(partner.id), t, leavesOf(partner.id)) : 0,
      leaveMine: leaveOn(user.id),
      leaveTheirs: partner ? leaveOn(partner.id) : null,
      poked: lastPoke && new Date(lastPoke.created_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' }) === t,
    })
  }, [day, user.id, partner?.id, t])

  useEffect(() => { load() }, [load])
  useLive(['cards', 'comments', 'reactions', 'pokes', 'leaves'], () => load(true), [load])

  async function cancelLeave() {
    const { error } = await supabase.rpc('cancel_leave', { p_day: day })
    if (error) setToast(error.message)
    else { setToast('已取消請假'); load(true) }
  }

  // ───── 卡片跟著手指滑動，放開後整疊飛出去、新的一天從另一邊滑進來 ─────
  const deckRef = useRef(null)
  // 自適應：依照畫面可用的高度，算出每張小卡的高度、照片大小、文字顯示幾行
  const [size, setSize] = useState(null)
  useEffect(() => {
    const el = deckRef.current
    if (!el) return
    const GAP = 12            // 兩張卡之間的距離
    const CHROME = 112        // 卡片上下留白＋標題列＋心情留言列
    const BLOCK = 27          // 每個文字區塊的標籤＋留白
    const LINE = 20.3         // 一行字的高度
    const measure = () => {
      const cs = getComputedStyle(el)
      const room = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)
      const width = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
      if (room <= 0 || width <= 0) return
      const cardH = Math.max(210, (room - GAP - 6) / 2)   // 6：卡片區底部的留白
      const body = cardH - CHROME
      const maxThumbH = ((width - 32) * 0.4) / 0.84          // 照片最多佔卡片寬度的 40%
      const thumbH = Math.round(Math.min(maxThumbH, Math.max(64, body - 22)))
      const lines = Math.min(8, Math.max(1, Math.floor((body - 2 * BLOCK - 6) / (2 * LINE))))
      setSize({ cardH: Math.floor(cardH), thumbH, thumbW: Math.round(thumbH * 0.84), lines })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    document.fonts?.ready.then(measure)
    return () => ro.disconnect()
  }, [])
  const sizeStyle = size ? { '--card-h': size.cardH + 'px', '--thumb-h': size.thumbH + 'px', '--thumb-w': size.thumbW + 'px', '--lines': size.lines } : undefined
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

  // ───── 手勢：先判斷方向再鎖定。偏向左右（斜度約 60° 以內）就當成切換日期，並擋掉瀏覽器的上下捲動 ─────
  const live = useRef({})
  live.current = { day, t, goTo, offset }
  const lockAxis = (dx, dy) => {
    const el = deckRef.current
    const canScroll = el && el.scrollHeight > el.clientHeight + 2
    if (!canScroll) return 'x'                      // 卡片沒超出畫面，沒有東西可以上下捲
    return Math.abs(dx) >= Math.abs(dy) * 0.6 ? 'x' : 'y'
  }
  const startDrag = (x, y) => { drag.current = { x, y, axis: null }; moved.current = false }
  // 回傳 true 代表這次移動是左右滑，要擋掉捲動
  const moveDrag = (x, y) => {
    const s = drag.current
    if (!s) return false
    const dx = x - s.x
    const dy = y - s.y
    if (!s.axis) {
      if (Math.hypot(dx, dy) < 6) return false
      s.axis = lockAxis(dx, dy)
      if (s.axis === 'x') { moved.current = true; setPhase('dragging') }
    }
    if (s.axis !== 'x') return false
    const { day: d, t: today_ } = live.current
    // 已經是今天就不能再往後，加上阻力
    const off = dx < 0 && d >= today_ ? dx * 0.25 : dx
    live.current.offset = off
    setOffset(off)
    return true
  }
  const endDrag = () => {
    const s = drag.current
    drag.current = null
    if (s?.axis !== 'x') return
    const { day: d, t: today_, goTo: go, offset: off } = live.current
    if (off > SWIPE_DISTANCE) go(-1)
    else if (off < -SWIPE_DISTANCE && d < today_) go(1)
    else { setPhase('idle'); setOffset(0) }
  }

  // 手機：用 touch 事件（非 passive 才能擋掉捲動）
  useEffect(() => {
    const el = deckRef.current
    if (!el) return
    const ts = (e) => { if (e.touches.length === 1) startDrag(e.touches[0].clientX, e.touches[0].clientY); else drag.current = null }
    const tm = (e) => { if (e.touches.length === 1 && moveDrag(e.touches[0].clientX, e.touches[0].clientY) && e.cancelable) e.preventDefault() }
    const te = () => endDrag()
    el.addEventListener('touchstart', ts, { passive: true })
    el.addEventListener('touchmove', tm, { passive: false })
    el.addEventListener('touchend', te)
    el.addEventListener('touchcancel', te)
    return () => {
      el.removeEventListener('touchstart', ts)
      el.removeEventListener('touchmove', tm)
      el.removeEventListener('touchend', te)
      el.removeEventListener('touchcancel', te)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 電腦：用滑鼠拖曳
  function onPointerDown(e) {
    if (e.pointerType !== 'mouse' || e.button !== 0) return
    startDrag(e.clientX, e.clientY)
  }
  function onPointerMove(e) {
    if (e.pointerType !== 'mouse' || !drag.current) return
    if (moveDrag(e.clientX, e.clientY)) deckRef.current?.setPointerCapture?.(e.pointerId)
  }
  function onPointerUp(e) {
    if (e.pointerType !== 'mouse') return
    endDrag()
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

      {isToday && ready && data.poked && !data.mine && !data.leaveMine && (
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
          <div key={day} className={'deck-inner' + (size ? ' sized' : '')} style={sizeStyle}>
            {/* 自己的卡 */}
            {data.mine ? (
              <CardSummary card={data.mine} who="me" title={(profile?.subjects ?? []).join('・') || '我的小卡'}
                comments={data.comments} reactions={data.reactions} userId={user.id} canEdit={isToday}
                onOpen={() => nav('/card/' + data.mine.id)} />
            ) : data.leaveMine ? (
              <LeaveCard leave={data.leaveMine} onCancel={canChange(day) ? cancelLeave : null} />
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
                  <span className="pill blue">📅 本週 {data.weekMine}/{7 - data.weekLeave} 天</span>
                  <button type="button" className="pill leave-btn" onClick={() => setLeaveFor(t)}>🌴 今天請假</button>
                </div>
              </section>
            ) : (
              <section className="card home-card me">
                <div className="card-head"><div className="who"><Avatar /><b>我</b></div></div>
                <div className="empty grow">
                  <span className="big-emoji">🌙</span>這天休息了
                  {canChange(day) && <button className="btn ghost small" onClick={() => setLeaveFor(day)}>🌴 補請假</button>}
                </div>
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
            ) : data.leaveTheirs ? (
              <LeaveCard leave={data.leaveTheirs} partner={partner} />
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
      {leaveFor && <LeaveSheet initialDay={leaveFor} onClose={() => setLeaveFor(null)}
        onDone={(ds) => { setLeaveFor(null); setToast(ds.length > 1 ? `已請假 ${ds.length} 天，夥伴會收到通知` : '已請假，夥伴會收到通知'); load(true) }} />}
      <TabBar />
    </div>
  )
}

// 請假中的卡片
function LeaveCard({ leave, partner, onCancel }) {
  return (
    <section className={'card home-card leave-card ' + (partner ? 'partner' : 'me')}>
      <div className="card-head">
        <div className="who">{partner ? <><Avatar partner name={partner.display_name} /><b>{partner.display_name}</b></> : <><Avatar /><b>我</b></>}</div>
        <span className="pill green">🌴 請假</span>
      </div>
      <div className="empty grow">
        <span className="big-emoji">{reasonText(leave.reason).split(' ')[0]}</span>
        <b className="leave-title">{partner ? `${partner.display_name} 請假・` : '請假・'}{reasonText(leave.reason).split(' ').slice(1).join(' ')}</b>
        {leave.note && <span className="leave-note">「{leave.note}」</span>}
        <span className="muted small">這天不列入目標和分享天數</span>
        {onCancel && <button className="btn link small" onClick={onCancel}>取消請假</button>}
      </div>
    </section>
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

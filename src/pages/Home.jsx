import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useApp } from '../lib/app'
import { addDays, daysBetween, isoDow, label, timeOf, today, weekStart } from '../lib/dates'
import { Avatar, Icon, Photo, TabBar, Toast } from '../components/ui'

export const HARD_TAGS = ['心態', '吸收', '時間', '專注']

export default function Home() {
  const { user, profile, partner } = useApp()
  const nav = useNavigate()
  const t = today()
  const [day, setDay] = useState(t)
  const [data, setData] = useState(null)
  const [toast, setToast] = useState('')

  const load = useCallback(async () => {
    const ids = [user.id, partner?.id].filter(Boolean)
    const ws = weekStart(day)
    const [{ data: cards }, { data: goals }, { data: logs }, { data: weekCards }, { data: pokes }] = await Promise.all([
      supabase.from('cards').select('*').in('user_id', ids).eq('day', day),
      supabase.from('goals').select('*').eq('user_id', user.id).eq('period', 'daily').eq('archived', false),
      supabase.from('goal_logs').select('*').eq('user_id', user.id).eq('day', day),
      supabase.from('cards').select('user_id,day').in('user_id', ids).gte('day', ws).lte('day', addDays(ws, 6)),
      supabase.from('pokes').select('*').eq('to_user', user.id).order('created_at', { ascending: false }).limit(1),
    ])
    const cardIds = (cards ?? []).map((c) => c.id)
    const { data: comments } = cardIds.length
      ? await supabase.from('comments').select('card_id,user_id,created_at').in('card_id', cardIds)
      : { data: [] }
    const dayGoals = (goals ?? []).filter((g) => g.weekdays.includes(isoDow(day)))
    const doneCount = dayGoals.filter((g) => {
      const l = logs?.find((x) => x.goal_id === g.id)
      return l && (g.kind === 'check' ? l.done : Number(l.amount) >= Number(g.target || 0))
    }).length
    const lastPoke = pokes?.[0]
    setData({
      mine: cards?.find((c) => c.user_id === user.id) ?? null,
      theirs: partner ? cards?.find((c) => c.user_id === partner.id) ?? null : null,
      comments: comments ?? [],
      goalText: dayGoals.length ? `今日目標 ${doneCount}/${dayGoals.length}` : null,
      weekMine: (weekCards ?? []).filter((c) => c.user_id === user.id).length,
      poked: lastPoke && new Date(lastPoke.created_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' }) === t,
    })
  }, [day, user.id, partner?.id, t])

  useEffect(() => { load() }, [load])

  // 往右滑看前一天，往左滑回到較新的一天
  const touch = useRef(null)
  const onTouchStart = (e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }
  const onTouchEnd = (e) => {
    if (!touch.current) return
    const dx = e.changedTouches[0].clientX - touch.current.x
    const dy = e.changedTouches[0].clientY - touch.current.y
    touch.current = null
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return
    if (dx > 0) setDay((d) => addDays(d, -1))
    else setDay((d) => (d < t ? addDays(d, 1) : d))
  }

  async function poke() {
    const { error } = await supabase.from('pokes').insert({ to_user: partner.id })
    setToast(error ? '戳不到，稍後再試' : `已經戳了${partner.display_name}一下`)
  }

  const countdown = profile?.exam_date ? daysBetween(t, profile.exam_date) : null
  const isToday = day === t

  return (
    <div className="screen with-tabs">
      <header className="home-head">
        <div>
          <div className="muted small">{label(day)}</div>
          <h1>{isToday ? '今天的小卡' : '那天的小卡'}</h1>
        </div>
        {countdown !== null && countdown >= 0 && (
          <div className="countdown"><b>D-{countdown}</b><span>{profile.exam_name || '距離考試'}</span></div>
        )}
      </header>
      <div className="day-nav">
        <button className="icon-btn small" aria-label="前一天" onClick={() => setDay(addDays(day, -1))}><Icon name="back" size={18} /></button>
        <input type="date" aria-label="選擇日期" value={day} max={t} onChange={(e) => e.target.value && setDay(e.target.value)} />
        <button className="icon-btn small" aria-label="後一天" disabled={isToday} onClick={() => setDay(addDays(day, 1))}><Icon name="next" size={18} /></button>
        {!isToday && <button className="btn link small" onClick={() => setDay(t)}>回到今天</button>}
      </div>
      {isToday && data?.poked && !data.mine && (
        <div className="banner">{partner?.display_name} 戳了你一下：今天的小卡還沒上傳喔</div>
      )}

      <main className="home-cards" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        {!data ? <div className="card muted center grow">載入中…</div> : (
          <>
            {/* 自己的卡 */}
            {data.mine ? (
              <CardSummary card={data.mine} who="me" title={`我｜${(profile?.subjects ?? []).join('・') || '我的小卡'}`}
                comments={data.comments} userId={user.id} canEdit={isToday} onOpen={() => nav('/card/' + data.mine.id)} />
            ) : isToday ? (
              <section className="card home-card">
                <div className="card-head">
                  <div className="who"><Avatar /><b>我</b></div>
                  <span className="pill warn">還沒上傳</span>
                </div>
                <Link to="/card/edit" className="upload-cta">
                  <Icon name="camera" size={36} />
                  <b>上傳今天的筆記／考古題</b>
                  <span className="muted small">拍照 ＋ 寫下困難點與做得好的地方</span>
                </Link>
                <div className="chips static">
                  {data.goalText && <span className="pill blue">{data.goalText}</span>}
                  <span className="pill blue">本週 {data.weekMine}/7 天</span>
                </div>
              </section>
            ) : (
              <section className="card home-card"><div className="card-head"><div className="who"><Avatar /><b>我</b></div></div>
                <div className="empty grow">這天沒有上傳</div></section>
            )}

            {/* 夥伴的卡 */}
            {!partner ? (
              <Link to="/settings/partner" className="card home-card invite">
                <b>邀請你的讀書夥伴</b>
                <span className="muted small">建立邀請碼傳給朋友，配對後就能看到彼此的小卡</span>
              </Link>
            ) : data.theirs ? (
              <CardSummary card={data.theirs} who="partner" name={partner.display_name}
                title={`${partner.display_name}｜${(partner.subjects ?? []).join('・')}`}
                comments={data.comments} userId={user.id} onOpen={() => nav('/card/' + data.theirs.id)} />
            ) : (
              <section className="card home-card">
                <div className="card-head">
                  <div className="who"><Avatar partner name={partner.display_name} /><b>{partner.display_name}</b></div>
                  <span className="pill">{isToday ? '還沒上傳' : '這天沒有上傳'}</span>
                </div>
                <div className="empty grow">
                  {isToday ? <>
                    <span>{partner.display_name} 今天還沒上傳小卡</span>
                    <button className="btn ghost" onClick={poke}>戳一下提醒他</button>
                  </> : '這天沒有小卡'}
                </div>
              </section>
            )}
          </>
        )}
      </main>
      <p className="swipe-hint muted small">往右滑看前一天</p>
      <Toast message={toast} onDone={() => setToast('')} />
      <TabBar />
    </div>
  )
}

function CardSummary({ card, who, name, title, comments, userId, canEdit, onOpen }) {
  const mine = comments.filter((c) => c.card_id === card.id)
  const seenKey = 'seen:' + card.id
  const seen = Number(localStorage.getItem(seenKey) || 0)
  const unseen = mine.filter((c) => c.user_id !== userId && new Date(c.created_at).getTime() > seen).length
  const nav = useNavigate()
  return (
    <section className="card home-card clickable" onClick={onOpen}>
      <div className="card-head">
        <div className="who"><Avatar partner={who === 'partner'} name={name} /><b className="ellipsis">{title}</b></div>
        {canEdit
          ? <button className="btn ghost small" onClick={(e) => { e.stopPropagation(); nav('/card/edit') }}>編輯</button>
          : <span className="muted small">{timeOf(card.created_at)} 上傳</span>}
      </div>
      <div className="summary-body">
        {card.photo_paths?.length ? (
          <div className="thumb-wrap">
            <Photo path={card.photo_paths[0]} className="thumb" />
            {card.photo_paths.length > 1 && <span className="thumb-count">共 {card.photo_paths.length} 張</span>}
          </div>
        ) : <div className="photo thumb placeholder">沒有照片</div>}
        <div className="summary-text">
          {card.hard_text && <div><div className="label hard">困難點{card.hard_tags?.length ? '・' + card.hard_tags.join('、') : ''}</div><p className="clamp">{card.hard_text}</p></div>}
          {card.good_text && <div><div className="label good">做得好</div><p className="clamp">{card.good_text}</p></div>}
        </div>
      </div>
      <div className="card-foot">
        <span className="muted">{mine.length ? `${mine.length} 則留言` : who === 'partner' ? '還沒有留言，給他打個氣吧' : '還沒有留言'}</span>
        <span className="foot-link">{unseen > 0 && <i className="dot" aria-label="有新留言" />}留言<Icon name="next" size={14} stroke={2} /></span>
      </div>
    </section>
  )
}

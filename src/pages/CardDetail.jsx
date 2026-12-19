import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useLive } from '../lib/live'
import { useApp } from '../lib/app'
import { short, timeOf } from '../lib/dates'
import { Avatar, Icon, Photo, TopBar } from '../components/ui'
import { REACTIONS, tagLabel } from '../lib/moods'
import { notifyPartner } from '../lib/push'

export default function CardDetail() {
  const { id } = useParams()
  const { user, partner } = useApp()
  const nav = useNavigate()
  const [card, setCard] = useState(null)
  const [comments, setComments] = useState([])
  const [reactions, setReactions] = useState([])
  const [text, setText] = useState('')
  const [zoom, setZoom] = useState(null)  // 放大第幾張
  const [current, setCurrent] = useState(0)
  const [missing, setMissing] = useState(false)

  const load = useCallback(async () => {
    const [{ data: c }, { data: cm }, { data: r }] = await Promise.all([
      supabase.from('cards').select('*').eq('id', id).maybeSingle(),
      supabase.from('comments').select('*').eq('card_id', id).order('created_at'),
      supabase.from('reactions').select('*').eq('card_id', id),
    ])
    if (!c) setMissing(true)
    setCard(c)
    setComments(cm ?? [])
    setReactions(r ?? [])
    localStorage.setItem('seen:' + id, String(Date.now()))
  }, [id])

  useEffect(() => { load() }, [load])
  useLive([
    { table: 'comments', filter: `card_id=eq.${id}` },
    { table: 'reactions', filter: `card_id=eq.${id}` },
    { table: 'cards', filter: `id=eq.${id}` },
  ], load, [id, load])

  async function send(e) {
    e.preventDefault()
    const body = text.trim()
    if (!body) return
    setText('')
    const { error } = await supabase.from('comments').insert({ card_id: id, body })
    if (!error) notifyPartner('comment', { card_id: id })
    load()
  }

  async function react(kind) {
    const mine = reactions.find((r) => r.kind === kind && r.user_id === user.id)
    if (mine) await supabase.from('reactions').delete().match({ card_id: id, user_id: user.id, kind })
    else {
      const { error } = await supabase.from('reactions').insert({ card_id: id, kind })
      if (!error) notifyPartner('reaction', { card_id: id, reaction: kind })
    }
    load()
  }

  const backHome = () => (window.history.state?.idx > 0 ? nav(-1) : nav('/', { replace: true }))
  if (missing) return <div className="screen"><TopBar title="小卡" back={backHome} /><div className="empty">找不到這張小卡</div></div>
  if (!card) return <div className="screen"><TopBar title="小卡" back={backHome} /><div className="empty">載入中…</div></div>

  // 返回：從首頁點進來就回上一頁（停在原本那天）；從通知直接打開的話，回到這張卡那天的首頁
  const goBack = () => (window.history.state?.idx > 0 ? nav(-1) : nav(`/?day=${card.day}`, { replace: true }))
  const isMine = card.user_id === user.id
  const owner = isMine ? '我' : partner?.display_name ?? '夥伴'
  const nameOf = (uid) => (uid === user.id ? '我' : partner?.display_name ?? '夥伴')

  return (
    <div className="screen">
      <TopBar title={`${isMine ? '我' : owner}的小卡・${short(card.day)}`} back={goBack} />
      <main className="scroll pad stack">
        {card.photo_paths?.length > 0 && (
          <div className="stack-sm">
            <div className="gallery" onScroll={(e) => setCurrent(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
              {card.photo_paths.map((p, i) => (
                <Photo key={p} path={p} alt={`筆記照片 ${i + 1}`} className="hero" onClick={() => setZoom(i)} />
              ))}
            </div>
            {card.photo_paths.length > 1 && (
              <div className="dots" aria-label={`第 ${current + 1} 張，共 ${card.photo_paths.length} 張`}>
                {card.photo_paths.map((p, i) => <i key={p} className={i === current ? 'on' : ''} />)}
              </div>
            )}
          </div>
        )}
        <div className="card stack-sm">
          {card.subjects?.length > 0 && <div className="chips static">{card.subjects.map((s) => <span key={s} className="pill orange">{s}</span>)}</div>}
          {card.hard_text && <div><div className="label hard">困難點{card.hard_tags?.length ? '・' + card.hard_tags.map(tagLabel).join('、') : ''}</div><p>{card.hard_text}</p></div>}
          {card.good_text && <div><div className="label good">做得好</div><p>{card.good_text}</p></div>}
        </div>

        <div className="chips">
          {REACTIONS.map(({ kind, emoji, text }) => {
            const count = reactions.filter((r) => r.kind === kind).length
            const on = reactions.some((r) => r.kind === kind && r.user_id === user.id)
            return (
              <button key={kind} className={'react-btn' + (on ? ' on' : '')} aria-pressed={on} onClick={() => react(kind)}>
                <span className="react-emoji" aria-hidden="true">{emoji}</span>{text}{count ? <b>{count}</b> : null}
              </button>
            )
          })}
        </div>

        <div className="stack-sm">
          {comments.length === 0 && <p className="muted small">還沒有留言</p>}
          {comments.map((c) => (
            <div key={c.id} className="comment">
              <Avatar partner={c.user_id !== user.id} name={nameOf(c.user_id)} />
              <div className="bubble">{c.body}<div className="muted tiny">{timeOf(c.created_at)}</div></div>
            </div>
          ))}
        </div>
      </main>
      <form className="composer" onSubmit={send}>
        <label htmlFor="msg" className="sr-only">留言</label>
        <input id="msg" placeholder="留下心情或想說的話…" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} />
        <button className="icon-btn primary" aria-label="送出"><Icon name="send" size={20} stroke={2} /></button>
      </form>
      {zoom !== null && (
        <div className="lightbox" onClick={() => setZoom(null)} role="dialog" aria-label="放大照片">
          <Photo path={card.photo_paths[zoom]} className="zoomed" />
          {card.photo_paths.length > 1 && (
            <div className="lightbox-nav" onClick={(e) => e.stopPropagation()}>
              <button className="icon-btn" aria-label="上一張" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}><Icon name="back" /></button>
              <span>{zoom + 1} / {card.photo_paths.length}</span>
              <button className="icon-btn" aria-label="下一張" disabled={zoom === card.photo_paths.length - 1} onClick={() => setZoom(zoom + 1)}><Icon name="next" /></button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

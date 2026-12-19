import { useEffect, useState } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { signedUrl } from '../lib/supabase'
import { useApp } from '../lib/app'

const paths = {
  ai: <><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></>,
  home: <><path d="M3 11l9-7 9 7v9H3z" /><path d="M9 20v-6h6v6" /></>,
  review: <><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4M9 15l2 2 4-4" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" /></>,
  camera: <><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
  gallery: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 16l5-5 4 4 3-3 6 6" /></>,
  back: <path d="M15 18l-6-6 6-6" />,
  next: <path d="M9 18l6-6-6-6" />,
  send: <path d="M5 12h14M13 6l6 6-6 6" />,
  lock: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 018 0v4" /></>,
  history: <><path d="M3 12a9 9 0 103-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  star: <path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z" />,
}

export function Icon({ name, size = 22, stroke = 1.8 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  )
}

export function TabBar() {
  const tabs = [
    ['/ai', 'ai', '問 AI'],
    ['/', 'home', '首頁'],
    ['/review', 'review', '週回顧'],
    ['/settings', 'settings', '設定'],
  ]
  return (
    <nav className="tabbar">
      {tabs.map(([to, icon, text]) => (
        <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => 'tab' + (isActive ? ' active' : '')}>
          <Icon name={icon} />
          {text}
        </NavLink>
      ))}
    </nav>
  )
}

// 頭像字：去掉括號裡的字；中文名取最後一個字（阿哲→哲），英文名取第一個字母（Midori→M）
export function initialOf(name) {
  const clean = (name || '').replace(/[（(][^）)]*[）)]/g, '').trim()
  const cjk = clean.match(/[\u3400-\u9fff]/g)
  if (cjk) return cjk[cjk.length - 1]
  return clean.charAt(0).toUpperCase() || '友'
}

// 有設頭像照片就顯示照片，沒有就顯示字
export function Avatar({ name, partner, size }) {
  const { profile, partner: p } = useApp()
  const person = partner ? p : profile
  const path = person?.avatar_path
  const [src, setSrc] = useState(null)
  useEffect(() => {
    let alive = true
    setSrc(null)
    if (path) signedUrl('avatars', path).then((u) => alive && setSrc(u))
    return () => { alive = false }
  }, [path])
  const style = size ? { width: size, height: size, borderRadius: size / 2, fontSize: size * 0.42 } : undefined
  return (
    <span className={'avatar ' + (partner ? 'partner' : 'me')} style={style}>
      {src ? <img src={src} alt="" /> : partner ? initialOf(name ?? person?.display_name) : '我'}
    </span>
  )
}

export function TopBar({ title, back, right }) {
  const nav = useNavigate()
  return (
    <header className="topbar">
      {back !== false ? (
        <button className="icon-btn" aria-label="返回" onClick={() => (typeof back === 'function' ? back() : typeof back === 'string' ? nav(back) : nav(-1))}>
          <Icon name="back" />
        </button>
      ) : <span style={{ width: 44 }} />}
      <h1>{title}</h1>
      <div className="topbar-right">{right}</div>
    </header>
  )
}

// 私人照片（用簽名網址）
export function Photo({ bucket = 'cards', path, alt = '筆記照片', className = '', onClick }) {
  const [src, setSrc] = useState(null)
  useEffect(() => {
    let alive = true
    setSrc(null)
    signedUrl(bucket, path).then((u) => alive && setSrc(u))
    return () => { alive = false }
  }, [bucket, path])
  if (!path) return null
  return src
    ? <img src={src} alt={alt} className={'photo ' + className} onClick={onClick} />
    : <div className={'photo placeholder ' + className}>載入中…</div>
}

export function Chips({ options, value, onChange, multi = true, tone = 'blue' }) {
  const toggle = (opt) => {
    if (multi) onChange(value.includes(opt) ? value.filter((v) => v !== opt) : [...value, opt])
    else onChange(opt)
  }
  return (
    <div className="chips">
      {options.map((opt) => {
        const [val, text] = Array.isArray(opt) ? opt : [opt, opt]
        const on = multi ? value.includes(val) : value === val
        return (
          <button type="button" key={val} className={`chip ${tone}${on ? ' on' : ''}`} aria-pressed={on}
            onClick={() => toggle(val)}>
            {text}
          </button>
        )
      })}
    </div>
  )
}

export function Segmented({ options, value, onChange }) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map(([val, text]) => (
        <button type="button" key={val} role="radio" aria-checked={value === val}
          className={value === val ? 'on' : ''} onClick={() => onChange(val)}>
          {text}
        </button>
      ))}
    </div>
  )
}

export function Toast({ message, onDone }) {
  useEffect(() => {
    if (!message) return
    const t = setTimeout(onDone, Math.min(8000, Math.max(2600, message.length * 120)))   // 字多就顯示久一點
    return () => clearTimeout(t)
  }, [message, onDone])
  if (!message) return null
  return <div className="toast" role="status">{message}</div>
}

export function Empty({ children }) {
  return <div className="empty">{children}</div>
}

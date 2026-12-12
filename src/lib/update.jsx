import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'

/* global __APP_VERSION__ */
export const APP_VERSION = __APP_VERSION__

const CHECK_EVERY = 5 * 60 * 1000  // 開著的時候每 5 分鐘檢查一次
// 這些頁面可能正在打字，不要自動重新載入，改成顯示「更新」按鈕
const TYPING_PAGES = ['/card/edit', '/review', '/ai', '/settings/']

async function latestVersion() {
  try {
    const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!res.ok) return null
    return (await res.json()).version
  } catch {
    return null
  }
}

// 換成新版：網址加上版本參數，避免手機拿到快取的舊首頁
export function applyUpdate(version) {
  navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {})
  const url = new URL(window.location.href)
  url.searchParams.set('v', version || Date.now())
  window.location.replace(url.toString())
}

export function UpdateBanner() {
  const location = useLocation()
  const [pending, setPending] = useState(null)
  const pathRef = useRef(location.pathname)
  pathRef.current = location.pathname

  useEffect(() => {
    if (APP_VERSION.startsWith('dev-')) return // 本機開發不檢查
    let alive = true

    async function check(fromBackground) {
      const v = await latestVersion()
      if (!alive || !v || v === APP_VERSION) return
      const typing = TYPING_PAGES.some((p) => pathRef.current.startsWith(p))
      // 從背景回到前景、而且不在打字的頁面 → 直接換新版；否則先顯示按鈕
      if (fromBackground && !typing) applyUpdate(v)
      else setPending(v)
    }

    const onVisible = () => { if (document.visibilityState === 'visible') check(true) }
    check(true)
    const timer = setInterval(() => check(false), CHECK_EVERY)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  if (!pending) return null
  return (
    <div className="update-banner" role="status">
      <span>✨ 有新版本</span>
      <button className="btn light small" onClick={() => applyUpdate(pending)}>立即更新</button>
    </div>
  )
}

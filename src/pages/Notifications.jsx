import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useApp } from '../lib/app'
import { currentSubscription, disablePush, enablePush, isIOS, isStandalone, pushSupported, sendTest } from '../lib/push'
import { Toast, TopBar } from '../components/ui'
import { SUNDAY_OFF_KEY } from '../lib/popups'

const TOGGLES = [
  ['notify_poke', '👉 被戳的時候'],
  ['notify_comment', '💬 夥伴留言'],
  ['notify_reaction', '💪 收到心情'],
  ['notify_daily', '⏰ 每晚提醒上傳（還沒傳才提醒）'],
  ['notify_weekly', '📅 週日提醒寫週回顧、週一公布飲料賭約'],
]
const HOURS = Array.from({ length: 24 }, (_, h) => h)

export default function Notifications() {
  const { user, profile, refresh } = useApp()
  const [subscribed, setSubscribed] = useState(null)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState('')
  const [prefs, setPrefs] = useState(() => Object.fromEntries([...TOGGLES.map(([k]) => [k, profile?.[k] ?? true]), ['remind_hour', profile?.remind_hour ?? 22]]))

  useEffect(() => { currentSubscription().then((s) => setSubscribed(Boolean(s))) }, [])
  const [sundayCard, setSundayCard] = useState(() => localStorage.getItem(SUNDAY_OFF_KEY) !== '1')

  const needsHomeScreen = isIOS() && !isStandalone()
  const supported = pushSupported()
  const denied = supported && Notification.permission === 'denied'

  async function turnOn() {
    setBusy(true)
    try {
      await enablePush()
      setSubscribed(true)
      const sent = await sendTest()
      setToast(sent ? '開啟成功！應該收到一則測試通知了' : '已開啟，但測試通知沒送出，稍後再試')
    } catch (e) {
      setToast(e.message)
    }
    setBusy(false)
  }
  async function turnOff() {
    setBusy(true)
    await disablePush()
    setSubscribed(false)
    setBusy(false)
    setToast('這支手機不會再收到通知')
  }
  async function test() {
    try { const n = await sendTest(); setToast(n ? '已送出測試通知' : '沒有可以送的裝置，先開啟通知') } catch (e) { setToast(e.message) }
  }
  async function savePref(k, v) {
    const next = { ...prefs, [k]: v }
    setPrefs(next)
    const { error } = await supabase.from('profiles').update({ [k]: v }).eq('id', user.id)
    if (error) setToast('儲存失敗：' + error.message)
    else refresh()
  }

  return (
    <div className="screen">
      <TopBar title="通知" />
      <main className="scroll pad stack">
        <section className="card stack-sm">
          <b>這支手機的通知</b>
          {!supported && !needsHomeScreen && <p className="muted small">這個瀏覽器不支援通知。iPhone 請用 Safari，Android 請用 Chrome。</p>}
          {needsHomeScreen && (
            <div className="note">
              iPhone 要先把網站加到主畫面才能收通知：<br />
              1. 用 Safari 打開這個網站<br />
              2. 點下方的「分享」按鈕 → 「加入主畫面」<br />
              3. 從主畫面的圖示打開，再回到這頁按「開啟通知」
            </div>
          )}
          {denied && <p className="note error">你之前拒絕了通知。要到手機的「設定 → 通知 → 讀書夥伴」（Android 是瀏覽器的網站設定）重新允許。</p>}
          {supported && !needsHomeScreen && !denied && (
            subscribed
              ? <div className="row gap"><span className="pill blue">✅ 已開啟</span><span className="grow" />
                  <button className="btn outline small" onClick={test}>傳測試通知</button>
                  <button className="btn link small danger" disabled={busy} onClick={turnOff}>關閉</button></div>
              : <button className="btn primary block" disabled={busy || subscribed === null} onClick={turnOn}>{busy ? '設定中…' : '🔔 開啟通知'}</button>
          )}
          <p className="muted small">每支手機、每個瀏覽器要各自開一次。</p>
        </section>

        <section className="card list">
          {TOGGLES.map(([k, text]) => (
            <label key={k} className="list-row">
              <span className="grow">{text}</span>
              <input type="checkbox" className="switch" checked={!!prefs[k]} onChange={(e) => savePref(k, e.target.checked)} />
            </label>
          ))}
          <label className="list-row">
            <span className="grow">每晚提醒時間</span>
            <select value={prefs.remind_hour} disabled={!prefs.notify_daily} style={{ width: 'auto' }}
              onChange={(e) => savePref('remind_hour', Number(e.target.value))}>
              {HOURS.map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
            </select>
          </label>
        </section>
        <section className="card list">
          <label className="list-row">
            <span className="grow">📅 週日打開時跳出週回顧提醒小卡<br /><span className="muted small">只影響這支手機</span></span>
            <input type="checkbox" className="switch" checked={sundayCard}
              onChange={(e) => { setSundayCard(e.target.checked); if (e.target.checked) localStorage.removeItem(SUNDAY_OFF_KEY); else localStorage.setItem(SUNDAY_OFF_KEY, '1') }} />
          </label>
        </section>
      </main>
      <Toast message={toast} onDone={() => setToast('')} />
    </div>
  )
}

import { supabase } from './supabase'

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true

export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return null
  try {
    return await navigator.serviceWorker.register('./sw.js')
  } catch (e) {
    console.warn('service worker 註冊失敗', e)
    return null
  }
}

function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)))
}

async function errorText(error) {
  try { return (await error.context.json()).error ?? error.message } catch { return error.message }
}

// 目前這支手機是否已經開啟通知
export async function currentSubscription() {
  if (!pushSupported()) return null
  const reg = await navigator.serviceWorker.getRegistration()
  return reg ? await reg.pushManager.getSubscription() : null
}

export async function enablePush() {
  if (!pushSupported()) throw new Error('這個瀏覽器不支援通知')
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('沒有允許通知。要到手機的「設定 → 通知」裡打開')

  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await registerServiceWorker())
  if (!reg) throw new Error('背景程式註冊失敗，請重新整理再試一次')
  await navigator.serviceWorker.ready

  const { data, error } = await supabase.functions.invoke('send-push', { body: { type: 'vapid' } })
  if (error) throw new Error(await errorText(error))

  let sub = await reg.pushManager.getSubscription()
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(data.publicKey) })
  }
  const j = sub.toJSON()
  const { error: saveErr } = await supabase.rpc('save_push_subscription', {
    p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_ua: navigator.userAgent,
  })
  if (saveErr) throw new Error(saveErr.message)
  return sub
}

export async function disablePush() {
  const sub = await currentSubscription()
  if (!sub) return
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
  await sub.unsubscribe()
}

// 通知夥伴（失敗也不影響原本的動作）
export function notifyPartner(kind, extra = {}) {
  supabase.functions.invoke('send-push', { body: { type: 'event', kind, ...extra } }).catch(() => {})
}

export async function sendTest() {
  const { data, error } = await supabase.functions.invoke('send-push', { body: { type: 'event', kind: 'test' } })
  if (error) throw new Error(await errorText(error))
  return data.sent
}

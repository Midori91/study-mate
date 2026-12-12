import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const configured = Boolean(url && anonKey)

// 從「忘記密碼」信件點進來時，網址會帶 type=recovery
export const isRecoveryLink = /type=recovery/.test(window.location.hash)

export const supabase = configured
  ? createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } })
  : null

// 私人照片用短期簽名網址顯示，避免照片公開在網路上
const urlCache = new Map()
export async function signedUrl(bucket, path) {
  if (!path) return null
  const key = bucket + '/' + path
  const hit = urlCache.get(key)
  if (hit && hit.exp > Date.now()) return hit.url
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 3600)
  if (error) return null
  urlCache.set(key, { url: data.signedUrl, exp: Date.now() + 50 * 60 * 1000 })
  return data.signedUrl
}
export function forgetUrl(bucket, path) {
  urlCache.delete(bucket + '/' + path)
}

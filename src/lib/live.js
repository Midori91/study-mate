import { useEffect, useRef } from 'react'
import { supabase } from './supabase'

let channelSeq = 0

// 監聽資料表的變動：有新增、修改、刪除就呼叫 onChange（短時間內多筆變動只呼叫一次）
// 也會在 App 從背景回到前景時呼叫一次，補上手機休眠期間漏掉的更新
// tables: ['cards', { table: 'comments', filter: 'card_id=eq.xxx' }]
export function useLive(tables, onChange, deps = []) {
  const cb = useRef(onChange)
  cb.current = onChange

  useEffect(() => {
    let timer
    const fire = () => {
      clearTimeout(timer)
      timer = setTimeout(() => cb.current?.(), 300)
    }

    const channel = supabase.channel(`live-${++channelSeq}`)
    for (const t of tables) {
      const spec = typeof t === 'string' ? { table: t } : t
      channel.on('postgres_changes', { event: '*', schema: 'public', table: spec.table, ...(spec.filter ? { filter: spec.filter } : {}) }, fire)
    }
    channel.subscribe()

    const onVisible = () => { if (document.visibilityState === 'visible') fire() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', fire)

    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', fire)
      supabase.removeChannel(channel)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}

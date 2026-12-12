import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { supabase } from './supabase'

// 全站共用：登入者、個人資料、夥伴
const AppContext = createContext(null)

export function AppProvider({ session, children }) {
  const user = session.user
  const [profile, setProfile] = useState(null)
  const [pair, setPair] = useState(null)
  const [partner, setPartner] = useState(null)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    const [{ data: me }, { data: pairs }] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', user.id).maybeSingle(),
      supabase.from('pairs').select('*').limit(1),
    ])
    setProfile(me)
    const p = pairs?.[0] ?? null
    setPair(p)
    const partnerId = p ? (p.user_a === user.id ? p.user_b : p.user_a) : null
    if (partnerId) {
      const { data: other } = await supabase.from('profiles').select('*').eq('id', partnerId).maybeSingle()
      setPartner(other)
    } else {
      setPartner(null)
    }
    setLoading(false)
  }, [user.id])

  useEffect(() => {
    refresh()
  }, [refresh])

  return (
    <AppContext.Provider value={{ user, profile, pair, partner, loading, refresh }}>
      {children}
    </AppContext.Provider>
  )
}

export function useApp() {
  return useContext(AppContext)
}

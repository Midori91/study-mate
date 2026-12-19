import { useEffect, useState } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { configured, isRecoveryLink, supabase } from './lib/supabase'
import { AppProvider, useApp } from './lib/app'
import Login from './pages/Login'
import Home from './pages/Home'
import CardEditor from './pages/CardEditor'
import CardDetail from './pages/CardDetail'
import Review from './pages/Review'
import AI from './pages/AI'
import Settings from './pages/Settings'
import GoalEdit from './pages/GoalEdit'
import BetEdit from './pages/BetEdit'
import ProfileEdit from './pages/ProfileEdit'
import Partner from './pages/Partner'
import Notifications from './pages/Notifications'
import { UpdateBanner } from './lib/update'
import ChangePassword from './pages/ChangePassword'
import Leave from './pages/Leave'
import { DevBanner } from './lib/dev'
import { WeeklyPopups } from './lib/popups'

export default function App() {
  const [session, setSession] = useState(undefined)
  const [recovery, setRecovery] = useState(isRecoveryLink)

  useEffect(() => {
    if (!configured) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      setSession(s)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  if (!configured) {
    return (
      <div className="screen center pad">
        <h1>還沒設定 Supabase</h1>
        <p className="muted">請設定 VITE_SUPABASE_URL 和 VITE_SUPABASE_ANON_KEY，詳見 README。</p>
      </div>
    )
  }
  if (session === undefined) return <div className="screen center muted">載入中…</div>
  if (!session) return <Login />

  return (
    <AppProvider session={session}>
      <HashRouter>
        <UpdateBanner />
        <DevBanner />
        <Gate>
          {!recovery && <WeeklyPopups />}
          {recovery ? (
            <ChangePassword recovery onDone={() => { setRecovery(false); window.location.hash = '#/' }} />
          ) : (
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/card/edit" element={<CardEditor />} />
            <Route path="/card/:id" element={<CardDetail />} />
            <Route path="/review" element={<Review />} />
            <Route path="/ai" element={<AI />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/settings/goal/:id" element={<GoalEdit />} />
            <Route path="/settings/bet" element={<BetEdit />} />
            <Route path="/settings/profile" element={<ProfileEdit />} />
            <Route path="/settings/partner" element={<Partner />} />
            <Route path="/settings/notifications" element={<Notifications />} />
            <Route path="/settings/password" element={<ChangePassword />} />
            <Route path="/settings/leave" element={<Leave />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          )}
        </Gate>
      </HashRouter>
    </AppProvider>
  )
}

function Gate({ children }) {
  const { loading } = useApp()
  if (loading) return <div className="screen center muted">載入中…</div>
  return children
}

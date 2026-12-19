import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useApp } from '../lib/app'
import { DOW_SHORT } from '../lib/dates'
import { Icon, TabBar } from '../components/ui'
import { APP_VERSION } from '../lib/update'
import { DevPinSheet, devMode } from '../lib/dev'

export const PERIOD = { daily: '每日', weekly: '每週', monthly: '每月' }

export function weekdayText(days) {
  const s = [...days].sort().join(',')
  if (s === '1,2,3,4,5,6,7') return '每天'
  if (s === '1,2,3,4,5') return '平日'
  if (s === '6,7') return '週末'
  return '週' + [...days].sort().map((d) => DOW_SHORT[d]).join('、')
}

export default function Settings() {
  const { user, profile, partner, pair } = useApp()
  const [goals, setGoals] = useState([])
  const [bet, setBet] = useState(null)
  const [pinOpen, setPinOpen] = useState(false)
  // 連點版本號 5 次打開開發人員模式
  const taps = useRef([])
  const tapVersion = () => {
    if (devMode()) return
    const now = Date.now()
    taps.current = [...taps.current.filter((t) => now - t < 2000), now]
    if (taps.current.length >= 5) { taps.current = []; setPinOpen(true) }
  }

  useEffect(() => {
    supabase.from('goals').select('*').eq('user_id', user.id).eq('archived', false).order('created_at')
      .then(({ data }) => setGoals(data ?? []))
    if (pair) supabase.from('bet_settings').select('*').eq('pair_id', pair.id).maybeSingle().then(({ data }) => setBet(data))
  }, [user.id, pair])

  const order = { daily: 0, weekly: 1, monthly: 2 }
  const sorted = [...goals].sort((a, b) => order[a.period] - order[b.period])

  return (
    <div className="screen with-tabs">
      <header className="home-head"><h1>設定</h1></header>
      <main className="scroll pad stack">
        <section className="stack-sm">
          <div className="row between section-head">
            <h2>我的目標</h2>
            <Link to="/settings/goal/new" className="btn link small">＋ 新增目標</Link>
          </div>
          <div className="card list">
            {sorted.length === 0 && <p className="muted small">還沒有目標。可以設每日、每週、每月，而且可以設很多個。</p>}
            {sorted.map((g) => (
              <Link key={g.id} to={'/settings/goal/' + g.id} className="list-row">
                <span className={'period ' + g.period}>{PERIOD[g.period]}</span>
                <span className="grow">{g.title}{g.kind === 'count' ? ` ${g.target} ${g.unit ?? ''}` : ''}</span>
                <span className="muted small">{g.period === 'daily' ? weekdayText(g.weekdays) : ''}</span>
              </Link>
            ))}
          </div>
        </section>

        <section className="stack-sm">
          <h2 className="section-head">飲料賭約</h2>
          <Link to="/settings/bet" className="card list-row">
            <div className="grow">
              <div>{!pair || !partner ? '配對夥伴後才能開啟' : bet?.enabled
                ? `已開啟・${bet.basis === 'shares' ? '分享天數' : '目標達成率'}低於 ${bet.threshold}%` : '未開啟'}</div>
              <div className="muted small">{bet?.proposed ? '有待確認的新規則' : '每週日結算，輸的人請對方喝一杯'}</div>
            </div>
            <Icon name="next" size={16} stroke={2} />
          </Link>
        </section>

        <section className="stack-sm">
          <h2 className="section-head">其他</h2>
          <div className="card list">
            <Link to="/settings/profile" className="list-row"><span className="grow">個人資料、考試日期與科目</span>
              <span className="muted small">{profile?.exam_date ?? '未設定'}</span></Link>
            <Link to="/settings/leave" className="list-row"><span className="grow">🌴 請假</span>
              <span className="muted small">每月最多 3 天</span></Link>
            <Link to="/settings/notifications" className="list-row"><span className="grow">通知</span>
              <span className="muted small">{profile?.notify_daily === false ? '每晚提醒已關閉' : `每晚 ${String(profile?.remind_hour ?? 22).padStart(2, '0')}:00 提醒`}</span></Link>
            <Link to="/settings/partner" className="list-row"><span className="grow">讀書夥伴</span>
              <span className="muted small">{partner ? `${partner.display_name}・已連結` : '未配對'}</span></Link>
            <Link to="/settings/password" className="list-row"><span className="grow">修改密碼</span>
              <span className="muted small">›</span></Link>
            <button className="list-row text-left" onClick={() => supabase.auth.signOut()}><span className="grow danger">登出</span>
              <span className="muted small">{user.email}</span></button>
          </div>
        </section>
        <button type="button" className="version-tap muted tiny" onClick={tapVersion}>
          版本 {APP_VERSION}{devMode() ? '・🧪 開發人員模式' : ''}
        </button>
      </main>
      {pinOpen && <DevPinSheet onClose={() => setPinOpen(false)} />}
      <TabBar />
    </div>
  )
}

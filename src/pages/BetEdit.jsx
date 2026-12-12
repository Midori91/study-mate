import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useApp } from '../lib/app'
import { Segmented, Toast, TopBar } from '../components/ui'

export default function BetEdit() {
  const { user, pair, partner } = useApp()
  const [set, setSet] = useState(null)
  const [form, setForm] = useState({ enabled: false, basis: 'goals', threshold: 70 })
  const [toast, setToast] = useState('')

  const load = useCallback(async () => {
    if (!pair) return
    const { data } = await supabase.from('bet_settings').select('*').eq('pair_id', pair.id).maybeSingle()
    setSet(data)
    if (data) setForm({ enabled: data.enabled, basis: data.basis, threshold: data.threshold })
  }, [pair])
  useEffect(() => { load() }, [load])

  if (!pair || !partner) {
    return <div className="screen"><TopBar title="飲料賭約" /><div className="empty">要先在「設定 → 讀書夥伴」配對，才能開啟飲料賭約</div></div>
  }

  async function propose() {
    const { error } = await supabase.rpc('propose_bet', { p_enabled: form.enabled, p_basis: form.basis, p_threshold: Number(form.threshold) })
    setToast(error ? error.message : `已送出，等 ${partner.display_name} 同意後生效`)
    load()
  }
  async function answer(accept) {
    const { error } = await supabase.rpc('answer_bet', { p_accept: accept })
    setToast(error ? error.message : accept ? '新規則已生效' : '已拒絕')
    load()
  }

  const p = set?.proposed
  const describe = (r) => (r.enabled ? `${r.basis === 'shares' ? '分享天數' : '目標達成率'}低於 ${r.threshold}% 要請客` : '關閉賭約')

  return (
    <div className="screen">
      <TopBar title="飲料賭約" />
      <main className="scroll pad stack">
        <section className="card stack-sm">
          <b>目前規則</b>
          <p>{set ? describe(set) : '未開啟'}</p>
          <p className="muted small">每週日 23:59 自動結算。兩人都沒達標就互相抵銷。規則一週只能改一次，而且要對方同意才生效。</p>
        </section>

        {p && set.proposed_by !== user.id && (
          <section className="card stack-sm highlight">
            <b>{partner.display_name} 想改成：{describe(p)}</b>
            <div className="row gap">
              <button className="btn outline grow" onClick={() => answer(false)}>不同意</button>
              <button className="btn primary grow" onClick={() => answer(true)}>同意</button>
            </div>
          </section>
        )}
        {p && set.proposed_by === user.id && (
          <section className="card highlight"><b>等 {partner.display_name} 同意：{describe(p)}</b></section>
        )}

        <section className="card stack">
          <label className="row between">
            <span>開啟飲料賭約</span>
            <input type="checkbox" className="switch" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
          </label>
          <div className="field"><span className="q">依據</span>
            <Segmented options={[['goals', '目標達成率'], ['shares', '分享天數']]} value={form.basis} onChange={(v) => setForm({ ...form, basis: v })} />
          </div>
          <div className="field">
            <div className="row between"><span className="q">低於多少要請客</span><b className="big-num">{form.threshold}%</b></div>
            <input type="range" min="0" max="100" step="5" aria-label="門檻百分比" value={form.threshold}
              onChange={(e) => setForm({ ...form, threshold: Number(e.target.value) })} />
          </div>
          <button className="btn primary block" onClick={propose}>送出給 {partner.display_name} 確認</button>
        </section>
      </main>
      <Toast message={toast} onDone={() => setToast('')} />
    </div>
  )
}

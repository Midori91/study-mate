import { addDays } from './dates'

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]

// 連續上傳天數：今天還沒傳就從昨天開始算
export function streakOf(days, t) {
  const set = new Set(days)
  let d = set.has(t) ? t : addDays(t, -1)
  let n = 0
  while (set.has(d)) { n++; d = addDays(d, -1) }
  return n
}

const DAILY = [
  '今天也有前進，就是最好的進度。',
  '讀多讀少都算數，重要的是你今天有出現。',
  '把今天的努力存起來了，考場上的你會感謝現在的你。',
  '一天一小步，累積起來就是一大步。',
  '辛苦了！記得喝水、早點睡，明天繼續。',
  '有打卡的日子，都不會白費。',
  '你比昨天的自己，又多會了一點。',
]

// 依照今天勾的困難點，多給一句貼心的話
const BY_TAG = {
  心態: ['心情不好的日子還願意打開書，這比讀了幾頁更難得。', '會焦慮是因為你很在乎。今天先收好，明天再繼續。'],
  吸收: ['看不懂很正常，第二遍會比第一遍清楚很多。', '把卡住的地方圈起來，明天先從那裡開始。'],
  時間: ['時間少也有讀，比完全沒讀強太多了。', '忙碌的日子還擠得出時間，你真的很厲害。'],
  專注: ['分心的日子也撐下來了。明天試試 25 分鐘一段？', '專注力是練出來的，今天有在練就好。'],
}

const MILESTONES = { 3: '連續 3 天，習慣正在養成！', 7: '整整一週沒有中斷！', 14: '連續兩週，太穩了！', 21: '21 天，已經是你的習慣了！', 30: '連續一個月，真的了不起！', 50: '50 天！你就是自律本人。', 100: '100 天！！考試一定沒問題。' }

export function cardCheer({ streak = 1, hardTags = [] }) {
  const tag = hardTags.find((t) => BY_TAG[t])
  return {
    emoji: MILESTONES[streak] ? '🏆' : pick(['🌟', '💪', '🎉', '✨', '📚', '🌱']),
    title: streak >= 2 ? `連續 ${streak} 天 🔥` : '今天打卡成功！',
    body: MILESTONES[streak] ?? pick(DAILY),
    extra: tag ? pick(BY_TAG[tag]) : null,
  }
}

const WEEKLY = {
  up: { emoji: '📈', title: '這週進步了！', bodies: ['看得到自己的進步，就是最好的動力。下週照這個節奏走。', '這週的你比上週更厲害，記得獎勵一下自己。', '方法對了就會越來越順，繼續保持！'] },
  same: { emoji: '🧭', title: '穩住也是一種前進', bodies: ['能維持住節奏本身就不容易。下週只改一件小事就好。', '平穩的一週也很重要，沒有退步就是在累積。', '先求穩、再求快，你做得很好。'] },
  down: { emoji: '🌱', title: '願意回頭看，就是重新出發', bodies: ['有起有落很正常，誠實寫下來已經是很大的一步。', '這週辛苦了。下週先訂一個一定做得到的小目標。', '退步的週也是在幫你找出問題，下週會更好。'] },
}

export function weeklyCheer(trend) {
  const w = WEEKLY[trend] ?? WEEKLY.same
  return { emoji: w.emoji, title: w.title, body: pick(w.bodies), extra: '已經通知夥伴，等他也送出就能互相看到 👀' }
}

// 鼓勵卡片
export function CheerCard({ cheer, onClose }) {
  if (!cheer) return null
  return (
    <div className="cheer-backdrop" onClick={onClose} role="dialog" aria-label={cheer.title}>
      <div className="cheer-card" onClick={(e) => e.stopPropagation()}>
        <div className="cheer-burst" aria-hidden="true">
          {['✨', '🎉', '⭐', '💫', '🎊', '✨'].map((c, i) => <span key={i} style={{ '--i': i }}>{c}</span>)}
        </div>
        <div className="cheer-emoji" aria-hidden="true">{cheer.emoji}</div>
        <h2>{cheer.title}</h2>
        <p>{cheer.body}</p>
        {cheer.extra && <p className="cheer-extra">{cheer.extra}</p>}
        <button className="btn primary block" onClick={onClose}>收下 💪</button>
      </div>
    </div>
  )
}

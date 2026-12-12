// 所有日期都用台灣時間的 'YYYY-MM-DD' 字串處理；一週從週一開始

const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' })

export function today() {
  return fmt.format(new Date())
}

function toUTC(d) {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, day))
}
function fromUTC(dt) {
  return dt.toISOString().slice(0, 10)
}

export function addDays(d, n) {
  const dt = toUTC(d)
  dt.setUTCDate(dt.getUTCDate() + n)
  return fromUTC(dt)
}

// 1 = 週一 … 7 = 週日
export function isoDow(d) {
  const w = toUTC(d).getUTCDay()
  return w === 0 ? 7 : w
}

export function weekStart(d) {
  return addDays(d, 1 - isoDow(d))
}

export function daysBetween(a, b) {
  return Math.round((toUTC(b) - toUTC(a)) / 86400000)
}

const WEEK = ['', '週一', '週二', '週三', '週四', '週五', '週六', '週日']
export const DOW_SHORT = ['', '一', '二', '三', '四', '五', '六', '日']

export function label(d) {
  const [, m, day] = d.split('-').map(Number)
  return `${m} 月 ${day} 日 ${WEEK[isoDow(d)]}`
}
export function short(d) {
  const [, m, day] = d.split('-').map(Number)
  return `${m}/${day}`
}
export function timeOf(ts) {
  return new Date(ts).toLocaleTimeString('zh-TW', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false })
}

// 第幾週（ISO 週數）
export function weekNumber(d) {
  const dt = toUTC(addDays(d, 4 - isoDow(d)))
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1))
  return Math.ceil(((dt - yearStart) / 86400000 + 1) / 7)
}

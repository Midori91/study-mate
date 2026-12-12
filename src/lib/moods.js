// 快速心情（存進資料庫的值不要改，只改顯示）
export const REACTIONS = [
  { kind: 'cheer', emoji: '💪', text: '加油' },
  { kind: 'hug', emoji: '🫂', text: '抱抱' },
  { kind: 'wow', emoji: '🤩', text: '太強了' },
  { kind: 'together', emoji: '🔥', text: '一起撐' },
]
export const REACTION_EMOJI = Object.fromEntries(REACTIONS.map((r) => [r.kind, r.emoji]))

// 困難點分類
export const HARD_TAGS = ['心態', '吸收', '時間', '專注']
export const TAG_EMOJI = { 心態: '💭', 吸收: '📖', 時間: '⏰', 專注: '🎯' }
export const tagLabel = (t) => `${TAG_EMOJI[t] ?? ''} ${t}`.trim()

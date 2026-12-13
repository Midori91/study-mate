import { useEffect, useRef, useState } from 'react'

const BOX = 280   // 裁切框大小（畫面上的 px）
const OUT = 400   // 輸出的頭像大小
const MAX_ZOOM = 4

// 頭像裁切：圓形遮罩，拖曳移動、兩指或滑桿縮放
export default function AvatarCropper({ file, onCancel, onDone }) {
  const [img, setImg] = useState(null)          // { url, w, h, bitmap }
  const [zoom, setZoom] = useState(1)
  const [pos, setPos] = useState({ x: 0, y: 0 }) // 圖片左上角相對裁切框的位置
  const [busy, setBusy] = useState(false)
  const pointers = useRef(new Map())
  const gesture = useRef(null)

  useEffect(() => {
    let url
    let alive = true
    ;(async () => {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null)
      url = URL.createObjectURL(file)
      const el = new Image()
      el.src = url
      await el.decode()
      if (!alive) return
      const w = bitmap?.width ?? el.naturalWidth
      const h = bitmap?.height ?? el.naturalHeight
      const base = Math.max(BOX / w, BOX / h)
      setImg({ url, w, h, bitmap, el, base })
      setPos({ x: (BOX - w * base) / 2, y: (BOX - h * base) / 2 })   // 一開始置中
    })()
    return () => { alive = false; if (url) URL.revokeObjectURL(url) }
  }, [file])

  if (!img) return <div className="cropper-backdrop"><div className="cropper"><p className="muted center">讀取照片中…</p></div></div>

  const scale = img.base * zoom
  // 不讓圖片露出裁切框外的空白
  const clamp = (p, s = scale) => ({
    x: Math.min(0, Math.max(BOX - img.w * s, p.x)),
    y: Math.min(0, Math.max(BOX - img.h * s, p.y)),
  })
  // 以裁切框中心為準縮放
  const zoomTo = (z, center = { x: BOX / 2, y: BOX / 2 }, from = { pos, scale }) => {
    const nz = Math.min(MAX_ZOOM, Math.max(1, z))
    const ns = img.base * nz
    const px = (center.x - from.pos.x) / from.scale
    const py = (center.y - from.pos.y) / from.scale
    setZoom(nz)
    setPos(clamp({ x: center.x - px * ns, y: center.y - py * ns }, ns))
  }

  const local = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  function down(e) {
    e.currentTarget.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, local(e))
    startGesture()
  }
  function startGesture() {
    const pts = [...pointers.current.values()]
    if (pts.length === 1) gesture.current = { type: 'pan', start: pts[0], pos }
    if (pts.length === 2) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 }
      gesture.current = { type: 'pinch', dist, mid, zoom, pos, scale }
    }
  }
  function move(e) {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, local(e))
    const g = gesture.current
    const pts = [...pointers.current.values()]
    if (g?.type === 'pan' && pts.length === 1) {
      setPos(clamp({ x: g.pos.x + pts[0].x - g.start.x, y: g.pos.y + pts[0].y - g.start.y }))
    } else if (g?.type === 'pinch' && pts.length === 2) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
      zoomTo(g.zoom * (dist / g.dist), g.mid, { pos: g.pos, scale: g.scale })
    }
  }
  function up(e) {
    pointers.current.delete(e.pointerId)
    startGesture()
  }
  function wheel(e) {
    e.preventDefault()
    zoomTo(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08), local(e))
  }

  async function confirm() {
    setBusy(true)
    const canvas = document.createElement('canvas')
    canvas.width = OUT
    canvas.height = OUT
    const sx = -pos.x / scale, sy = -pos.y / scale, side = BOX / scale
    canvas.getContext('2d').drawImage(img.bitmap ?? img.el, sx, sy, side, side, 0, 0, OUT, OUT)
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.88))
    onDone(blob)
  }

  return (
    <div className="cropper-backdrop">
      <div className="cropper" role="dialog" aria-label="調整頭像">
        <h2>調整頭像</h2>
        <p className="muted small">拖曳移動，兩指或下方滑桿縮放，圓圈內就是頭像</p>
        <div className="crop-box" style={{ width: BOX, height: BOX }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onWheel={wheel}>
          <img src={img.url} alt="" draggable={false}
            style={{ width: img.w * scale, height: img.h * scale, transform: `translate(${pos.x}px, ${pos.y}px)` }} />
          <div className="crop-mask" aria-hidden="true" />
        </div>
        <label className="crop-zoom">
          <span aria-hidden="true">－</span>
          <input type="range" min="1" max={MAX_ZOOM} step="0.01" value={zoom} aria-label="縮放"
            onChange={(e) => zoomTo(Number(e.target.value))} />
          <span aria-hidden="true">＋</span>
        </label>
        <div className="row gap">
          <button type="button" className="btn outline grow" disabled={busy} onClick={onCancel}>取消</button>
          <button type="button" className="btn primary grow" disabled={busy} onClick={confirm}>{busy ? '處理中…' : '使用這張'}</button>
        </div>
      </div>
    </div>
  )
}

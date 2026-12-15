'use client'
import { useEffect, useRef, useState } from 'react'
import { MAX_CHARS } from '@/lib/image'

const COLORS = ['#3b2a47', '#ff4f9a', '#ff8a3d', '#ffd23f', '#2ecfa0', '#2f8bff', '#8a5cf6', '#8b5a2b']
const SIZES = [4, 10, 20]
const W = 480, H = 360

export default function DrawPad({ onClose, onSend }: { onClose: () => void; onSend: (dataUrl: string) => Promise<void> }) {
  const cv = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const last = useRef<{ x: number; y: number } | null>(null)
  const undo = useRef<ImageData[]>([])
  const [color, setColor] = useState(COLORS[0])
  const [size, setSize] = useState(SIZES[1])
  const [eraser, setEraser] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    const ctx = cv.current!.getContext('2d')!
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H)
  }, [])

  const pos = (e: React.PointerEvent) => {
    const r = cv.current!.getBoundingClientRect()
    return { x: ((e.clientX - r.left) * W) / r.width, y: ((e.clientY - r.top) * H) / r.height }
  }
  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    e.preventDefault()
    cv.current!.setPointerCapture(e.pointerId)
    const ctx = cv.current!.getContext('2d')!
    undo.current.push(ctx.getImageData(0, 0, W, H)); if (undo.current.length > 15) undo.current.shift()
    drawing.current = true; last.current = pos(e)
    stroke(last.current, last.current)
    setDirty(true)
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current || !last.current) return
    const p = pos(e); stroke(last.current, p); last.current = p
  }
  function up() { drawing.current = false; last.current = null }
  function stroke(a: { x: number; y: number }, b: { x: number; y: number }) {
    const ctx = cv.current!.getContext('2d')!
    ctx.strokeStyle = eraser ? '#fff' : color; ctx.lineWidth = eraser ? size * 1.8 : size
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke()
  }
  function undoLast() {
    const prev = undo.current.pop()
    if (prev) cv.current!.getContext('2d')!.putImageData(prev, 0, 0)
    if (undo.current.length === 0) setDirty(false)
  }
  function clearAll() {
    const ctx = cv.current!.getContext('2d')!
    undo.current.push(ctx.getImageData(0, 0, W, H))
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); setDirty(false)
  }
  async function send() {
    setBusy(true); setErr('')
    try {
      let url = ''
      for (const q of [0.88, 0.75, 0.6, 0.45]) { url = cv.current!.toDataURL('image/jpeg', q); if (url.length <= MAX_CHARS) break }
      await onSend(url)
      onClose()
    } catch { setErr('그림을 보낼 수 없어요. 잠시 뒤에 다시 해 볼까요?') } finally { setBusy(false) }
  }

  return (
    <div className="overlay" role="dialog" aria-label="그림 그리기">
      <div className="drawpad">
        <div className="drawpad-title">🎨 그림을 그려서 보내요</div>
        <div className="draw-body">
        <canvas ref={cv} width={W} height={H} className="draw-canvas"
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
        <div className="draw-tools">
        <div className="palette">
          {COLORS.map((c) => (
            <button key={c} aria-label={`색 ${c}`} className={'swatch' + (!eraser && color === c ? ' on' : '')}
              style={{ background: c }} onClick={() => { setColor(c); setEraser(false) }} />
          ))}
        </div>
        <div className="row tools-row" style={{ justifyContent: 'center' }}>
          {SIZES.map((s) => (
            <button key={s} className={'size' + (size === s ? ' on' : '')} aria-label={`굵기 ${s}`} onClick={() => setSize(s)}>
              <i style={{ width: s + 4, height: s + 4 }} />
            </button>
          ))}
          <button className={eraser ? 'primary' : ''} onClick={() => setEraser((v) => !v)}>🧽 지우개</button>
          <button onClick={undoLast}>↩️ 되돌리기</button>
          <button onClick={clearAll}>🗑 모두 지우기</button>
        </div>
        {err && <div className="err">{err}</div>}
        <div className="row send-row" style={{ justifyContent: 'center', marginTop: 12 }}>
          <button onClick={onClose}>취소</button>
          <button className="primary" disabled={!dirty || busy} onClick={send}>보내기</button>
        </div>
        </div>
        </div>
      </div>
    </div>
  )
}

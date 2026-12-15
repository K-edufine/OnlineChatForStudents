'use client'
import { useEffect, useRef, useState } from 'react'
import { EMOJIS, Msg, flavorOf } from '@/lib/util'
import { compressImage } from '@/lib/image'
import DrawPad from '@/components/DrawPad'

// 사진 데이터는 보이는 때에만 불러오고, 한 번 불러온 것은 기억해요
const imgCache = new Map<string, string | null>()
function ImageBubble({ id, load, onOpen }: { id: string; load: (id: string) => Promise<string | null>; onOpen: (src: string) => void }) {
  const [src, setSrc] = useState<string | null | undefined>(imgCache.get(id))
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (src !== undefined || !box.current) return
    const io = new IntersectionObserver((es) => {
      if (!es[0].isIntersecting) return
      io.disconnect()
      load(id).then((v) => { imgCache.set(id, v); setSrc(v) }).catch(() => setSrc(null))
    }, { rootMargin: '300px' })
    io.observe(box.current)
    return () => io.disconnect()
  }, [id, src, load])
  if (src) return <img className="msg-img" src={src} alt="친구가 보낸 사진" onClick={() => onOpen(src)} />
  return <div ref={box} className="img-ph">{src === null ? '사진을 볼 수 없어요' : '🍦 불러오는 중…'}</div>
}

export default function Chat({
  title, messages, meUid, onSend, onHide, canHide, banner, allowImages, onSendImage, getImage,
}: {
  title: string
  messages: Msg[]
  meUid: string
  onSend: (text: string) => Promise<void> | void
  onHide?: (id: string) => void
  canHide?: boolean
  banner?: string
  allowImages?: boolean
  onSendImage?: (dataUrl: string, kind: 'photo' | 'draw') => Promise<void>
  getImage?: (id: string) => Promise<string | null>
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const bottom = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [zoom, setZoom] = useState<string | null>(null)
  const [draw, setDraw] = useState(false)
  const [imgMsg, setImgMsg] = useState('')
  const canImg = !!(allowImages && onSendImage && getImage)

  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }) }, [messages.length])

  async function send() {
    const t = text.trim()
    if (!t || busy) return
    setBusy(true)
    try { await onSend(t); setText('') } finally { setBusy(false) }
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f || !onSendImage) return
    setBusy(true); setImgMsg('📷 사진을 보내는 중…')
    try { await onSendImage(await compressImage(f), 'photo'); setImgMsg('') }
    catch { setImgMsg('사진을 보낼 수 없어요. 다른 사진으로 해 볼까요?') }
    finally { setBusy(false) }
  }

  return (
    <div className="chat">
      <div className="chat-title">{title}</div>
      {banner && <div className="banner">{banner}</div>}
      <div className="chat-log">
        {messages.length === 0 && <p className="muted">아직 대화가 없어요. 첫 인사를 해 볼까요?</p>}
        {messages.map((m) => {
          const mine = m.uid === meUid
          const f = flavorOf(m.num)
          return (
            <div key={m.id} className={'msg' + (mine ? ' mine' : '') + (m.num === 'T' ? ' teacher' : '')}>
              <div className="who">{m.num === 'T' ? '👩‍🏫 ' : `${f.emoji} ${m.num}번 `}{m.name}</div>
              <div className={'bubble' + (m.img && !m.hidden ? ' imgb' : '')} style={m.num === 'T' ? undefined : { background: f.bg }}>
                {m.hidden && !canHide ? <i>선생님이 숨긴 메시지예요</i>
                  : m.hidden ? <s>{m.text}</s>
                  : m.img && getImage ? <ImageBubble id={m.id} load={getImage} onOpen={setZoom} />
                  : m.text}
              </div>
              {canHide && !m.hidden && onHide && (
                <button className="link" onClick={() => onHide(m.id)}>숨기기</button>
              )}
            </div>
          )
        })}
        <div ref={bottom} />
      </div>
      {imgMsg && <div className="banner" style={{ margin: '6px 12px' }}>{imgMsg}</div>}
      <div className="emoji-row">
        {canImg && (
          <>
            <button className="attach" disabled={busy} onClick={() => fileRef.current?.click()}>📷 사진</button>
            <button className="attach" disabled={busy} onClick={() => setDraw(true)}>🎨 그림</button>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={onFile} />
          </>
        )}
        {EMOJIS.map((e) => (
          <button key={e} className="emoji" onClick={() => setText((t) => t + e)} aria-label={`그림말 ${e}`}>{e}</button>
        ))}
      </div>
      <div className="input-row">
        <input
          value={text} maxLength={200} placeholder="기분 좋은 말을 써요 🍦"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) send() }}
        />
        <button className="primary" onClick={send} disabled={busy || !text.trim()} aria-label="보내기">보내기</button>
      </div>
      {draw && onSendImage && <DrawPad onClose={() => setDraw(false)} onSend={(u) => onSendImage(u, 'draw')} />}
      {zoom && (
        <div className="overlay" onClick={() => setZoom(null)}>
          <img className="zoom-img" src={zoom} alt="크게 보기" />
          <div className="zoom-hint">화면을 누르면 닫혀요</div>
        </div>
      )}
    </div>
  )
}

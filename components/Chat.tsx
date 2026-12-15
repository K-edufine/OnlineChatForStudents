'use client'
import { useEffect, useRef, useState } from 'react'
import { EMOJIS, Msg, flavorOf } from '@/lib/util'

export default function Chat({
  title, messages, meUid, onSend, onHide, canHide, banner,
}: {
  title: string
  messages: Msg[]
  meUid: string
  onSend: (text: string) => Promise<void> | void
  onHide?: (id: string) => void
  canHide?: boolean
  banner?: string
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const bottom = useRef<HTMLDivElement>(null)

  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }) }, [messages.length])

  async function send() {
    const t = text.trim()
    if (!t || busy) return
    setBusy(true)
    try { await onSend(t); setText('') } finally { setBusy(false) }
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
              <div className="bubble" style={m.num === 'T' ? undefined : { background: f.bg }}>
                {m.hidden && !canHide ? <i>선생님이 숨긴 메시지예요</i> : (m.hidden ? <s>{m.text}</s> : m.text)}
              </div>
              {canHide && !m.hidden && onHide && (
                <button className="link" onClick={() => onHide(m.id)}>숨기기</button>
              )}
            </div>
          )
        })}
        <div ref={bottom} />
      </div>
      <div className="emoji-row">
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
    </div>
  )
}

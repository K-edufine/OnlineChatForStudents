'use client'
import { useEffect, useRef, useState } from 'react'
import { EMOJIS, Msg, REACTIONS, flavorOf } from '@/lib/util'
import type { Board } from '@/lib/board'
import PollPanel from '@/components/PollPanel'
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
  title, messages, meUid, onSend, onHide, canHide, board, frozen, allowImages, onSendImage, getImage,
}: {
  title: string
  messages: Msg[]
  meUid: string
  onSend: (text: string, reply?: NonNullable<Msg['reply']>) => Promise<void> | void
  onHide?: (id: string) => void
  canHide?: boolean
  board?: Board
  frozen?: boolean // 선생님이 이 방의 대화를 얼렸어요
  allowImages?: boolean
  onSendImage?: (dataUrl: string, kind: 'photo' | 'draw') => Promise<void>
  getImage?: (id: string) => Promise<string | null>
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const log = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const press = useRef<{ t: number; x: number; y: number } | null>(null)
  const longFired = useRef(false)
  const [sheet, setSheet] = useState<string | null>(null)
  const [replyTo, setReplyTo] = useState<Msg | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const [polls, setPolls] = useState(false)
  const [history, setHistory] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const [zoom, setZoom] = useState<string | null>(null)
  const [draw, setDraw] = useState(false)
  const [imgMsg, setImgMsg] = useState('')
  const canImg = !!(allowImages && onSendImage && getImage)

  // 도배 막기: 학생이 5초 안에 5번 보내면 10초 쉬어요 (선생님은 제한 없음)
  const stamps = useRef<number[]>([])
  const [lockLeft, setLockLeft] = useState(0)
  const iced = !!frozen && !canHide // 얼리기: 학생만 막혀요 (선생님은 말할 수 있어요)
  const locked = (lockLeft > 0 && !canHide) || iced
  useEffect(() => {
    if (lockLeft <= 0) return
    const id = window.setTimeout(() => setLockLeft((n) => n - 1), 1000)
    return () => clearTimeout(id)
  }, [lockLeft])
  function countSend() {
    if (canHide) return
    const now = Date.now()
    stamps.current = [...stamps.current.filter((t) => now - t < 5000), now]
    if (stamps.current.length >= 5) { stamps.current = []; setLockLeft(10) }
  }
  const sendImageGuarded = onSendImage && (async (u: string, k: 'photo' | 'draw') => { if (locked) throw new Error('rate'); countSend(); await onSendImage(u, k) })

  // 채팅창 안에서만 스크롤해요 (페이지 전체가 끌려 내려가지 않게). 위로 올려 읽는 중이면 그대로 둬요.
  useEffect(() => {
    const el = log.current
    if (!el) return
    const lastMine = messages.length > 0 && messages[messages.length - 1].uid === meUid
    if (stick.current || lastMine) el.scrollTop = el.scrollHeight
  }, [messages.length, meUid])

  function startPress(e: React.PointerEvent, m: Msg) {
    if (!board || m.hidden) return
    longFired.current = false
    const t = window.setTimeout(() => { longFired.current = true; press.current = null; setSheet(m.id); navigator.vibrate?.(15) }, 450)
    press.current = { t, x: e.clientX, y: e.clientY }
  }
  function movePress(e: React.PointerEvent) {
    const p = press.current
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) endPress()
  }
  function endPress() { if (press.current) { clearTimeout(press.current.t); press.current = null } }

  function jumpTo(id: string) {
    const lg = log.current
    const el = lg?.querySelector<HTMLElement>(`[data-mid="${CSS.escape(id)}"]`)
    if (!lg || !el) return
    stick.current = false
    lg.scrollTo({ top: el.getBoundingClientRect().top - lg.getBoundingClientRect().top + lg.scrollTop - 12, behavior: 'smooth' })
    setFlash(id); window.setTimeout(() => setFlash(null), 1400)
  }

  const sheetMsg = sheet ? messages.find((m) => m.id === sheet) : undefined
  const latest = board?.notices[board.notices.length - 1]
  const unvoted = board ? board.polls.filter((p) => p.votes[board.uid] === undefined).length : 0

  // 보내자마자 입력칸을 비워요 (느린 와이파이에서도 바로 다음 말을 쓸 수 있게). 실패하면 글을 되돌려 놔요.
  async function send() {
    const t = text.trim()
    if (!t || locked) return
    const rp = replyTo
    setText(''); setReplyTo(null)
    countSend()
    try { await onSend(t, rp ? { id: rp.id, num: rp.num, name: rp.name, text: rp.text.slice(0, 40) } : undefined) } catch { setText((cur) => cur || t); setReplyTo(rp) }
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f || !sendImageGuarded || locked) return
    setBusy(true); setImgMsg('📷 사진을 보내는 중…')
    try { await sendImageGuarded(await compressImage(f), 'photo'); setImgMsg('') }
    catch { setImgMsg('사진을 보낼 수 없어요. 다른 사진으로 해 볼까요?') }
    finally { setBusy(false) }
  }

  return (
    <div className="chat">
      <div className="chat-title">
        {title}
        {board && (
          <button className="title-btn" onClick={() => setPolls(true)} aria-label="투표">
            🗳 투표{board.polls.length > 0 && ` ${board.polls.length}`}{unvoted > 0 && <span className="dot-badge" aria-label="아직 안 한 투표">{unvoted}</span>}
          </button>
        )}
      </div>
      {latest && (
        <div className="banner" role="button" tabIndex={0} onClick={() => setHistory(true)}
          onKeyDown={(e) => { if (e.key === 'Enter') setHistory(true) }}>
          <span>📢 {latest.text}</span>
          <small>{latest.by ? ` — ${latest.by}` : ''}{board!.notices.length > 1 ? ` · 지난 공지 ${board!.notices.length - 1}개 ▾` : ''}</small>
        </div>
      )}
      <div className="chat-log" ref={log} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80 }}>
        {messages.length === 0 && <p className="muted">아직 대화가 없어요. 첫 인사를 해 볼까요?</p>}
        {messages.map((m) => {
          const mine = m.uid === meUid
          const f = flavorOf(m.num)
          return (
            <div key={m.id} data-mid={m.id} className={'msg' + (mine ? ' mine' : '') + (m.num === 'T' ? ' teacher' : '') + (flash === m.id ? ' flash' : '')}>
              <div className="who">{m.num === 'T' ? '👩‍🏫 ' : `${f.emoji} ${m.num}번 `}{m.name}</div>
              <div className={'bubble' + (m.img && !m.hidden ? ' imgb' : '')} style={m.num === 'T' ? undefined : { background: f.bg }}
                onPointerDown={(e) => startPress(e, m)} onPointerMove={movePress} onPointerUp={endPress} onPointerCancel={endPress} onPointerLeave={endPress}
                onContextMenu={(e) => { if (board) { e.preventDefault(); if (!m.hidden) setSheet(m.id) } }}
                onClickCapture={(e) => { if (longFired.current) { e.stopPropagation(); e.preventDefault(); longFired.current = false } }}>
                {m.reply && !m.hidden && (() => {
                  const orig = messages.find((x) => x.id === m.reply!.id)
                  const gone = orig?.hidden && !canHide
                  return (
                    <div className="quote" role="button" onClick={() => orig && jumpTo(m.reply!.id)}>
                      <b>↩️ {m.reply.num && m.reply.num !== 'T' ? `${m.reply.num}번 ` : ''}{m.reply.num === 'T' ? '선생님' : m.reply.name}</b>
                      <span>{gone ? '숨긴 메시지예요' : m.reply.text}</span>
                    </div>
                  )
                })()}
                {m.hidden && !canHide ? <i>선생님이 숨긴 메시지예요</i>
                  : m.hidden ? <s>{m.text}</s>
                  : m.img && getImage ? <ImageBubble id={m.id} load={getImage} onOpen={setZoom} />
                  : m.text}
              </div>
              {board && !m.hidden && Object.keys(board.reactions[m.id] ?? {}).length > 0 && (
                <div className="reacts">
                  {REACTIONS.map((r) => {
                    const who = Object.values(board.reactions[m.id] ?? {}).filter((c) => c === r.code).length
                    if (!who) return null
                    const mineR = board.reactions[m.id]?.[meUid] === r.code
                    return (
                      <button key={r.code} className={'react' + (mineR ? ' on' : '')} aria-label={`${r.label} ${who}`}
                        onClick={() => board.react(m.id, mineR ? null : r.code)}>{r.emoji} {who}</button>
                    )
                  })}
                </div>
              )}
              {canHide && !m.hidden && onHide && (
                <button className="link" onClick={() => onHide(m.id)}>숨기기</button>
              )}
            </div>
          )
        })}
      </div>
      {imgMsg && <div className="banner" style={{ margin: '6px 12px' }}>{imgMsg}</div>}
      <div className="emoji-row">
        {canImg && (
          <>
            <button className="attach" disabled={busy || locked} onClick={() => fileRef.current?.click()}>📷 사진</button>
            <button className="attach" disabled={busy || locked} onClick={() => setDraw(true)}>🎨 그림</button>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={onFile} />
          </>
        )}
        {EMOJIS.map((e) => (
          <button key={e} className="emoji" onClick={() => setText((t) => t + e)} aria-label={`그림말 ${e}`}>{e}</button>
        ))}
      </div>
      {iced && <div className="ice-bar" role="status">❄️ 선생님이 대화를 멈췄어요. 잠깐 화면을 봐요</div>}
      {replyTo && !iced && (
        <div className="reply-bar">
          <span>↩️ <b>{replyTo.num === 'T' ? '선생님' : `${replyTo.num}번 ${replyTo.name}`}</b>에게 답장: {replyTo.text.slice(0, 30)}</span>
          <button className="link" onClick={() => setReplyTo(null)} aria-label="답장 취소">✕</button>
        </div>
      )}
      <div className="input-row">
        <input
          value={text} maxLength={200} disabled={locked} placeholder={iced ? '❄️ 지금은 대화가 멈췄어요' : locked ? `너무 빨라요! ${lockLeft}초 쉬었다가 써요 ⏳` : replyTo ? '답장을 써요 ↩️' : '기분 좋은 말을 써요 🍦'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) send() }}
        />
        <button className="primary" onClick={send} disabled={!text.trim() || locked} aria-label="보내기">보내기</button>
      </div>
      {sheetMsg && board && (
        <div className="overlay" onClick={() => setSheet(null)}>
          <div className="sheet-card" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-quote">{sheetMsg.img ? sheetMsg.text : `“${sheetMsg.text.slice(0, 40)}${sheetMsg.text.length > 40 ? '…' : ''}”`}</div>
            <div className="react-pick">
              {REACTIONS.map((r) => {
                const on = board.reactions[sheetMsg.id]?.[meUid] === r.code
                return (
                  <button key={r.code} className={'react-btn' + (on ? ' on' : '')} aria-label={r.label}
                    onClick={() => { board.react(sheetMsg.id, on ? null : r.code); setSheet(null) }}>
                    <span>{r.emoji}</span><small>{r.label}</small>
                  </button>
                )
              })}
            </div>
            {!iced && (
              <button style={{ width: '100%', marginBottom: 8 }} onClick={() => { setReplyTo(sheetMsg); setSheet(null) }}>↩️ 답장하기</button>
            )}
            {!sheetMsg.img && !iced && (
              <button className="primary" style={{ width: '100%' }} onClick={() => { board.postNotice(sheetMsg.text); setSheet(null) }}>📢 공지로 올리기</button>
            )}
            <button style={{ width: '100%', marginTop: 8 }} onClick={() => setSheet(null)}>닫기</button>
          </div>
        </div>
      )}
      {polls && board && <PollPanel board={board} canCreate={!iced} onClose={() => setPolls(false)} />}
      {history && board && (
        <div className="overlay" onClick={() => setHistory(false)}>
          <div className="sheet-card" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head"><span>📢 공지 기록</span><button onClick={() => setHistory(false)}>닫기</button></div>
            {[...board.notices].reverse().map((n, i) => (
              <div key={n.id} className={'notice-item' + (i === 0 ? ' now' : '')}>
                <div>{n.text}</div>
                <small>{i === 0 ? '지금 공지 · ' : ''}{n.by ?? '선생님'}{n.room && n.room !== 'all' ? ` · ${n.room.slice(1)}모둠` : ''}</small>
              </div>
            ))}
          </div>
        </div>
      )}
      {draw && onSendImage && <DrawPad onClose={() => setDraw(false)} onSend={(u) => sendImageGuarded!(u, 'draw')} />}
      {zoom && (
        <div className="overlay" onClick={() => setZoom(null)}>
          <img className="zoom-img" src={zoom} alt="크게 보기" />
          <div className="zoom-hint">화면을 누르면 닫혀요</div>
        </div>
      )}
    </div>
  )
}

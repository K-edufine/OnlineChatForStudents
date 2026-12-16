'use client'
import { useCallback, useEffect, useState } from 'react'
import { onAuthStateChanged, User } from 'firebase/auth'
import { get, limitToLast, onChildAdded, onChildChanged, onValue, push, query, ref, remove, serverTimestamp, set } from 'firebase/database'
import { auth, db } from '@/lib/firebase'
import { Msg } from '@/lib/util'
import { useBoard } from '@/lib/board'
import Chat from '@/components/Chat'

const toMsg = (s: any): Msg => ({ id: s.key, ...s.val() })
const KEYS = ['all', 'g1', 'g2', 'g3', 'g4', 'g5']

// 채팅창만 따로 띄우는 선생님용 팝업 창 (교실 TV나 두 번째 화면에 크게 띄워 두는 용도)
export default function PopupPage() {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [code, setCode] = useState<string | null | undefined>(undefined)
  const [room, setRoom] = useState('all')
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [topics, setTopics] = useState<Record<string, string>>({})

  useEffect(() => onAuthStateChanged(auth, (u) => setUser(u && u.email ? u : null)), [])
  useEffect(() => {
    setCode(localStorage.getItem('talkroom-teacher-code'))
    const r = new URLSearchParams(location.search).get('room')
    if (r && KEYS.includes(r)) setRoom(r)
  }, [])

  useEffect(() => {
    if (!user || !code) return
    return onValue(ref(db, `rooms/${code}/meta`), (s) => {
      if (!s.exists()) { setCode(null); return } // 방이 닫혔어요
      setTopics(s.child('topics').val() ?? {})
    })
  }, [user, code])

  useEffect(() => {
    if (!user || !code) return
    setMsgs([])
    const q = query(ref(db, `rooms/${code}/messages/${room}`), limitToLast(300))
    const a = onChildAdded(q, (s) => setMsgs((p) => [...p.filter((m) => m.id !== s.key), toMsg(s)].sort((x, y) => x.ts - y.ts)))
    const b = onChildChanged(q, (s) => setMsgs((p) => p.map((m) => (m.id === s.key ? toMsg(s) : m))))
    return () => { a(); b() }
  }, [user, code, room])

  const board = useBoard(code ?? '', code ? room : null, user?.uid, 'T', '선생님', true)

  const send = async (text: string, reply?: Msg['reply']) => {
    await push(ref(db, `rooms/${code}/messages/${room}`), { uid: user!.uid, num: 'T', name: '선생님', text, ts: serverTimestamp(), ...(reply ? { reply } : {}) })
  }
  const hide = async (id: string) => {
    const m = msgs.find((x) => x.id === id)
    await set(ref(db, `rooms/${code}/messages/${room}/${id}/hidden`), true)
    if (m?.img) await remove(ref(db, `rooms/${code}/images/${room}/${id}`))
  }
  const getImage = useCallback(async (id: string) => {
    const s = await get(ref(db, `rooms/${code}/images/${room}/${id}`))
    return s.exists() ? (s.val() as string) : null
  }, [code, room])

  if (user === undefined || code === undefined) return <main><p>불러오는 중…</p></main>
  if (!user) return <main><div className="card center"><p>선생님 화면에서 먼저 로그인해 주세요.</p><p><a href="/teacher/">선생님 입구로 가기</a></p></div></main>
  if (!code) return <main><div className="card center"><p>열려 있는 수업 방이 없어요.</p><p className="muted">선생님 화면에서 방을 열고 "채팅창 팝업"을 눌러 주세요.</p></div></main>

  const label = (k: string) => (k === 'all' ? '전체방' : `${k.slice(1)}모둠 · ${topics[k] ?? ''}`)
  const rooms = ['all', ...Object.keys(topics).sort()]
  return (
    <main className="fullh popup">
      <div className="popup-bar">
        <span>수업 코드 <b>{code}</b></span>
        <select aria-label="보는 방" value={room} onChange={(e) => setRoom(e.target.value)}>
          {rooms.map((k) => <option key={k} value={k}>{label(k)}</option>)}
        </select>
      </div>
      <Chat key={room} title={`💬 ${label(room)}`} messages={msgs} meUid={user.uid} onSend={send} onHide={hide} canHide board={board} getImage={getImage} />
    </main>
  )
}

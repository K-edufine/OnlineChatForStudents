'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { onAuthStateChanged, signInAnonymously, signOut, User } from 'firebase/auth'
import {
  goOffline, goOnline, limitToLast, onChildAdded, onChildChanged, onDisconnect, onValue, push, query, ref, get, set, serverTimestamp,
} from 'firebase/database'
import Link from 'next/link'
import { auth, db } from '@/lib/firebase'
import { Msg, normalizeCode } from '@/lib/util'
import Chat from '@/components/Chat'
import { useBoard } from '@/lib/board'

type Step = 'join' | 'wait' | 'chat' | 'closed'
type Status = { approved: boolean; room: string } | null

export default function StudentPage() {
  const [user, setUser] = useState<User | null>(null)
  const [step, setStep] = useState<Step>('join')
  const [code, setCode] = useState('')
  const [num, setNum] = useState('')
  const [name, setName] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status>(null)
  const [messages, setMessages] = useState<Msg[]>([])
  const [topics, setTopics] = useState<Record<string, string>>({})
  const [selfSelect, setSelfSelect] = useState(false)
  const [allowImages, setAllowImages] = useState(false)
  const [frozenMap, setFrozenMap] = useState<Record<string, boolean>>({})
  const [connected, setConnected] = useState(true)
  const me = useRef({ num: '', name: '' })
  const statusRef = useRef<Status>(null)
  statusRef.current = status

  useEffect(() => onAuthStateChanged(auth, setUser), [])

  // 선생님이 '입장 승인'을 요구하지 않으면 바로 전체 대화방으로 들어가요
  const autoEnter = useCallback(async (c: string, uid: string) => {
    try {
      const m = await get(ref(db, `rooms/${c}/meta/requireApproval`))
      if (m.val() !== true) await set(ref(db, `rooms/${c}/students/${uid}/status`), { approved: true, room: 'all' })
    } catch { /* 이미 들어와 있거나 승인이 필요해요 */ }
  }, [])

  // 새로고침 후 이어서 입장
  useEffect(() => {
    if (!user || user.email) return
    const saved = sessionStorage.getItem('talkroom') // {code,num,name}
    if (!saved || step !== 'join') return
    const s = JSON.parse(saved)
    setCode(s.code); setNum(s.num); setName(s.name)
    me.current = { num: s.num, name: s.name }
    get(ref(db, `rooms/${s.code}/students/${user.uid}/profile`)).then((snap) => {
      if (snap.exists()) { setStep('wait'); autoEnter(s.code, user.uid) } else sessionStorage.removeItem('talkroom')
    }).catch(() => sessionStorage.removeItem('talkroom'))
  }, [user, step, autoEnter])

  // 승인/배정 상태 구독 + 방 닫힘 감지 + 접속 표시
  useEffect(() => {
    if (!user || (step !== 'wait' && step !== 'chat')) return
    const c = normalizeCode(code)
    const offStatus = onValue(ref(db, `rooms/${c}/students/${user.uid}/status`), (s) => {
      const v = s.val() as Status
      setStatus(v)
      setStep((cur) => (cur === 'join' || cur === 'closed' ? cur : v?.approved ? 'chat' : 'wait'))
    }, () => {})
    const offProfile = onValue(ref(db, `rooms/${c}/students/${user.uid}/profile`), (s) => {
      if (!s.exists()) {
        sessionStorage.removeItem('talkroom')
        setStatus(null); setMessages([])
        // 방 전체가 사라진 것이면 '닫힘', 내 정보만 지워진 것이면 '내보냄'
        get(ref(db, `rooms/${c}/meta`)).then((m) => {
          if (m.exists()) { setErr('선생님이 대화방에서 내보냈어요. 다시 들어오려면 선생님께 말씀드려요.'); setStep('join') }
          else setStep('closed')
        }).catch(() => setStep('closed'))
      }
    }, () => {})
    const offMeta = onValue(ref(db, `rooms/${c}/meta`), (s) => {
      if (!s.exists()) { setStep('closed'); sessionStorage.removeItem('talkroom') }
      else {
        setTopics(s.child('topics').val() ?? {}); setSelfSelect(s.child('selfSelect').val() === true); setAllowImages(s.child('allowImages').val() === true); setFrozenMap(s.child('frozen').val() ?? {})
        if (s.child('requireApproval').val() !== true && !statusRef.current) autoEnter(c, user.uid) // 승인 요구가 꺼졌어요
      }
    }, () => {})
    // 연결이 끊겼다 다시 붙을 때마다 '접속 중' 표시를 다시 켜요
    const onlineRef = ref(db, `rooms/${c}/online/${user.uid}`)
    const offConn = onValue(ref(db, '.info/connected'), (s) => {
      const ok = s.val() === true
      setConnected(ok)
      if (ok) {
        onDisconnect(onlineRef).set(false).then(() => set(onlineRef, true)).catch(() => {})
        // 연결이 끊긴 동안 놓친 승인 상태를 다시 확인해요
        get(ref(db, `rooms/${c}/students/${user.uid}/status`)).then((x) => { if (x.exists()) { const v = x.val() as Status; setStatus(v); setStep((cur) => (cur === 'wait' && v?.approved ? 'chat' : cur)) } }).catch(() => {})
      }
    })
    return () => { offStatus(); offProfile(); offMeta(); offConn() }
  }, [user, step === 'join' || step === 'closed' ? 'x' : 'y', code, autoEnter])

  // 지금 배정된 방의 메시지 구독 (방이 바뀌면 새로 구독)
  const room = status?.approved ? status.room : null
  useEffect(() => {
    if (!user || !room) { setMessages([]); return }
    setMessages([])
    const q = query(ref(db, `rooms/${normalizeCode(code)}/messages/${room}`), limitToLast(200))
    const toMsg = (s: any): Msg => ({ id: s.key, ...s.val() })
    const a = onChildAdded(q, (s) => setMessages((p) => [...p.filter((m) => m.id !== s.key), toMsg(s)].sort((x, y) => x.ts - y.ts)), () => {})
    const b = onChildChanged(q, (s) => setMessages((p) => p.map((m) => (m.id === s.key ? toMsg(s) : m))), () => {})
    return () => { a(); b() }
  }, [user?.uid, room, code])

  // 태블릿이 잠들었다 깨어나면 연결을 새로 맺어요
  useEffect(() => {
    let hiddenAt = 0
    const onVis = () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return }
      if (hiddenAt && Date.now() - hiddenAt > 20000) { goOffline(db); goOnline(db) }
      hiddenAt = 0
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  const board = useBoard(normalizeCode(code), room, user?.uid, me.current.num, me.current.name)

  // 사진·그림 보내기: 사진 데이터를 먼저 올리고, 그다음 메시지를 올려요
  async function sendImage(dataUrl: string, kind: 'photo' | 'draw') {
    if (!user || !room) return
    const c = normalizeCode(code)
    const mref = push(ref(db, `rooms/${c}/messages/${room}`))
    await set(ref(db, `rooms/${c}/images/${room}/${mref.key}`), dataUrl)
    await set(mref, {
      uid: user.uid, num: me.current.num, name: me.current.name, text: kind === 'draw' ? '🎨 그림' : '📷 사진', img: true, ts: serverTimestamp(),
    })
  }
  const getImage = useCallback(async (id: string) => {
    if (!room) return null
    const s = await get(ref(db, `rooms/${normalizeCode(code)}/images/${room}/${id}`))
    return s.exists() ? (s.val() as string) : null
  }, [room, code])

  function chooseRoom(k: string) {
    if (!user) return
    set(ref(db, `rooms/${normalizeCode(code)}/students/${user.uid}/status/room`), k).catch(() => {})
  }

  async function join(e: React.FormEvent) {
    e.preventDefault()
    setErr(''); setBusy(true)
    try {
      const c = normalizeCode(code)
      if (c.length !== 6) throw new Error('입장 코드는 6자리예요.')
      const n = num.trim(), nm = name.trim()
      if (!n || !nm) throw new Error('번호와 이름을 써 주세요.')
      const u = user ?? (await signInAnonymously(auth)).user
      const meta = await get(ref(db, `rooms/${c}/meta`))
      if (!meta.exists() || meta.child('state').val() !== 'open') throw new Error('입장 코드가 맞는지 확인해 주세요.')
      // 탭을 닫았다 다시 열어 같은 코드로 들어오는 경우: 이미 들어와 있으면 이름을 다시 쓰지 않고 이어서 들어가요
      const profRef = ref(db, `rooms/${c}/students/${u.uid}/profile`)
      const prev = await get(profRef)
      let myNum = n, myName = nm
      if (prev.exists()) { myNum = String(prev.child('num').val() ?? n); myName = String(prev.child('name').val() ?? nm) }
      else await set(profRef, { num: n, name: nm, joinedAt: serverTimestamp() })
      me.current = { num: myNum, name: myName }
      await autoEnter(c, u.uid)
      sessionStorage.setItem('talkroom', JSON.stringify({ code: c, num: myNum, name: myName }))
      setCode(c); setStep('wait')
    } catch (e: any) {
      const c = String(e?.code ?? '')
      setErr(
        e?.message?.includes('PERMISSION') ? '들어갈 수 없어요. 선생님께 말씀드려 주세요.'
        : c === 'auth/operation-not-allowed' ? '익명 로그인이 꺼져 있어요. (선생님: Authentication > 로그인 방법에서 익명 사용 설정)'
        : c.includes('api-key') ? 'API 키가 올바르지 않아요. (선생님께 알려 주세요)'
        : c.startsWith('auth/') ? `접속 오류: ${c}` : e?.message ?? '문제가 생겼어요.',
      )
    } finally { setBusy(false) }
  }

  async function send(text: string, reply?: Msg['reply']) {
    if (!user || !room) return
    await push(ref(db, `rooms/${normalizeCode(code)}/messages/${room}`), {
      uid: user.uid, num: me.current.num, name: me.current.name, text, ts: serverTimestamp(), ...(reply ? { reply } : {}),
    })
  }

  async function leave() {
    sessionStorage.removeItem('talkroom')
    await signOut(auth)
    setStep('join'); setStatus(null); setMessages([])
  }

  if (step === 'closed') return (
    <main><div className="card center"><span className="pulse">🍦</span><h1>오늘 대화는 여기까지!</h1><p className="muted">아이스크림이 녹기 전에 끝! 대화 내용은 모두 지워졌어요.</p><p><button className="primary" onClick={leave}>처음으로</button></p></div></main>
  )

  if (step === 'wait') return (
    <main><div className="card center">
      <span className="pulse">🍨</span>
      <h1>선생님이 확인하고 있어요</h1>
      <p>{me.current.num}번 {me.current.name}, 잠시만 기다려 주세요.</p>
      <p className="muted">허락을 받으면 저절로 대화방이 열려요.</p>
      <p><button onClick={leave}>취소</button></p>
    </div></main>
  )

  if (step === 'chat') {
    const keys = Object.keys(topics).sort()
    const title = room === 'all' ? '💬 전체 대화방' : `📌 ${(room ?? '').slice(1)}모둠 · ${topics[room ?? ''] ?? ''}`
    return (
      <main className="fullh">
        {!connected && <div className="offline-bar" role="status">📡 연결이 끊겼어요. 다시 연결하는 중… (잠시 기다려요)</div>}
        {selfSelect && keys.length > 0 && (
          <div className="chips" role="group" aria-label="모둠 고르기">
            <span className="chips-label">모둠을 골라요</span>
            {keys.map((k) => (
              <button key={k} className={'chip' + (room === k ? ' on' : '')} onClick={() => chooseRoom(k)}>
                {k.slice(1)}모둠 {topics[k]}
              </button>
            ))}
          </div>
        )}
        <Chat title={title} messages={messages} meUid={user?.uid ?? ''} onSend={send} board={board} frozen={frozenMap[room ?? 'all'] === true}
          allowImages={allowImages} onSendImage={sendImage} getImage={getImage} />
        <p className="muted" style={{ fontSize: 13, textAlign: 'center', margin: 0 }}>공손한 표현과 그림말을 사용해요. 선생님도 함께 보고 있어요.</p>
      </main>
    )
  }

  return (
    <main className="join">
      <div className="join-wrap">
      <div className="hero">
        <div className="scoops" aria-hidden="true"><span>🍓</span><span className="big">🍦</span><span>🍫</span></div>
        <h1 className="logo">
          <span className="l1">배스킨라빈스</span>
          <span className="l2"><b className="n41">41</b> 단체 대화방</span>
        </h1>
        <p>선생님이 알려 준 코드를 입력해요 🍨</p>
      </div>
      <form className="card" onSubmit={join}>
        <label>입장 코드 (6자리)</label>
        <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={6} autoCapitalize="characters" placeholder="ABC123" />
        <label>번호</label>
        <input value={num} onChange={(e) => setNum(e.target.value.replace(/\D/g, ''))} maxLength={2} inputMode="numeric" placeholder="7" />
        <label>이름 (또는 별명)</label>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={8} placeholder="지우" />
        {err && <div className="err">{err}</div>}
        <p style={{ marginTop: 18 }}><button className="primary" style={{ width: '100%', minHeight: 52 }} disabled={busy}>들어가기</button></p>
      </form>
      </div>
      <p className="muted center" style={{ fontSize: 14 }}><Link href="/teacher">선생님 입구</Link></p>
    </main>
  )
}

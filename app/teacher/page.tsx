'use client'
import { useEffect, useState } from 'react'
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, User } from 'firebase/auth'
import {
  get, limitToLast, onChildAdded, onChildChanged, onValue, push, query, ref, remove, serverTimestamp, set, update,
} from 'firebase/database'
import Link from 'next/link'
import { auth, db } from '@/lib/firebase'
import { Msg, makeCode } from '@/lib/util'
import Chat from '@/components/Chat'

type Stu = { profile?: { num: string; name: string }; status?: { approved: boolean; room: string } }
const DAY = 24 * 60 * 60 * 1000

export default function TeacherPage() {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [code, setCode] = useState<string | null>(null)
  const [students, setStudents] = useState<Record<string, Stu>>({})
  const [online, setOnline] = useState<Record<string, boolean>>({})
  const [messages, setMessages] = useState<Msg[]>([])

  useEffect(() => onAuthStateChanged(auth, (u) => setUser(u && u.email ? u : null)), [])

  // 로그인 후: 하루 지난 방 정리, 이전 방 복구
  useEffect(() => {
    if (!user) return
    ;(async () => {
      const idx = await get(ref(db, `teacherRooms/${user.uid}`))
      const saved = localStorage.getItem('talkroom-teacher-code')
      let resume: string | null = null
      for (const [c, created] of Object.entries((idx.val() ?? {}) as Record<string, number>)) {
        if (Date.now() - created > DAY) {
          await remove(ref(db, `rooms/${c}`)); await remove(ref(db, `teacherRooms/${user.uid}/${c}`))
        } else if (c === saved) resume = c
      }
      setCode(resume)
    })().catch((e) => setErr(String(e?.message ?? e)))
  }, [user])

  // 방 데이터 구독
  useEffect(() => {
    if (!user || !code) return
    const offS = onValue(ref(db, `rooms/${code}/students`), (s) => setStudents(s.val() ?? {}))
    const offO = onValue(ref(db, `rooms/${code}/online`), (s) => setOnline(s.val() ?? {}))
    setMessages([])
    const q = query(ref(db, `rooms/${code}/messages/all`), limitToLast(300))
    const toMsg = (s: any): Msg => ({ id: s.key, ...s.val() })
    const a = onChildAdded(q, (s) => setMessages((p) => [...p.filter((m) => m.id !== s.key), toMsg(s)].sort((x, y) => x.ts - y.ts)))
    const b = onChildChanged(q, (s) => setMessages((p) => p.map((m) => (m.id === s.key ? toMsg(s) : m))))
    return () => { offS(); offO(); a(); b() }
  }, [user, code])

  async function login(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    try { await signInWithEmailAndPassword(auth, email.trim(), pw) } catch (e: any) {
      const c = String(e?.code ?? '')
      setErr(
        c === 'auth/invalid-credential' || c === 'auth/wrong-password' || c === 'auth/user-not-found'
          ? '이메일이나 비밀번호가 맞지 않아요. (Firebase 콘솔 > Authentication > 사용자에 이 이메일이 있는지 확인)'
          : c === 'auth/operation-not-allowed' ? '이메일/비밀번호 로그인이 꺼져 있어요. (Authentication > 로그인 방법에서 사용 설정)'
          : c.includes('api-key') ? 'API 키가 올바르지 않아요. (.env.local의 NEXT_PUBLIC_FIREBASE_API_KEY 확인 후 다시 배포)'
          : `로그인 오류: ${c || e?.message}`,
      )
    }
  }

  async function openRoom() {
    if (!user) return
    setErr('')
    try {
      const c = makeCode()
      await set(ref(db, `rooms/${c}/meta`), { state: 'open', createdAt: serverTimestamp() })
      await set(ref(db, `teacherRooms/${user.uid}/${c}`), Date.now())
      localStorage.setItem('talkroom-teacher-code', c)
      setCode(c)
    } catch (e: any) { setErr('방을 만들 수 없어요. 규칙의 교사 이메일을 확인해 주세요. ' + (e?.message ?? '')) }
  }

  async function closeRoom() {
    if (!user || !code) return
    if (!confirm('방을 닫으면 모든 대화가 지워지고 학생들이 나가요. 닫을까요?')) return
    await remove(ref(db, `rooms/${code}`))
    await remove(ref(db, `teacherRooms/${user.uid}/${code}`))
    localStorage.removeItem('talkroom-teacher-code')
    setCode(null); setStudents({}); setMessages([])
  }

  const approve = (uid: string) => set(ref(db, `rooms/${code}/students/${uid}/status`), { approved: true, room: 'all' })
  const approveAll = () => {
    const u: Record<string, unknown> = {}
    for (const [uid, s] of Object.entries(students)) if (s.profile && !s.status?.approved) u[`${uid}/status`] = { approved: true, room: 'all' }
    if (Object.keys(u).length) update(ref(db, `rooms/${code}/students`), u)
  }
  const kick = (uid: string) => remove(ref(db, `rooms/${code}/students/${uid}`))
  const sendT = async (text: string) => {
    await push(ref(db, `rooms/${code}/messages/all`), { uid: user!.uid, num: 'T', name: '선생님', text, ts: serverTimestamp() })
  }
  const hide = (id: string) => set(ref(db, `rooms/${code}/messages/all/${id}/hidden`), true)

  if (user === undefined) return <main><p>불러오는 중…</p></main>

  if (!user) return (
    <main>
      <h1>👩‍🏫 선생님 입구</h1>
      <form className="card" onSubmit={login}>
        <label>이메일</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <label>비밀번호</label><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} />
        {err && <div className="err">{err}</div>}
        <p><button className="primary">로그인</button></p>
      </form>
      <p className="muted"><Link href="/">학생 입구로</Link></p>
    </main>
  )

  if (!code) return (
    <main>
      <h1>👩‍🏫 선생님</h1>
      <div className="card">
        <p>새 수업 방을 만들면 6자리 입장 코드가 생겨요.</p>
        <button className="primary" onClick={openRoom}>방 열기</button>
        {err && <div className="err">{err}</div>}
      </div>
      <button onClick={() => signOut(auth)}>로그아웃</button>
    </main>
  )

  const list = Object.entries(students).filter(([, s]) => s.profile)
  const pending = list.filter(([, s]) => !s.status?.approved)
  const approved = list.filter(([, s]) => s.status?.approved)

  return (
    <main style={{ maxWidth: 960 }}>
      <div className="card">
        <div className="muted">학생 화면(주소 맨 앞 페이지)에서 아래 코드를 입력해요</div>
        <div className="code">{code}</div>
        <div className="row">
          <span>대기 {pending.length}명 · 입장 {approved.length}명</span>
          <span className="spacer" />
          <button className="danger" onClick={closeRoom}>🔒 방 닫기</button>
        </div>
      </div>

      {pending.length > 0 && (
        <div className="card">
          <div className="row"><strong>입장 대기</strong><span className="spacer" /><button className="primary" onClick={approveAll}>모두 승인</button></div>
          <table><tbody>
            {pending.map(([uid, s]) => (
              <tr key={uid}>
                <td>{s.profile!.num}번 {s.profile!.name}</td>
                <td style={{ textAlign: 'right' }}>
                  <button className="primary" onClick={() => approve(uid)}>승인</button>{' '}
                  <button onClick={() => kick(uid)}>거절</button>
                </td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}

      <div className="card">
        <strong>입장한 학생</strong>
        <table><tbody>
          {approved.sort((a, b) => Number(a[1].profile!.num) - Number(b[1].profile!.num)).map(([uid, s]) => (
            <tr key={uid}>
              <td><span className={'dot' + (online[uid] ? ' on' : '')} />{s.profile!.num}번 {s.profile!.name}</td>
              <td className="muted">{s.status!.room === 'all' ? '전체방' : s.status!.room}</td>
              <td style={{ textAlign: 'right' }}><button className="link" onClick={() => kick(uid)}>내보내기</button></td>
            </tr>
          ))}
          {approved.length === 0 && <tr><td className="muted">아직 입장한 학생이 없어요.</td></tr>}
        </tbody></table>
      </div>

      <Chat title="💬 전체 대화방 (교사)" messages={messages} meUid={user.uid} onSend={sendT} onHide={hide} canHide />
    </main>
  )
}

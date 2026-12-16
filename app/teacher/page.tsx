'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, User } from 'firebase/auth'
import {
  get, limitToLast, onChildAdded, onChildChanged, onValue, push, query, ref, remove, serverTimestamp, set, update,
} from 'firebase/database'
import Link from 'next/link'
import { auth, db } from '@/lib/firebase'
import { Msg, makeCode } from '@/lib/util'
import Chat from '@/components/Chat'
import { useBoard } from '@/lib/board'

type Stu = { profile?: { num: string; name: string }; status?: { approved: boolean; room: string } }
type Meta = { state?: string; phase?: string; selfSelect?: boolean; allowImages?: boolean; requireApproval?: boolean; frozen?: Record<string, boolean>; topics?: Record<string, string> }
const DAY = 24 * 60 * 60 * 1000
const GROUP_KEYS = ['g1', 'g2', 'g3', 'g4', 'g5']
const ALL_KEYS = ['all', ...GROUP_KEYS]
const toMsg = (s: any): Msg => ({ id: s.key, ...s.val() })

export default function TeacherPage() {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [code, setCode] = useState<string | null>(null)
  const [students, setStudents] = useState<Record<string, Stu>>({})
  const [online, setOnline] = useState<Record<string, boolean>>({})
  const [meta, setMeta] = useState<Meta>({})
  const [msgs, setMsgs] = useState<Record<string, Msg[]>>({})
  const [groupCount, setGroupCount] = useState(3)
  const [drafts, setDrafts] = useState<string[]>(['', '', '', '', ''])
  const [selfSel, setSelfSel] = useState(false)
  const [plan, setPlan] = useState<Record<string, string>>({})
  const [focus, setFocus] = useState('all')
  const [notice, setNotice] = useState('')
  const [downloaded, setDownloaded] = useState(false)
  const synced = useRef(false)
  const board = useBoard(code ?? '', code ? focus : null, user?.uid, 'T', '선생님', true)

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

  // 방 데이터 구독 (학생, 접속, 방 설정, 6개 방의 메시지)
  useEffect(() => {
    if (!user || !code) return
    synced.current = false
    setMsgs({}); setDownloaded(false)
    const offs: (() => void)[] = []
    offs.push(onValue(ref(db, `rooms/${code}/students`), (s) => setStudents(s.val() ?? {})))
    offs.push(onValue(ref(db, `rooms/${code}/online`), (s) => setOnline(s.val() ?? {})))
    offs.push(onValue(ref(db, `rooms/${code}/meta`), (s) => {
      const m = (s.val() ?? {}) as Meta
      setMeta(m)
      if (!synced.current && m.topics) { // 새로고침 후 이전 설정 복구
        synced.current = true
        const keys = Object.keys(m.topics)
        setGroupCount(Math.min(5, Math.max(3, keys.length)))
        setDrafts(GROUP_KEYS.map((k) => m.topics?.[k] ?? ''))
        setSelfSel(m.selfSelect === true)
      }
    }))
    for (const k of ALL_KEYS) {
      const q = query(ref(db, `rooms/${code}/messages/${k}`), limitToLast(300))
      offs.push(onChildAdded(q, (s) => setMsgs((p) => ({
        ...p, [k]: [...(p[k] ?? []).filter((m) => m.id !== s.key), toMsg(s)].sort((a, b) => a.ts - b.ts),
      }))))
      offs.push(onChildChanged(q, (s) => setMsgs((p) => ({
        ...p, [k]: (p[k] ?? []).map((m) => (m.id === s.key ? toMsg(s) : m)),
      }))))
    }
    return () => offs.forEach((f) => f())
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
      await set(ref(db, `rooms/${c}/meta`), { state: 'open', createdAt: serverTimestamp(), phase: 'all' })
      await set(ref(db, `teacherRooms/${user.uid}/${c}`), Date.now())
      localStorage.setItem('talkroom-teacher-code', c)
      setCode(c)
    } catch (e: any) { setErr('방을 만들 수 없어요. 규칙의 교사 이메일을 확인해 주세요. ' + (e?.message ?? '')) }
  }

  async function closeRoom() {
    if (!user || !code) return
    const warn = downloaded
      ? '방을 닫으면 모든 대화가 지워지고 학생들이 나가요. 닫을까요?'
      : '아직 대화를 내려받지 않았어요. 방을 닫으면 모든 대화가 지워져요. 그래도 닫을까요?'
    if (!confirm(warn)) return
    await remove(ref(db, `rooms/${code}`))
    await remove(ref(db, `teacherRooms/${user.uid}/${code}`))
    localStorage.removeItem('talkroom-teacher-code')
    setCode(null); setStudents({}); setMsgs({}); setMeta({}); setPlan({})
  }

  // ----- 파생 값 -----
  const list = Object.entries(students).filter(([, s]) => s.profile)
  const pending = list.filter(([, s]) => !s.status?.approved)
  const approved = list
    .filter(([, s]) => s.status?.approved)
    .sort((a, b) => Number(a[1].profile!.num) - Number(b[1].profile!.num))
  const live = meta.phase === 'groups'
  const topics = meta.topics ?? {}
  const draftKeys = GROUP_KEYS.slice(0, groupCount)
  const activeKeys = live ? Object.keys(topics).sort() : draftKeys
  const topicName = (k: string) =>
    live ? topics[k] ?? k : drafts[Number(k.slice(1)) - 1].trim() || `모둠 ${k.slice(1)}`
  const roomLabel = (k: string) => (k === 'all' ? '전체방' : `${k.slice(1)}모둠 · ${topicName(k)}`)
  const countIn = (k: string) => approved.filter(([, s]) => s.status!.room === k).length

  // ----- 학생 승인/관리 -----
  const approve = (uid: string) => set(ref(db, `rooms/${code}/students/${uid}/status`), { approved: true, room: 'all' })
  const approveAll = () => {
    const u: Record<string, unknown> = {}
    for (const [uid, s] of pending) u[`${uid}/status`] = { approved: true, room: 'all' }
    if (Object.keys(u).length) update(ref(db, `rooms/${code}/students`), u)
  }
  const kick = (uid: string) => {
    const p = students[uid]?.profile
    if (!confirm(`${p ? `${p.num}번 ${p.name}` : '이 학생'}을(를) 내보낼까요?\n(학생이 코드를 다시 입력하면 들어올 수 있어요)`)) return
    return remove(ref(db, `rooms/${code}/students/${uid}`))
  }

  // ----- 모둠 -----
  function moveStudent(uid: string, room: string) {
    if (live) set(ref(db, `rooms/${code}/students/${uid}/status`), { approved: true, room })
    else setPlan((p) => ({ ...p, [uid]: room }))
  }

  function randomAssign() {
    const ids = approved.map(([uid]) => uid)
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]] }
    const a: Record<string, string> = {}
    ids.forEach((uid, i) => { a[uid] = activeKeys[i % activeKeys.length] })
    if (live) {
      const u: Record<string, unknown> = {}
      for (const uid of ids) u[`${uid}/status`] = { approved: true, room: a[uid] }
      update(ref(db, `rooms/${code}/students`), u)
    } else setPlan(a)
  }

  // 주제와 배정을 한 번에 적용 (다시 누르면 주제 변경·모둠 수 변경도 적용)
  async function applyGroups() {
    const tp: Record<string, string> = {}
    draftKeys.forEach((k, i) => { tp[k] = drafts[i].trim() || `모둠 ${i + 1}` })
    const u: Record<string, unknown> = { 'meta/topics': tp, 'meta/phase': 'groups', 'meta/selfSelect': selfSel }
    for (const [uid, s] of approved) {
      let room = live ? s.status!.room : plan[uid] ?? s.status!.room
      if (room !== 'all' && !tp[room]) room = 'all'
      u[`students/${uid}/status`] = { approved: true, room }
    }
    await update(ref(db, `rooms/${code}`), u)
    setPlan({})
  }

  async function gather() {
    const u: Record<string, unknown> = { 'meta/phase': 'all', 'meta/selfSelect': false }
    for (const [uid] of approved) u[`students/${uid}/status`] = { approved: true, room: 'all' }
    await update(ref(db, `rooms/${code}`), u)
    setSelfSel(false); setFocus('all')
  }

  function toggleSelf(v: boolean) {
    setSelfSel(v)
    if (live) set(ref(db, `rooms/${code}/meta/selfSelect`), v)
  }

  // ----- 공지 / 메시지 -----
  async function sendNotice() {
    const t = notice.trim()
    if (!t) return
    await board.postNotice(t, 'all')
    setNotice('')
  }
  const clearNotice = () => { if (confirm('공지 기록을 모두 지울까요? (학생들의 지난 공지도 함께 사라져요)')) remove(ref(db, `rooms/${code}/notices`)) }
  const sendT = async (text: string, reply?: Msg['reply']) => {
    await push(ref(db, `rooms/${code}/messages/${focus}`), { uid: user!.uid, num: 'T', name: '선생님', text, ts: serverTimestamp(), ...(reply ? { reply } : {}) })
  }
  // 숨기기: 사진 메시지는 사진 데이터도 함께 지워서 학생들이 받아볼 수 없게 해요
  const hide = async (id: string) => {
    const m = (msgs[focus] ?? []).find((x) => x.id === id)
    await set(ref(db, `rooms/${code}/messages/${focus}/${id}/hidden`), true)
    if (m?.img) await remove(ref(db, `rooms/${code}/images/${focus}/${id}`))
  }
  // 대화 얼리기: 전체 또는 방별. 얼리면 학생은 글·사진·공지를 못 올려요 (반응·투표는 가능)
  const isFrozen = (k: string) => meta.frozen?.[k] === true
  const toggleFreezeAll = (v: boolean) => set(ref(db, `rooms/${code}/meta/frozen`), Object.fromEntries(ALL_KEYS.map((k) => [k, v])))
  const toggleFreezeRoom = (k: string) => set(ref(db, `rooms/${code}/meta/frozen/${k}`), !isFrozen(k))
  const toggleApproval = (v: boolean) => set(ref(db, `rooms/${code}/meta/requireApproval`), v)
  const toggleImages = (v: boolean) => set(ref(db, `rooms/${code}/meta/allowImages`), v)
  async function sendImageT(dataUrl: string, kind: 'photo' | 'draw') {
    const mref = push(ref(db, `rooms/${code}/messages/${focus}`))
    await set(ref(db, `rooms/${code}/images/${focus}/${mref.key}`), dataUrl)
    await set(mref, { uid: user!.uid, num: 'T', name: '선생님', text: kind === 'draw' ? '🎨 그림' : '📷 사진', img: true, ts: serverTimestamp() })
  }
  const getImageT = useCallback(async (id: string) => {
    const s = await get(ref(db, `rooms/${code}/images/${focus}/${id}`))
    return s.exists() ? (s.val() as string) : null
  }, [code, focus])

  // ----- 대화 내려받기 (방별 txt 하나로) -----
  async function download() {
    const date = new Date()
    const stamp = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    const out: string[] = [`우리반 톡방 대화 기록 (${stamp})`, '']
    for (const k of ALL_KEYS) {
      const snap = await get(ref(db, `rooms/${code}/messages/${k}`))
      if (!snap.exists()) continue
      const rows = Object.values(snap.val() as Record<string, Msg>).sort((a, b) => a.ts - b.ts)
      out.push(`==== ${k === 'all' ? '전체방' : `${k.slice(1)}모둠 · ${topics[k] ?? k}`} (${rows.length}개) ====`)
      for (const m of rows) {
        const t = new Date(m.ts).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })
        out.push(`[${t}] ${m.num === 'T' ? '' : m.num + '번 '}${m.name}: ${m.text}${m.reply ? `  (↩ ${m.reply.num && m.reply.num !== 'T' ? m.reply.num + '번 ' : ''}${m.reply.name}에게 답장)` : ''}${m.hidden ? '  (숨김 처리됨)' : ''}`)
      }
      out.push('')
    }
    const blob = new Blob(['﻿' + out.join('\r\n')], { type: 'text/plain;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = `대화기록_${stamp}.txt`
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    setDownloaded(true)
  }

  if (user === undefined) return <main><p>불러오는 중…</p></main>

  if (!user) return (
    <main>
      <h1>선생님 입구</h1>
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
      <h1>선생님</h1>
      <div className="card">
        <p>새 수업 방을 만들면 6자리 입장 코드가 생겨요.</p>
        <button className="primary" onClick={openRoom}>방 열기</button>
        {err && <div className="err">{err}</div>}
      </div>
      <button onClick={() => signOut(auth)}>로그아웃</button>
    </main>
  )

  return (
    <main style={{ maxWidth: 1100 }}>
      <div className="card">
        <div className="muted">학생 화면(주소 맨 앞 페이지)에서 아래 코드를 입력해요</div>
        <div className="code">{code}</div>
        <div className="row">
          <span>대기 {pending.length}명 · 입장 {approved.length}명</span>
          <span className="spacer" />
          <label className="switch-row" style={{ margin: 0 }}>
            <input type="checkbox" className="switch" checked={meta.allowImages === true} onChange={(e) => toggleImages(e.target.checked)} />
            사진·그림 보내기 허용
          </label>
          <label className="switch-row" style={{ margin: 0 }}>
            <input type="checkbox" className="switch" checked={meta.requireApproval === true} onChange={(e) => toggleApproval(e.target.checked)} />
            입장 승인 받기
          </label>
          <label className="switch-row" style={{ margin: 0 }}>
            <input type="checkbox" className="switch" aria-label="대화 얼리기"
              checked={['all', ...(live ? activeKeys : [])].every(isFrozen)} onChange={(e) => toggleFreezeAll(e.target.checked)} />
            ❄️ 대화 얼리기
          </label>
          <button onClick={download}>💾 대화 내려받기</button>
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
        <div className="row">
          <strong>🧩 모둠 나누기</strong>
          <span className="muted">{live ? '진행 중 — 아래에서 학생을 바로 옮길 수 있어요' : '주제를 정하고 학생을 배정한 뒤 나누기를 눌러요'}</span>
        </div>
        <div className="row" style={{ margin: '12px 0' }}>
          <span className="muted">모둠 수</span>
          <div className="segmented">
            {[3, 4, 5].map((n) => (
              <button key={n} className={groupCount === n ? 'on' : ''} onClick={() => setGroupCount(n)}>{n}개</button>
            ))}
          </div>
        </div>
        {draftKeys.map((k, i) => (
          <div className="topic-row" key={k}>
            <span>{i + 1}모둠</span>
            <input
              value={drafts[i]} maxLength={20} placeholder={`모둠 ${i + 1} 주제 (예: 겨울방학 계획)`}
              onChange={(e) => setDrafts((d) => d.map((v, j) => (j === i ? e.target.value : v)))}
            />
          </div>
        ))}
        <label className="switch-row">
          <input type="checkbox" className="switch" checked={selfSel} onChange={(e) => toggleSelf(e.target.checked)} />
          학생이 스스로 모둠 고르기 허용
        </label>
        <div className="row" style={{ marginTop: 10 }}>
          <button onClick={randomAssign} disabled={approved.length === 0}>🎲 무작위 배정</button>
          <button className="primary" onClick={applyGroups}>{live ? '✅ 주제·모둠 수 변경 적용' : '▶ 모둠 나누기!'}</button>
          {live && <button onClick={gather}>🔙 전체방으로 모으기</button>}
        </div>

        <div className="notice-row">
          <input value={notice} maxLength={200} placeholder="모든 방에 보낼 공지 (예: 3분 남았어요)" onChange={(e) => setNotice(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) sendNotice() }} />
          <button className="primary" onClick={sendNotice} disabled={!notice.trim()}>📢 공지 보내기</button>
          <button onClick={clearNotice}>공지 기록 지우기</button>
        </div>
      </div>

      <div className="card">
        <strong>입장한 학생</strong>
        <table><tbody>
          {approved.map(([uid, s]) => {
            const cur = live ? s.status!.room : plan[uid] ?? s.status!.room
            return (
              <tr key={uid}>
                <td><span className={'dot' + (online[uid] ? ' on' : '')} />{s.profile!.num}번 {s.profile!.name}</td>
                <td>
                  <select aria-label={`${s.profile!.num}번 배정`} value={cur} onChange={(e) => moveStudent(uid, e.target.value)}>
                    <option value="all">전체방</option>
                    {activeKeys.map((k) => <option key={k} value={k}>{roomLabel(k)}</option>)}
                  </select>
                  {!live && plan[uid] && plan[uid] !== s.status!.room && <span className="muted"> (나누기 때 이동)</span>}
                </td>
                <td style={{ textAlign: 'right' }}><button className="link" onClick={() => kick(uid)}>내보내기</button></td>
              </tr>
            )
          })}
          {approved.length === 0 && <tr><td className="muted">아직 입장한 학생이 없어요.</td></tr>}
        </tbody></table>
      </div>

      <div className="row" style={{ alignItems: 'center' }}>
        <h2 style={{ margin: '8px 0' }}>👀 모든 방 보기</h2>
        <span className="spacer" />
        <button onClick={() => window.open(`/teacher/popup/?room=${focus}`, 'talkroom-popup', 'width=560,height=860')}>🪟 채팅창 팝업</button>
      </div>
      <div className="grid" style={{ marginBottom: 16 }}>
        {['all', ...(live ? activeKeys : [])].map((k) => (
          <div key={k} role="button" tabIndex={0} className={'room-card' + (focus === k ? ' active' : '') + (isFrozen(k) ? ' iced' : '')}
            onClick={() => setFocus(k)} onKeyDown={(e) => { if (e.key === 'Enter') setFocus(k) }}>
            <h3>{roomLabel(k)} <span className="muted">· {countIn(k)}명</span>
              <button className={'ice-toggle' + (isFrozen(k) ? ' on' : '')} aria-label={`${roomLabel(k)} ${isFrozen(k) ? '녹이기' : '얼리기'}`}
                onClick={(e) => { e.stopPropagation(); toggleFreezeRoom(k) }}>{isFrozen(k) ? '❄️ 녹이기' : '❄️ 얼리기'}</button></h3>
            <div className="mini-log">
              {(msgs[k] ?? []).slice(-5).map((m) => (
                <div className="mini-line" key={m.id}>
                  <b>{m.name}</b> {m.hidden ? <s>{m.text}</s> : m.text}
                </div>
              ))}
              {(msgs[k] ?? []).length === 0 && <span className="muted">대화 없음</span>}
            </div>
          </div>
        ))}
      </div>

      <Chat
        key={focus}
        title={`💬 ${roomLabel(focus)} (교사 · 끼어들기 가능)`}
        messages={msgs[focus] ?? []} meUid={user.uid} onSend={sendT} onHide={hide} canHide
        allowImages onSendImage={sendImageT} getImage={getImageT} board={board} frozen={isFrozen(focus)}
      />
    </main>
  )
}

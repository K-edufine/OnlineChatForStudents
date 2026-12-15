'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { limitToLast, onValue, push, query, ref, remove, serverTimestamp, set } from 'firebase/database'
import { db } from '@/lib/firebase'
import type { Notice, Poll } from '@/lib/util'

// 공지 기록 · 투표 · 말풍선 반응을 한곳에서 다뤄요 (학생 화면과 교사 화면이 같이 써요)
export type Board = {
  uid: string
  canManage: boolean
  notices: Notice[]
  polls: Poll[]
  reactions: Record<string, Record<string, string>> // 메시지id -> (uid -> 반응 code)
  react: (mid: string, code: string | null) => Promise<void>
  postNotice: (text: string, scope?: 'room' | 'all') => Promise<void>
  createPoll: (title: string, body: string, options: string[]) => Promise<void>
  vote: (pid: string, i: number) => Promise<void>
  removePoll: (pid: string) => Promise<void>
}

export function useBoard(code: string, room: string | null, uid: string | undefined, num: string, name: string, canManage = false): Board {
  const label = num === 'T' ? '선생님' : `${num}번 ${name}`
  const [allNotices, setAllNotices] = useState<Notice[]>([])
  const [rawPolls, setRawPolls] = useState<Record<string, any>>({})
  const [votes, setVotes] = useState<Record<string, Record<string, { i: number; by: string }>>>({})
  const [reactions, setReactions] = useState<Record<string, Record<string, string>>>({})
  const base = `rooms/${code}`

  useEffect(() => {
    if (!uid || !code) { setAllNotices([]); return }
    const q = query(ref(db, `${base}/notices`), limitToLast(50))
    return onValue(q, (s) => {
      const a: Notice[] = []
      s.forEach((c) => { a.push({ id: c.key!, ...c.val() }) })
      setAllNotices(a)
    }, () => {})
  }, [uid, code, base])

  useEffect(() => {
    setRawPolls({}); setVotes({}); setReactions({})
    if (!uid || !code || !room) return
    const o = [
      onValue(ref(db, `${base}/polls/${room}`), (s) => setRawPolls(s.val() ?? {}), () => {}),
      onValue(ref(db, `${base}/votes/${room}`), (s) => setVotes(s.val() ?? {}), () => {}),
      onValue(ref(db, `${base}/reactions/${room}`), (s) => setReactions(s.val() ?? {}), () => {}),
    ]
    return () => o.forEach((f) => f())
  }, [uid, code, room, base])

  // 내 방에 보이는 공지: 전체 공지 + 이 방 공지
  const notices = useMemo(() => allNotices.filter((n) => !n.room || n.room === 'all' || n.room === room), [allNotices, room])
  const polls = useMemo<Poll[]>(() => Object.entries(rawPolls).map(([id, p]) => ({
    id, title: p.title, body: p.body ?? '', uid: p.uid, by: p.by, ts: p.ts ?? 0,
    options: Object.entries(p.options ?? {}).sort(([a], [b]) => Number(a) - Number(b)).map(([, v]) => String(v)),
    votes: votes[id] ?? {},
  })).sort((a, b) => b.ts - a.ts), [rawPolls, votes])

  const react = useCallback(async (mid: string, c: string | null) => {
    if (!uid || !room) return
    const r = ref(db, `${base}/reactions/${room}/${mid}/${uid}`)
    if (c === null) await remove(r); else await set(r, c)
  }, [uid, room, base])

  const postNotice = useCallback(async (text: string, scope: 'room' | 'all' = 'room') => {
    const t = text.trim().slice(0, 200)
    if (!t || !room) return
    await push(ref(db, `${base}/notices`), { text: t, ts: serverTimestamp(), by: label, room: scope === 'all' ? 'all' : room })
  }, [room, base, label])

  const createPoll = useCallback(async (title: string, body: string, options: string[]) => {
    if (!uid || !room) return
    const p = push(ref(db, `${base}/polls/${room}`))
    await set(p, { title, body, options, uid, by: label, ts: serverTimestamp() })
    // 대화창에도 알려 줘요
    await push(ref(db, `${base}/messages/${room}`), { uid, num, name, text: `🗳 투표가 올라왔어요: ${title}`.slice(0, 200), ts: serverTimestamp() })
  }, [uid, room, base, label, num, name])

  // 같은 항목을 다시 누르면 투표 취소, 다른 항목을 누르면 바꾸기
  const vote = useCallback(async (pid: string, i: number) => {
    if (!uid || !room) return
    const r = ref(db, `${base}/votes/${room}/${pid}/${uid}`)
    if (votes[pid]?.[uid]?.i === i) await remove(r); else await set(r, { i, by: label })
  }, [uid, room, base, label, votes])

  const removePoll = useCallback(async (pid: string) => {
    if (!room) return
    await remove(ref(db, `${base}/polls/${room}/${pid}`))
    await remove(ref(db, `${base}/votes/${room}/${pid}`)).catch(() => {}) // 학생은 남의 표를 못 지워요(남아도 괜찮아요)
  }, [room, base])

  return { uid: uid ?? '', canManage, notices, polls, reactions, react, postNotice, createPoll, vote, removePoll }
}

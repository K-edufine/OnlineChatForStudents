'use client'
import { useState } from 'react'
import type { Board } from '@/lib/board'

export default function PollPanel({ board, onClose, canCreate = true }: { board: Board; onClose: () => void; canCreate?: boolean }) {
  const [making, setMaking] = useState(canCreate && board.polls.length === 0)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [opts, setOpts] = useState(['', ''])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const clean = opts.map((o) => o.trim()).filter(Boolean)
  const ok = title.trim().length > 0 && clean.length >= 2

  async function submit() {
    if (!ok || busy) return
    setBusy(true); setErr('')
    try { await board.createPoll(title.trim(), body.trim(), clean); setTitle(''); setBody(''); setOpts(['', '']); setMaking(false) }
    catch { setErr('투표를 올릴 수 없어요. 잠시 뒤에 다시 해 볼까요?') }
    finally { setBusy(false) }
  }

  return (
    <div className="overlay" role="dialog" aria-label="투표" onClick={onClose}>
      <div className="sheet-card" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <span>🗳 투표</span>
          <button onClick={onClose} aria-label="닫기">닫기</button>
        </div>
        {!canCreate && <div className="ice-bar" role="status">❄️ 얼어 있는 동안에는 새 투표를 만들 수 없어요. 투표는 할 수 있어요!</div>}
        {canCreate && !making && <button className="primary" style={{ width: '100%' }} onClick={() => setMaking(true)}>➕ 새 투표 만들기</button>}
        {canCreate && making && (
          <div className="poll-form">
            <label>제목</label>
            <input value={title} maxLength={30} placeholder="예: 점심 뭐 먹을까요?" onChange={(e) => setTitle(e.target.value)} />
            <label>내용 (없어도 돼요)</label>
            <textarea value={body} maxLength={200} rows={2} placeholder="투표 설명을 써요" onChange={(e) => setBody(e.target.value)} />
            <label>항목 (2~5개)</label>
            {opts.map((o, i) => (
              <input key={i} value={o} maxLength={30} placeholder={`항목 ${i + 1}`}
                onChange={(e) => setOpts((p) => p.map((v, j) => (j === i ? e.target.value : v)))} />
            ))}
            {err && <div className="err">{err}</div>}
            <div className="row" style={{ marginTop: 10 }}>
              {opts.length < 5 && <button onClick={() => setOpts((p) => [...p, ''])}>항목 추가</button>}
              <span className="spacer" />
              {board.polls.length > 0 && <button onClick={() => setMaking(false)}>취소</button>}
              <button className="primary" disabled={!ok || busy} onClick={submit}>투표 올리기</button>
            </div>
          </div>
        )}
        {board.polls.map((p) => {
          const total = Object.keys(p.votes).length
          const mine = p.votes[board.uid]?.i
          return (
            <div className="poll" key={p.id}>
              <div className="poll-title">{p.title}</div>
              {p.body && <div className="poll-body">{p.body}</div>}
              <div className="poll-by">{p.by} · {total}명 참여</div>
              {p.options.map((o, i) => {
                const names = Object.values(p.votes).filter((v) => v.i === i).map((v) => v.by)
                return (
                  <button key={i} className={'poll-opt' + (mine === i ? ' on' : '')} onClick={() => board.vote(p.id, i)} aria-pressed={mine === i}>
                    <span className="poll-bar" style={{ width: total ? `${(names.length / total) * 100}%` : 0 }} />
                    <span className="poll-line"><b>{mine === i ? '✅ ' : ''}{o}</b><span>{names.length}표</span></span>
                    {names.length > 0 && <span className="poll-names">{names.join(', ')}</span>}
                  </button>
                )
              })}
              {(board.canManage || p.uid === board.uid) && (
                <button className="link" onClick={() => { if (confirm('이 투표를 지울까요?')) board.removePoll(p.id) }}>🗑 투표 지우기</button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing'

const TEACHER = 'TEACHER_EMAIL@example.com'
const C = 'ABC123'
let env
const teacher = () => env.authenticatedContext('t1', { email: TEACHER }).database()
const stu = (uid) => env.authenticatedContext(uid).database()
const anon = () => env.unauthenticatedContext().database()

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-talkroom',
    database: { rules: fs.readFileSync('database.rules.json', 'utf8'), host: '127.0.0.1', port: 9000 },
  })
})
after(async () => env.cleanup())

const SV = { '.sv': 'timestamp' }
const profile = (num, name) => ({ num, name, joinedAt: SV })
const msg = (uid, text, num = '7', name = '지우') => ({ uid, num, name, text, ts: SV })

test('setup: 교사는 방을 만들 수 있다', async () => {
  await assertSucceeds(teacher().ref(`rooms/${C}/meta`).set({ state: 'open', createdAt: Date.now(), requireApproval: true }))
})

test('교사가 아닌 사용자는 방을 만들거나 덮어쓸 수 없다', async () => {
  await assertFails(stu('s1').ref(`rooms/ZZZ999/meta`).set({ state: 'open', createdAt: Date.now() }))
  await assertFails(stu('s1').ref(`rooms/${C}/meta/state`).set('closed'))
  await assertFails(anon().ref(`rooms/${C}/meta`).get())
})

test('방 목록 전체는 학생이 조회할 수 없다', async () => {
  await assertFails(stu('s1').ref('rooms').get())
  await assertFails(stu('s1').ref(`rooms/${C}`).get())
  await assertFails(stu('s1').ref(`rooms/${C}/students`).get())
})

test('존재하지 않는(닫힌) 방에는 입장 요청을 못 한다', async () => {
  await assertFails(stu('s1').ref(`rooms/NOPE00/students/s1/profile`).set(profile('7', '지우')))
})

test('학생은 입장 요청(profile)만 쓸 수 있고, 상태(status)는 못 쓴다', async () => {
  await assertSucceeds(stu('s1').ref(`rooms/${C}/students/s1/profile`).set(profile('7', '지우')))
  await assertFails(stu('s1').ref(`rooms/${C}/students/s1/status`).set({ approved: true, room: 'all' }))
  await assertFails(stu('s1').ref(`rooms/${C}/students/s2/profile`).set(profile('8', '민수')))
})

test('profile 검증: 이름 길이·잘못된 필드 거부', async () => {
  await assertFails(stu('s9').ref(`rooms/${C}/students/s9/profile`).set(profile('7', '아주아주아주긴이름입니다')))
  await assertFails(stu('s9').ref(`rooms/${C}/students/s9/profile`).set({ ...profile('7', '지우'), extra: 1 }))
})

test('승인 전 학생은 메시지를 읽지도 쓰지도 못한다', async () => {
  await assertFails(stu('s1').ref(`rooms/${C}/messages/all`).get())
  await assertFails(stu('s1').ref(`rooms/${C}/messages/all`).push(msg('s1', '안녕')))
})

test('교사가 승인하면 학생은 전체방에서 읽고 쓸 수 있다', async () => {
  await assertSucceeds(teacher().ref(`rooms/${C}/students/s1/status`).set({ approved: true, room: 'all' }))
  await assertSucceeds(stu('s1').ref(`rooms/${C}/messages/all`).push(msg('s1', '안녕하세요 😊')))
  const snap = await assertSucceeds(stu('s1').ref(`rooms/${C}/messages/all`).get())
  assert.equal(Object.keys(snap.val()).length, 1)
})

test('메시지 검증: 남의 uid로 보내기, 빈 글, 200자 초과 거부', async () => {
  await assertFails(stu('s1').ref(`rooms/${C}/messages/all`).push(msg('s2', '나는 s2')))
  await assertFails(stu('s1').ref(`rooms/${C}/messages/all`).push(msg('s1', '')))
  await assertFails(stu('s1').ref(`rooms/${C}/messages/all`).push(msg('s1', 'a'.repeat(201))))
  await assertFails(stu('s1').ref(`rooms/${C}/messages/all`).push({ ...msg('s1', '시간조작'), ts: 12345 }))
})

test('학생은 승인된 방(all) 밖은 읽지도 쓰지도 못한다', async () => {
  await assertFails(stu('s1').ref(`rooms/${C}/messages/g1`).get())
  await assertFails(stu('s1').ref(`rooms/${C}/messages/g1`).push(msg('s1', '몰래')))
})

test('학생은 자기 방 배정·승인을 바꿀 수 없다', async () => {
  await assertFails(stu('s1').ref(`rooms/${C}/students/s1/status/room`).set('g1'))
  await assertFails(stu('s1').ref(`rooms/${C}/students/s1/profile`).set(profile('1', '바꿈')))
})

test('모둠 이동: 교사가 g1로 보내면 g1만 보인다', async () => {
  await assertSucceeds(teacher().ref(`rooms/${C}/students/s1/status`).set({ approved: true, room: 'g1' }))
  await assertSucceeds(stu('s1').ref(`rooms/${C}/messages/g1`).push(msg('s1', '모둠방이에요')))
  await assertFails(stu('s1').ref(`rooms/${C}/messages/all`).get())
  await assertFails(stu('s1').ref(`rooms/${C}/messages/all`).push(msg('s1', '이전방')))
})

test('다른 학생 s3는 g1을 못 본다', async () => {
  await assertSucceeds(stu('s3').ref(`rooms/${C}/students/s3/profile`).set(profile('3', '하늘')))
  await assertSucceeds(teacher().ref(`rooms/${C}/students/s3/status`).set({ approved: true, room: 'g2' }))
  await assertFails(stu('s3').ref(`rooms/${C}/messages/g1`).get())
})

test('학생은 남의 메시지를 고치거나 지울 수 없다', async () => {
  const snap = await teacher().ref(`rooms/${C}/messages/g1`).get()
  const id = Object.keys(snap.val())[0]
  await assertFails(stu('s1').ref(`rooms/${C}/messages/g1/${id}/text`).set('수정'))
  await assertFails(stu('s1').ref(`rooms/${C}/messages/g1/${id}`).remove())
})

test('교사는 모든 방을 읽고, 메시지를 숨기고, 끼어들 수 있다', async () => {
  await assertSucceeds(teacher().ref(`rooms/${C}/messages/g1`).get())
  const snap = await teacher().ref(`rooms/${C}/messages/g1`).get()
  const id = Object.keys(snap.val())[0]
  await assertSucceeds(teacher().ref(`rooms/${C}/messages/g1/${id}/hidden`).set(true))
  await assertSucceeds(teacher().ref(`rooms/${C}/messages/g1`).push(msg('t1', '선생님도 있어요', 'T', '선생님')))
})

test('모둠 주제: 교사만 설정하고 형식을 검증한다', async () => {
  await assertSucceeds(teacher().ref(`rooms/${C}/meta/topics`).set({ g1: '겨울방학 계획', g2: '추천하는 책', g3: '좋아하는 음식' }))
  await assertFails(teacher().ref(`rooms/${C}/meta/topics`).set({ g9: 'x' }))
  await assertFails(teacher().ref(`rooms/${C}/meta/topics`).set({ g1: '' }))
  await assertFails(teacher().ref(`rooms/${C}/meta/topics`).set({ g1: 'a'.repeat(21) }))
  await assertFails(stu('s1').ref(`rooms/${C}/meta/topics`).set({ g1: '해킹' }))
  await assertFails(stu('s1').ref(`rooms/${C}/meta/selfSelect`).set(true))
  await assertSucceeds(teacher().ref(`rooms/${C}/meta/phase`).set('groups'))
  await assertFails(teacher().ref(`rooms/${C}/meta/phase`).set('weird'))
})

test('selfSelect가 꺼져 있으면 학생이 스스로 이동할 수 없다', async () => {
  await assertFails(stu('s1').ref(`rooms/${C}/students/s1/status/room`).set('g2'))
})

test('selfSelect를 켜면 주제가 있는 모둠으로만 이동할 수 있다', async () => {
  await assertSucceeds(teacher().ref(`rooms/${C}/meta/selfSelect`).set(true))
  await assertSucceeds(stu('s1').ref(`rooms/${C}/students/s1/status/room`).set('g2'))
  await assertFails(stu('s1').ref(`rooms/${C}/students/s1/status/room`).set('g5'))
  await assertFails(stu('s1').ref(`rooms/${C}/students/s1/status/room`).set('all'))
  await assertFails(stu('s1').ref(`rooms/${C}/students/s1/status/room`).set('g12'))
  await assertFails(stu('s1').ref(`rooms/${C}/students/s1/status/approved`).set(false))
  await assertSucceeds(stu('s1').ref(`rooms/${C}/messages/g2`).push(msg('s1', '2모둠으로 왔어요')))
  await assertFails(stu('s1').ref(`rooms/${C}/messages/g1`).get())
})

test('승인 안 된 학생은 selfSelect가 켜져 있어도 이동할 수 없다', async () => {
  await assertSucceeds(stu('s5').ref(`rooms/${C}/students/s5/profile`).set(profile('5', '나래')))
  await assertFails(stu('s5').ref(`rooms/${C}/students/s5/status/room`).set('g1'))
  await assertFails(stu('s5').ref(`rooms/${C}/students/s5/status`).set({ approved: true, room: 'g1' }))
})

test('공지: 교사만 쓰고 승인된 학생만 읽는다', async () => {
  await assertSucceeds(teacher().ref(`rooms/${C}/notices`).push({ text: '3분 남았어요', ts: SV }))
  await assertFails(teacher().ref(`rooms/${C}/notices`).push({ text: 'a'.repeat(201), ts: SV }))
  await assertFails(stu('s1').ref(`rooms/${C}/notices`).push({ text: '가짜 공지', ts: SV }))
  const snap = await assertSucceeds(stu('s1').ref(`rooms/${C}/notices`).get())
  assert.equal(Object.keys(snap.val()).length, 1)
  await assertFails(stu('s5').ref(`rooms/${C}/notices`).get())
  await assertSucceeds(teacher().ref(`rooms/${C}/notices`).remove())
})

const JPG = (n = 100) => 'data:image/jpeg;base64,' + 'A'.repeat(n)
const newKey = (db, path) => db.ref(path).push().key

test('사진: 허용 스위치가 꺼져 있으면 학생은 올릴 수 없다', async () => {
  const k = newKey(stu('s1'), `rooms/${C}/images/g2`)
  await assertFails(stu('s1').ref(`rooms/${C}/images/g2/${k}`).set(JPG()))
  await assertFails(stu('s1').ref(`rooms/${C}/meta/allowImages`).set(true))
})

test('사진: 허용하면 자기 방에만, jpeg 형식과 크기 제한을 지켜 올릴 수 있다', async () => {
  await assertSucceeds(teacher().ref(`rooms/${C}/meta/allowImages`).set(true))
  const k = newKey(stu('s1'), `rooms/${C}/images/g2`)
  await assertSucceeds(stu('s1').ref(`rooms/${C}/images/g2/${k}`).set(JPG()))
  await assertFails(stu('s1').ref(`rooms/${C}/images/g2/${k}`).set(JPG(200)))            // 덮어쓰기 금지
  await assertFails(stu('s1').ref(`rooms/${C}/images/g1/${newKey(stu('s1'), 'x')}`).set(JPG())) // 다른 방
  await assertFails(stu('s1').ref(`rooms/${C}/images/g2/png1`).set('data:image/png;base64,AAAA'))
  await assertFails(stu('s1').ref(`rooms/${C}/images/g2/big1`).set(JPG(180000)))        // 크기 초과
  await assertFails(stu('s1').ref(`rooms/${C}/images/g2/obj1`).set({ a: 1 }))
  await assertFails(stu('s5').ref(`rooms/${C}/images/all/s5x`).set(JPG()))              // 미승인
})

test('사진 메시지: 사진 데이터가 있어야 img:true를 쓸 수 있다', async () => {
  await assertFails(stu('s1').ref(`rooms/${C}/messages/g2/nodata`).set({ ...msg('s1', '📷 사진'), img: true }))
  const k = newKey(stu('s1'), `rooms/${C}/images/g2`)
  await assertSucceeds(stu('s1').ref(`rooms/${C}/images/g2/${k}`).set(JPG()))
  await assertSucceeds(stu('s1').ref(`rooms/${C}/messages/g2/${k}`).set({ ...msg('s1', '📷 사진'), img: true }))
  await assertFails(stu('s1').ref(`rooms/${C}/messages/g2/${k}x`).set({ ...msg('s1', '가짜'), img: false }))
  // 읽기: 같은 방 학생은 가능, 다른 방/미승인은 불가
  await assertSucceeds(stu('s3').ref(`rooms/${C}/images/g2/${k}`).get())
  await assertFails(stu('s5').ref(`rooms/${C}/images/g2/${k}`).get())
  await assertFails(stu('s3').ref(`rooms/${C}/images/g2`).set(null))
  // 교사: 읽기, 삭제(숨기기 때)
  await assertSucceeds(teacher().ref(`rooms/${C}/images/g2/${k}`).get())
  await assertSucceeds(teacher().ref(`rooms/${C}/images/g2/${k}`).remove())
})

test('사진: 교사는 스위치와 상관없이 어느 방에나 올릴 수 있고, 끄면 학생은 못 올린다', async () => {
  await assertSucceeds(teacher().ref(`rooms/${C}/images/all/tphoto`).set(JPG()))
  await assertSucceeds(teacher().ref(`rooms/${C}/meta/allowImages`).set(false))
  const k = newKey(stu('s1'), `rooms/${C}/images/g2`)
  await assertFails(stu('s1').ref(`rooms/${C}/images/g2/${k}`).set(JPG()))
})

test('자동 입장: 승인 요구를 끄면 학생이 스스로 전체방에 들어올 수 있다', async () => {
  // 승인 요구가 켜져 있으면 스스로 입장 못 함
  await assertSucceeds(stu('s20').ref(`rooms/${C}/students/s20/profile`).set(profile('20', '하늘')))
  await assertFails(stu('s20').ref(`rooms/${C}/students/s20/status`).set({ approved: true, room: 'all' }))
  await assertSucceeds(teacher().ref(`rooms/${C}/meta/requireApproval`).set(false))
  // 프로필이 없으면 못 들어옴, 전체방(all)으로만, 한 번만
  await assertFails(stu('s21').ref(`rooms/${C}/students/s21/status`).set({ approved: true, room: 'all' }))
  await assertFails(stu('s20').ref(`rooms/${C}/students/s20/status`).set({ approved: true, room: 'g1' }))
  await assertFails(stu('s20').ref(`rooms/${C}/students/s20/status`).set({ approved: false, room: 'all' }))
  await assertSucceeds(stu('s20').ref(`rooms/${C}/students/s20/status`).set({ approved: true, room: 'all' }))
  await assertSucceeds(stu('s20').ref(`rooms/${C}/messages/all`).push(msg('s20', '안녕', '20', '하늘')))
  // 이미 있는 상태는 학생이 덮어쓸 수 없다(모둠 이동 포함)
  await assertFails(stu('s20').ref(`rooms/${C}/students/s20/status`).set({ approved: true, room: 'all' }))
  await assertFails(stu('s20').ref(`rooms/${C}/students/s20/status/approved`).set(false))
  // 남의 상태는 못 쓴다
  await assertSucceeds(stu('s22').ref(`rooms/${C}/students/s22/profile`).set(profile('22', '바다')))
  await assertFails(stu('s20').ref(`rooms/${C}/students/s22/status`).set({ approved: true, room: 'all' }))
  // 교사가 내보내면(삭제) 상태도 사라지고, 다시 들어올 수 있다
  await assertSucceeds(teacher().ref(`rooms/${C}/students/s20`).remove())
  await assertSucceeds(stu('s20').ref(`rooms/${C}/students/s20/profile`).set(profile('20', '하늘')))
  await assertSucceeds(stu('s20').ref(`rooms/${C}/students/s20/status`).set({ approved: true, room: 'all' }))
  await assertSucceeds(stu('s22').ref(`rooms/${C}/students/s22/status`).set({ approved: true, room: 'all' }))
})

test('승인 요구를 다시 켜면 자동 입장이 막힌다', async () => {
  await assertSucceeds(teacher().ref(`rooms/${C}/meta/requireApproval`).set(true))
  await assertSucceeds(stu('s23').ref(`rooms/${C}/students/s23/profile`).set(profile('23', '구름')))
  await assertFails(stu('s23').ref(`rooms/${C}/students/s23/status`).set({ approved: true, room: 'all' }))
  await assertSucceeds(teacher().ref(`rooms/${C}/meta/requireApproval`).set(false))
})

test('학생 공지: 승인된 학생이 자기 방에만 올릴 수 있다', async () => {
  const ok = { text: '모두 보세요', ts: SV, by: '20번 하늘', room: 'all' }
  await assertSucceeds(stu('s20').ref(`rooms/${C}/notices`).push(ok))
  await assertFails(stu('s20').ref(`rooms/${C}/notices`).push({ ...ok, room: 'g1' }))
  await assertFails(stu('s20').ref(`rooms/${C}/notices`).push({ text: '방 없음', ts: SV }))
  await assertFails(stu('s20').ref(`rooms/${C}/notices`).push({ ...ok, text: '' }))
  await assertFails(stu('s20').ref(`rooms/${C}/notices`).push({ ...ok, room: 'g9' }))
  await assertFails(stu('s23').ref(`rooms/${C}/notices`).push(ok)) // 승인 안 됨
  const id = (await stu('s20').ref(`rooms/${C}/notices`).get()).val()
  const k = Object.keys(id)[0]
  await assertFails(stu('s20').ref(`rooms/${C}/notices/${k}`).remove()) // 지우기는 교사만
  await assertSucceeds(teacher().ref(`rooms/${C}/notices`).push({ text: '교사 공지', ts: SV, by: '선생님', room: 'all' }))
  await assertSucceeds(teacher().ref(`rooms/${C}/notices`).remove())
})

test('투표: 학생도 만들고, 한 사람이 한 표(바꾸기 가능), 이름이 남는다', async () => {
  const poll = (uid) => ({ title: '점심 뭐 먹지?', body: '하나만 골라요', options: ['김밥', '라면', '떡볶이'], uid, by: '20번 하늘', ts: SV })
  const pk = newKey(stu('s20'), `rooms/${C}/polls/all`)
  await assertFails(stu('s23').ref(`rooms/${C}/polls/all/${pk}`).set(poll('s23'))) // 승인 안 됨
  await assertFails(stu('s20').ref(`rooms/${C}/polls/all/${pk}`).set(poll('s22'))) // 남의 이름
  await assertFails(stu('s20').ref(`rooms/${C}/polls/all/${pk}`).set({ ...poll('s20'), options: ['하나만'] }))
  await assertFails(stu('s20').ref(`rooms/${C}/polls/all/${pk}`).set({ ...poll('s20'), options: ['1', '2', '3', '4', '5', '6'] }))
  await assertFails(stu('s20').ref(`rooms/${C}/polls/all/${pk}`).set({ ...poll('s20'), title: '' }))
  await assertFails(stu('s20').ref(`rooms/${C}/polls/g1/${pk}`).set(poll('s20'))) // 다른 방
  await assertSucceeds(stu('s20').ref(`rooms/${C}/polls/all/${pk}`).set(poll('s20')))
  await assertSucceeds(stu('s22').ref(`rooms/${C}/polls/all`).get())
  await assertFails(stu('s23').ref(`rooms/${C}/polls/all`).get())
  // 투표
  const v = (i, by = '22번 바다') => ({ i, by })
  await assertSucceeds(stu('s22').ref(`rooms/${C}/votes/all/${pk}/s22`).set(v(1)))
  await assertSucceeds(stu('s22').ref(`rooms/${C}/votes/all/${pk}/s22`).set(v(2))) // 바꾸기
  await assertFails(stu('s22').ref(`rooms/${C}/votes/all/${pk}/s22`).set(v(3))) // 없는 항목
  await assertFails(stu('s22').ref(`rooms/${C}/votes/all/${pk}/s22`).set(v(-1)))
  await assertFails(stu('s22').ref(`rooms/${C}/votes/all/${pk}/s20`).set(v(0))) // 남의 표
  await assertFails(stu('s23').ref(`rooms/${C}/votes/all/${pk}/s23`).set(v(0)))
  await assertFails(stu('s22').ref(`rooms/${C}/votes/all/nopoll/s22`).set(v(0))) // 없는 투표
  await assertSucceeds(stu('s20').ref(`rooms/${C}/votes/all/${pk}/s20`).set(v(0, '20번 하늘')))
  await assertSucceeds(stu('s22').ref(`rooms/${C}/votes/all/${pk}/s22`).remove()) // 취소
  const votes = (await stu('s20').ref(`rooms/${C}/votes/all/${pk}`).get()).val()
  assert.deepEqual(Object.keys(votes), ['s20'])
  // 삭제: 만든 사람과 교사만
  await assertFails(stu('s22').ref(`rooms/${C}/polls/all/${pk}`).remove())
  await assertSucceeds(stu('s20').ref(`rooms/${C}/polls/all/${pk}`).remove())
  const pk2 = newKey(teacher(), `rooms/${C}/polls/all`)
  await assertSucceeds(teacher().ref(`rooms/${C}/polls/all/${pk2}`).set(poll('t1')))
  await assertFails(stu('s20').ref(`rooms/${C}/polls/all/${pk2}`).remove())
  await assertSucceeds(teacher().ref(`rooms/${C}/polls/all/${pk2}`).remove())
})

test('말풍선 반응: 자기 이름으로 5가지만, 자기 방에서만', async () => {
  const m = (await stu('s20').ref(`rooms/${C}/messages/all`).push(msg('s20', '반응 테스트', '20', '하늘'))).key
  for (const r of ['up', 'ok', 'heart', 'sad', 'smile']) await assertSucceeds(stu('s22').ref(`rooms/${C}/reactions/all/${m}/s22`).set(r))
  await assertFails(stu('s22').ref(`rooms/${C}/reactions/all/${m}/s22`).set('angry'))
  await assertFails(stu('s22').ref(`rooms/${C}/reactions/all/${m}/s22`).set('👍'))
  await assertFails(stu('s22').ref(`rooms/${C}/reactions/all/${m}/s20`).set('up')) // 남 이름으로
  await assertFails(stu('s23').ref(`rooms/${C}/reactions/all/${m}/s23`).set('up')) // 승인 안 됨
  await assertFails(stu('s22').ref(`rooms/${C}/reactions/g1/${m}/s22`).set('up')) // 다른 방
  await assertSucceeds(stu('s22').ref(`rooms/${C}/reactions/all/${m}/s22`).remove())
  await assertSucceeds(stu('s20').ref(`rooms/${C}/reactions/all/${m}/s20`).set('heart'))
  assert.equal((await stu('s22').ref(`rooms/${C}/reactions/all`).get()).exists(), true)
  await assertFails(stu('s23').ref(`rooms/${C}/reactions/all`).get())
})

test('얼리기: 얼린 방에서는 학생 글·사진·공지·투표 만들기가 막히고, 반응·투표하기는 된다', async () => {
  const D = `rooms/${C}`
  await assertSucceeds(teacher().ref(`${D}/meta/allowImages`).set(true))
  // 투표와 메시지를 미리 만들어 둔다
  const poll = { title: '얼림 전', options: ['가', '나'], uid: 's20', by: '20번 하늘', ts: SV }
  const pk = newKey(stu('s20'), `${D}/polls/all`)
  await assertSucceeds(stu('s20').ref(`${D}/polls/all/${pk}`).set(poll))
  const m = (await stu('s20').ref(`${D}/messages/all`).push(msg('s20', '얼리기 전 글', '20', '하늘'))).key
  // all 방만 얼린다
  await assertSucceeds(teacher().ref(`${D}/meta/frozen`).set({ all: true }))
  await assertFails(stu('s20').ref(`${D}/messages/all`).push(msg('s20', '얼었는데 쓴다', '20', '하늘')))
  const ik = newKey(stu('s20'), `${D}/images/all`)
  await assertFails(stu('s20').ref(`${D}/images/all/${ik}`).set(JPG()))
  await assertFails(stu('s20').ref(`${D}/notices`).push({ text: '얼린 공지', ts: SV, by: '20번 하늘', room: 'all' }))
  const pk2 = newKey(stu('s20'), `${D}/polls/all`)
  await assertFails(stu('s20').ref(`${D}/polls/all/${pk2}`).set({ ...poll, title: '얼린 투표' }))
  // 반응과 투표하기는 허용
  await assertSucceeds(stu('s22').ref(`${D}/reactions/all/${m}/s22`).set('up'))
  await assertSucceeds(stu('s22').ref(`${D}/votes/all/${pk}/s22`).set({ i: 1, by: '22번 바다' }))
  // 교사는 얼려도 말할 수 있다
  await assertSucceeds(teacher().ref(`${D}/messages/all`).push({ uid: 't1', num: 'T', name: '선생님', text: '선생님은 말해요', ts: SV }))
  // 다른 방(g1)은 얼리지 않았으므로 영향 없음: 모둠 방 학생은 쓸 수 있다
  await assertSucceeds(teacher().ref(`${D}/students/s24`).set({ profile: { num: '24', name: '별', joinedAt: SV }, status: { approved: true, room: 'g1' } }))
  await assertSucceeds(stu('s24').ref(`${D}/messages/g1`).push(msg('s24', '모둠은 계속해요', '24', '별')))
  // 모둠 방도 얼리면 막힌다. 형식에 맞지 않는 값은 거부
  await assertSucceeds(teacher().ref(`${D}/meta/frozen/g1`).set(true))
  await assertFails(stu('s24').ref(`${D}/messages/g1`).push(msg('s24', '모둠도 얼음', '24', '별')))
  await assertFails(teacher().ref(`${D}/meta/frozen/g9`).set(true))
  await assertFails(stu('s20').ref(`${D}/meta/frozen/all`).set(false)) // 학생은 못 푼다
  // 풀면 다시 쓸 수 있다
  await assertSucceeds(teacher().ref(`${D}/meta/frozen`).set({ all: false, g1: false }))
  await assertSucceeds(stu('s20').ref(`${D}/messages/all`).push(msg('s20', '풀렸어요', '20', '하늘')))
  await assertSucceeds(stu('s24').ref(`${D}/messages/g1`).push(msg('s24', '모둠도 풀렸어요', '24', '별')))
  await assertSucceeds(teacher().ref(`${D}/polls/all/${pk}`).remove())
})

test('답장: 인용(reply) 형식을 지켜야 하고 40자까지', async () => {
  const D = `rooms/${C}`
  const r = { id: '-abc', num: '7', name: '지우', text: '원래 글' }
  await assertSucceeds(stu('s20').ref(`${D}/messages/all`).push({ ...msg('s20', '답장이에요', '20', '하늘'), reply: r }))
  await assertFails(stu('s20').ref(`${D}/messages/all`).push({ ...msg('s20', '긴 인용', '20', '하늘'), reply: { ...r, text: 'a'.repeat(41) } }))
  await assertFails(stu('s20').ref(`${D}/messages/all`).push({ ...msg('s20', '인용 id 없음', '20', '하늘'), reply: { name: '지우', text: 'x' } }))
  await assertFails(stu('s20').ref(`${D}/messages/all`).push({ ...msg('s20', '이상한 필드', '20', '하늘'), reply: { ...r, evil: 1 } }))
})

test('방 닫기(교사 삭제) 후 데이터가 사라진다', async () => {
  await assertSucceeds(teacher().ref(`rooms/${C}`).remove())
  const snap = await teacher().ref(`rooms/${C}`).get()
  assert.equal(snap.exists(), false)
})

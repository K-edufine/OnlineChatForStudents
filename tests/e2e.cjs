// 에뮬레이터 + 빌드된 앱(port 3100)으로 교사/학생 흐름 검증
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const BASE = 'http://127.0.0.1:3100'

async function main() {
  const r = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'teacher@test.dev', password: 'pass1234', returnSecureToken: true }),
  })
  assert.ok(r.ok, 'teacher signup')
  const browser = await chromium.launch()
  const mk = async () => (await browser.newContext({ viewport: { width: 1000, height: 900 } })).newPage()
  const t = await mk(), s1 = await mk(), s2 = await mk()
  for (const [n, p] of [['t', t], ['s1', s1], ['s2', s2]]) { p.on('pageerror', (e) => console.log('['+n+' pageerror]', e.message)); p.on('console', (m) => { if (m.type() === 'error' || /WARNING/.test(m.text())) console.log('['+n+' console]', m.text().slice(0, 200)) }) }

  // 교사: 로그인, 방 열기
  await t.goto(BASE + '/teacher')
  await t.fill('input[type=email]', 'teacher@test.dev'); await t.fill('input[type=password]', 'pass1234')
  await t.click('text=로그인')
  await t.click('text=방 열기')
  await t.waitForSelector('.code')
  const code = (await t.textContent('.code')).trim()
  assert.match(code, /^[A-Z0-9]{6}$/); console.log('code', code)

  // 잘못된 코드
  await s1.goto(BASE)
  await s1.fill('input[placeholder="ABC123"]', 'ZZZZZZ'); await s1.fill('input[placeholder="7"]', '7'); await s1.fill('input[placeholder="지우"]', '지우')
  await s1.click('text=들어가기')
  await s1.waitForSelector('.err'); console.log('wrong code ->', await s1.textContent('.err'))

  // 학생 2명 입장 요청
  async function join(p, num, name) {
    await p.goto(BASE)
    await p.fill('input[placeholder="ABC123"]', code); await p.fill('input[placeholder="7"]', num); await p.fill('input[placeholder="지우"]', name)
    await p.click('text=들어가기'); await p.waitForSelector('text=선생님이 확인하고 있어요')
  }
  await join(s1, '7', '지우'); await join(s2, '8', '민수')
  await t.waitForSelector('text=7번 지우'); await t.waitForSelector('text=8번 민수')
  console.log('teacher sees pending:', await t.textContent('text=입장 대기'))

  // 승인 전 대화 불가 -> 승인
  await t.click('text=모두 승인')
  await s1.waitForSelector('.chat'); await s2.waitForSelector('.chat')
  console.log('both in chat room')

  // 대화: s1 -> 모두
  await s1.fill('.input-row input', '안녕하세요!'); await s1.click('.emoji >> nth=0'); await s1.click('.input-row button')
  await s2.waitForSelector('text=안녕하세요!😊'); await t.waitForSelector('text=안녕하세요!😊')
  console.log('s1 message reached s2 and teacher')

  // 교사 메시지 + 숨기기
  await t.fill('.input-row input', '선생님도 보고 있어요'); await t.click('.input-row button')
  await s1.waitForSelector('text=선생님도 보고 있어요', { timeout: 8000 }).catch(async (e) => {
    console.log('--- teacher body:', (await t.locator('body').innerText()).slice(0,500))
    console.log('--- s1 body:', (await s1.locator('body').innerText()).slice(0,500))
    throw e
  })
  await s2.fill('.input-row input', '숨겨질 메시지'); await s2.click('.input-row button')
  await t.waitForSelector('text=숨겨질 메시지')
  await t.locator('.msg', { hasText: '숨겨질 메시지' }).locator('text=숨기기').click()
  await s1.waitForSelector('text=선생님이 숨긴 메시지예요')
  assert.equal(await s1.locator('text=숨겨질 메시지').count(), 0)
  console.log('hide works')

  // 내보내기: s2가 입장 화면으로 돌아가 안내를 본다
  await t.locator('tr', { hasText: '8번 민수' }).locator('text=내보내기').click()
  await s2.waitForSelector('text=선생님이 대화방에서 내보냈어요')
  console.log('kick works')

  // 학생 새로고침 -> 이어서 입장
  await s1.reload(); await s1.waitForSelector('.chat'); await s1.waitForSelector('text=안녕하세요!😊')
  console.log('student reload resumes')

  // 방 닫기
  t.on('dialog', (d) => d.accept())
  await t.click('text=방 닫기')
  await s1.waitForSelector('text=오늘 대화는 여기까지')
  const left = await fetch('http://127.0.0.1:9000/rooms.json?ns=demo-talkroom', { headers: { Authorization: 'Bearer owner' } }).then((x) => x.json())
  assert.equal(left, null); console.log('room closed, DB empty')
  await t.screenshot({ path: process.env.SHOT || 'teacher.png' })
  await browser.close()
  console.log('E2E PASS')
}
main().catch((e) => { console.error('E2E FAIL', e); process.exit(1) })

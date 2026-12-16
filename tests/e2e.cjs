// 에뮬레이터 + 빌드된 앱(port 3100)으로 교사/학생 흐름 검증
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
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
  t.on('dialog', (d) => d.accept())
  await t.waitForTimeout(600)
  await t.getByLabel('입장 승인 받기').check() // 승인 흐름부터 확인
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
  await s1.fill('.input-row input', '안녕하세요!'); await s1.click('.emoji[aria-label="그림말 😊"]'); await s1.click('.input-row button')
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
  // 탭을 닫았다 다시 열어(세션 정보 없음) 같은 코드로 들어와도 오류 없이 이어진다
  await s1.evaluate(() => sessionStorage.clear()); await s1.goto(BASE)
  await s1.fill('input[placeholder="ABC123"]', code); await s1.fill('input[placeholder="7"]', '7'); await s1.fill('input[placeholder="지우"]', '지우')
  await s1.click('text=들어가기'); await s1.waitForSelector('.chat', { timeout: 8000 })
  console.log('re-entry after closing tab resumes')

  // ===== 2단계: 모둠 =====
  // s2 재입장 + 승인
  await s2.click('text=들어가기'); await s2.waitForSelector('text=선생님이 확인하고 있어요')
  await t.locator('tr', { hasText: '8번 민수' }).getByRole('button', { name: '승인' }).click()
  await s2.waitForSelector('.chat')

  // 직접 배정: 주제 3개 입력, 7번→1모둠, 8번→2모둠
  const topicInputs = t.locator('.topic-row input')
  await topicInputs.nth(0).fill('겨울방학'); await topicInputs.nth(1).fill('추천책'); await topicInputs.nth(2).fill('좋아하는음식')
  await t.locator('tr', { hasText: '7번 지우' }).locator('select').selectOption('g1')
  await t.locator('tr', { hasText: '8번 민수' }).locator('select').selectOption('g2')
  await s1.waitForTimeout(500)
  assert.equal(await s1.locator('.chat-title', { hasText: '전체 대화방' }).count(), 1, '나누기 전에는 아직 전체방')
  await t.getByRole('button', { name: '모둠 나누기!' }).click()
  await s1.waitForSelector('.chat-title:has-text("1모둠 · 겨울방학")')
  await s2.waitForSelector('.chat-title:has-text("2모둠 · 추천책")')
  console.log('manual assignment moved students')

  // 모둠 간 격리 + 교사 모니터링 + 끼어들기
  await s1.fill('.input-row input', '일모둠 비밀'); await s1.click('.input-row button')
  await t.waitForSelector('.room-card:has-text("일모둠 비밀")')
  await s2.waitForTimeout(600)
  assert.equal(await s2.locator('text=일모둠 비밀').count(), 0)
  await t.locator('.room-card', { hasText: '1모둠' }).click()
  await t.fill('.input-row input', '선생님이 1모둠에 왔어요'); await t.click('.input-row button')
  await s1.waitForSelector('text=선생님이 1모둠에 왔어요')
  assert.equal(await s2.locator('text=선생님이 1모둠에 왔어요').count(), 0)
  console.log('group isolation + teacher intervene ok')

  // 공지
  await t.fill('.notice-row input', '3분 남았어요'); await t.getByRole('button', { name: '공지 보내기' }).click()
  await s1.waitForSelector('.banner:has-text("3분 남았어요")'); await s2.waitForSelector('.banner:has-text("3분 남았어요")')
  await t.getByRole('button', { name: '공지 기록 지우기' }).click()
  await s1.waitForSelector('.banner', { state: 'detached' })
  console.log('notice ok')

  // ===== 사진·그림 =====
  assert.equal(await s1.getByRole('button', { name: '📷 사진' }).count(), 0, '스위치가 꺼져 있으면 버튼이 없다')
  await t.getByLabel('사진·그림 보내기 허용').check()
  await s1.getByRole('button', { name: '📷 사진' }).waitFor()
  await s1.getByRole('button', { name: '🎨 그림' }).waitFor()
  // 큰 사진(2400x1800 PNG)을 올리면 줄어서 올라간다
  const b64 = await s1.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 2400; c.height = 1800
    const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 2400, 1800)
    g.addColorStop(0, '#ff4f9a'); g.addColorStop(1, '#2f8bff'); x.fillStyle = g; x.fillRect(0, 0, 2400, 1800)
    for (let i = 0; i < 3000; i++) { x.fillStyle = `hsl(${Math.random() * 360},80%,60%)`; x.fillRect(Math.random() * 2400, Math.random() * 1800, 30, 30) }
    return c.toDataURL('image/png').split(',')[1]
  })
  await s1.locator('input[type=file]').setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') })
  await t.locator('.chat').scrollIntoViewIfNeeded() // 사진은 화면에 보일 때 불러와요
  await t.waitForSelector('.chat img.msg-img')
  const dim = await t.locator('.chat img.msg-img').first().evaluate((i) => ({ w: i.naturalWidth, h: i.naturalHeight, len: i.src.length }))
  assert.ok(dim.w > 0 && dim.w <= 800 && dim.len <= 150000, 'resized: ' + JSON.stringify(dim))
  await s1.waitForSelector('.chat img.msg-img')
  assert.equal(await s2.locator('img.msg-img').count(), 0, '다른 모둠에는 안 보인다')
  await s1.locator('.chat img.msg-img').first().click()
  await s1.waitForSelector('.overlay img.zoom-img'); await s1.locator('.overlay').click(); await s1.waitForSelector('.overlay', { state: 'detached' })
  console.log('photo upload + resize + zoom ok', JSON.stringify(dim))
  // 그림판
  await s1.getByRole('button', { name: '🎨 그림' }).click()
  const cvs = s1.locator('.draw-canvas'); await cvs.waitFor()
  const box = await cvs.boundingBox()
  await s1.mouse.move(box.x + 40, box.y + 40); await s1.mouse.down()
  await s1.mouse.move(box.x + 200, box.y + 150, { steps: 8 }); await s1.mouse.move(box.x + 300, box.y + 60, { steps: 8 }); await s1.mouse.up()
  await s1.locator('.drawpad button.primary').click()
  await t.waitForFunction(() => document.querySelectorAll('.chat img.msg-img').length >= 2)
  console.log('drawing ok')
  // 숨기기: 사진 메시지가 숨겨지고 학생 화면에서도 사라진다
  await t.locator('.msg', { has: t.locator('img.msg-img') }).first().locator('text=숨기기').click()
  await s1.waitForFunction(() => document.querySelectorAll('.chat img.msg-img').length === 1)
  console.log('hide image ok')
  // 스위치를 끄면 학생 버튼이 사라지고, 교사는 계속 보낼 수 있다
  await t.getByLabel('사진·그림 보내기 허용').uncheck()
  await s1.getByRole('button', { name: '📷 사진' }).waitFor({ state: 'detached' })
  await t.locator('input[type=file]').setInputFiles({ name: 'small.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') })
  await s1.waitForFunction(() => document.querySelectorAll('.chat img.msg-img').length === 2)
  console.log('switch off + teacher photo ok')

  // 학생 스스로 이동 + 교사 조정
  await t.getByLabel('학생이 스스로 모둠 고르기 허용').check()
  await s1.waitForSelector('text=모둠을 골라요')
  await s1.getByRole('button', { name: '2모둠 추천책' }).click()
  await s1.waitForSelector('.chat-title:has-text("2모둠 · 추천책")')
  await s1.fill('.input-row input', '2모둠 합류'); await s1.click('.input-row button')
  await s2.waitForSelector('text=2모둠 합류')
  await t.locator('tr', { hasText: '7번 지우' }).locator('select').selectOption('g3')
  await s1.waitForSelector('.chat-title:has-text("3모둠 · 좋아하는음식")')
  await t.getByLabel('학생이 스스로 모둠 고르기 허용').uncheck()
  await s1.waitForSelector('text=모둠을 골라요', { state: 'detached' })
  console.log('self-select + teacher adjust ok')

  // 무작위 재배정: 두 학생이 서로 다른 모둠
  await t.getByRole('button', { name: '무작위 배정' }).click()
  await s1.waitForTimeout(1200)
  const t1 = await s1.locator('.chat-title').textContent(), t2 = await s2.locator('.chat-title').textContent()
  assert.ok(t1.includes('모둠 ·') && t2.includes('모둠 ·') && t1 !== t2, `random: ${t1} / ${t2}`)
  console.log('random assign ok:', t1, '/', t2)

  if (process.env.SHOT_MID) await t.screenshot({ path: process.env.SHOT_MID, fullPage: true })
  // 전체방으로 모으기
  await t.getByRole('button', { name: '전체방으로 모으기' }).click()
  await s1.waitForSelector('.chat-title:has-text("전체 대화방")'); await s2.waitForSelector('.chat-title:has-text("전체 대화방")')
  console.log('gather ok')

  // ===== 자동 입장 · 반응 · 꾹 눌러 공지 · 투표 · 교사 화면 스크롤 =====
  await t.getByLabel('입장 승인 받기').uncheck()
  await t.waitForTimeout(400)
  const s3 = await mk()
  await s3.goto(BASE)
  await s3.fill('input[placeholder="ABC123"]', code); await s3.fill('input[placeholder="7"]', '9'); await s3.fill('input[placeholder="지우"]', '하늘')
  await s3.click('text=들어가기'); await s3.waitForSelector('.chat', { timeout: 8000 })
  assert.equal(await s3.locator('text=선생님이 확인하고 있어요').count(), 0)
  await t.waitForSelector('tr:has-text("9번 하늘") .dot.on')
  console.log('auto enter ok (green dot on)')
  assert.ok(await s1.locator('.emoji[aria-label="그림말 👋"]').count() === 1, 'wave emoji')

  const sendAs = async (p, text) => { await p.fill('.input-row input', text); await p.click('.input-row button') }
  const longPress = async (p, text) => {
    const box = await p.locator('.msg', { hasText: text }).locator('.bubble').first().boundingBox()
    await p.mouse.move(box.x + 12, box.y + 12); await p.mouse.down(); await p.waitForTimeout(700); await p.mouse.up()
    await p.waitForSelector('.react-pick')
  }
  // 교사 화면이 새 메시지에 끌려 내려가지 않는다
  await t.getByRole('button', { name: '대화 내려받기' }).scrollIntoViewIfNeeded()
  await t.evaluate(() => window.scrollTo(0, 120)); const y0 = await t.evaluate(() => window.scrollY)
  for (let i = 0; i < 3; i++) await sendAs(s1, '스크롤 확인 ' + i)
  await t.waitForSelector('text=스크롤 확인 2'); await t.waitForTimeout(300)
  assert.equal(await t.evaluate(() => window.scrollY), y0, 'teacher page must not jump')
  console.log('teacher page scroll stays')

  // 반응
  await sendAs(s1, '반응 테스트'); await s2.waitForSelector('.msg:has-text("반응 테스트")')
  await longPress(s2, '반응 테스트'); await s2.click('.react-btn[aria-label="확인했어요"]')
  await s1.waitForSelector('.msg:has-text("반응 테스트") .react:has-text("✅ 1")')
  await longPress(s3, '반응 테스트'); await s3.click('.react-btn[aria-label="좋아요"]')
  await s1.waitForSelector('.msg:has-text("반응 테스트") .react:has-text("👍 1")')
  await s1.locator('.msg:has-text("반응 테스트") .react:has-text("✅ 1")').click() // 칩을 눌러 같은 반응 하기
  await s1.waitForSelector('.msg:has-text("반응 테스트") .react:has-text("✅ 2")')
  await t.waitForSelector('.msg:has-text("반응 테스트") .react:has-text("✅ 2")')
  console.log('reactions ok')

  // 꾹 눌러 공지 (학생도 가능) + 지난 공지 보기
  await longPress(s2, '반응 테스트'); await s2.click('text=공지로 올리기')
  await s1.waitForSelector('.banner:has-text("반응 테스트")'); await t.waitForSelector('.banner:has-text("반응 테스트")')
  await sendAs(s3, '두번째 공지예요'); await s1.waitForSelector('.msg:has-text("두번째 공지예요")')
  await longPress(s1, '두번째 공지예요'); await s1.click('text=공지로 올리기')
  await s2.waitForSelector('.banner:has-text("두번째 공지예요")')
  assert.equal(await s2.locator('.banner:has-text("반응 테스트")').count(), 0, 'old notice moves out of banner')
  await s2.click('.banner'); await s2.waitForSelector('.notice-item:has-text("반응 테스트")')
  assert.ok((await s2.locator('.notice-item').count()) === 2)
  await s2.click('.sheet-head button')
  console.log('long-press notice + history ok')

  // 투표: 제목/내용/항목
  await s1.click('.title-btn')
  await s1.fill('input[placeholder="예: 점심 뭐 먹을까요?"]', '점심 메뉴'); await s1.fill('textarea', '하나만 골라요')
  await s1.fill('input[placeholder="항목 1"]', '김밥'); await s1.fill('input[placeholder="항목 2"]', '라면')
  await s1.click('text=투표 올리기'); await s1.waitForSelector('.poll-title:has-text("점심 메뉴")')
  await s2.waitForSelector('.msg:has-text("투표가 올라왔어요")'); await s2.waitForSelector('.title-btn .dot-badge')
  await s2.click('.title-btn'); await s2.waitForSelector('.poll-body:has-text("하나만 골라요")')
  await s2.click('.poll-opt:has-text("김밥")')
  await s1.click('.poll-opt:has-text("김밥")'); await s1.waitForSelector('.poll-opt:has-text("김밥") .poll-names')
  const names = await s1.locator('.poll-opt:has-text("김밥") .poll-names').textContent()
  assert.ok(names.includes('7번 지우') && /8번/.test(names), 'voter names: ' + names)
  await s1.click('.poll-opt:has-text("라면")') // 바꾸기
  await s1.waitForSelector('.poll-opt:has-text("라면") .poll-names:has-text("7번 지우")')
  assert.equal(await s1.locator('.poll-opt:has-text("김밥") .poll-names:has-text("7번 지우")').count(), 0)
  await s2.waitForSelector('.poll-opt:has-text("라면") .poll-names:has-text("7번 지우")')
  console.log('poll ok:', names)
  await s1.click('.sheet-head button'); await s2.click('.sheet-head button')

  // 교사 화면: 내보내기는 확인창 뒤에 실행 + 투표 삭제
  await t.click('.title-btn'); await t.click('text=투표 지우기'); await t.waitForSelector('.poll', { state: 'detached' })
  await t.click('.sheet-head button')
  console.log('teacher deletes poll ok')

  // 답장
  await longPress(s2, '반응 테스트'); await s2.click('text=답장하기')
  await s2.waitForSelector('.reply-bar:has-text("반응 테스트")')
  await s2.fill('.input-row input', '답장입니다'); await s2.press('.input-row input', 'Enter')
  await s1.waitForSelector('.msg:has-text("답장입니다") .quote:has-text("반응 테스트")')
  await t.waitForSelector('.msg:has-text("답장입니다") .quote:has-text("반응 테스트")', { state: 'attached' })
  assert.equal(await s2.locator('.reply-bar').count(), 0, 'reply bar closes after send')
  await s1.locator('.msg:has-text("답장입니다") .quote').click()
  await s1.waitForSelector('.msg.flash')
  console.log('reply ok')

  // 대화 얼리기: 전체 -> 방별
  await t.getByLabel('대화 얼리기').check()
  await s1.waitForSelector('.ice-bar'); await s2.waitForSelector('.ice-bar')
  assert.equal(await s1.locator('.input-row input').isDisabled(), true)
  assert.equal(await t.locator('.input-row input').isDisabled(), false, 'teacher can talk while frozen')
  await s1.locator('.msg:has-text("반응 테스트") .react').first().click() // 반응은 허용
  await sendAs(t, '얼린 동안 선생님 말씀'); await s1.waitForSelector('text=얼린 동안 선생님 말씀')
  await longPress(s1, '반응 테스트'); assert.equal(await s1.locator('text=공지로 올리기').count(), 0, 'no notice while frozen')
  assert.equal(await s1.locator('text=답장하기').count(), 0); await s1.click('text=닫기')
  await t.getByLabel('대화 얼리기').uncheck()
  await s1.waitForSelector('.ice-bar', { state: 'detached' }); assert.equal(await s1.locator('.input-row input').isDisabled(), false)
  await t.locator('.room-card', { hasText: '전체방' }).getByRole('button', { name: /얼리기/ }).click() // 방별
  await s2.waitForSelector('.ice-bar'); await s1.waitForSelector('.ice-bar')
  await t.locator('.room-card', { hasText: '전체방' }).getByRole('button', { name: /녹이기/ }).click()
  await s2.waitForSelector('.ice-bar', { state: 'detached' })
  console.log('freeze ok (all + per-room, reactions allowed, teacher exempt)')

  // 채팅창 팝업(교사): 별도 창에서 같은 대화를 보고, 거기서 말하면 학생에게 간다
  const [pop] = await Promise.all([t.waitForEvent('popup'), t.getByRole('button', { name: '채팅창 팝업' }).click()])
  await pop.waitForSelector('.chat .msg:has-text("반응 테스트")')
  assert.equal(await pop.locator('.popup-bar').count(), 1)
  await pop.fill('.input-row input', '팝업에서 보내요'); await pop.press('.input-row input', 'Enter')
  await s1.waitForSelector('.msg:has-text("팝업에서 보내요")')
  await s2.waitForSelector('.msg:has-text("팝업에서 보내요")')
  await pop.close()
  console.log('teacher popup ok')

  // 도배 제한: 5초에 5개 -> 10초 쉬기 (교사는 제한 없음)
  await s3.waitForTimeout(5500) // 앞서 보낸 글이 5초 창에서 빠지도록
  // 사람이 다다닥 치는 속도를 흉내 내요(브라우저 안에서 빠르게 5번)
  await s3.evaluate(async () => {
    const el = document.querySelector('.input-row input')
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    for (let i = 0; i < 5; i++) {
      set.call(el, '다다닥 ' + i); el.dispatchEvent(new Event('input', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 30))
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await new Promise((r) => setTimeout(r, 30))
    }
  })
  await s3.waitForSelector('.input-row input:disabled')
  assert.ok((await s3.locator('.input-row input').getAttribute('placeholder')).includes('쉬었다가'), 'lock message')
  assert.equal(await s3.locator('.input-row button').isDisabled(), true)
  await t.waitForSelector('.msg:has-text("다다닥 4")', { state: 'attached' })
  for (let i = 0; i < 6; i++) await sendAs(t, '선생님 연속 ' + i)
  assert.equal(await t.locator('.input-row input').isDisabled(), false, 'teacher exempt')
  await s3.waitForSelector('.input-row input:not(:disabled)', { timeout: 14000 })
  await sendAs(s3, '다시 쓸 수 있어요'); await s1.waitForSelector('text=다시 쓸 수 있어요')
  console.log('rate limit ok (5 in 5s -> 10s lock, teacher exempt)')

  // 대화 내려받기
  const [dl] = await Promise.all([t.waitForEvent('download'), t.getByRole('button', { name: '대화 내려받기' }).click()])
  const txt = fs.readFileSync(await dl.path(), 'utf8')
  for (const needle of ['안녕하세요!', '일모둠 비밀', '1모둠 · 겨울방학', '2모둠 합류', '선생님이 1모둠에 왔어요', '숨김 처리됨']) {
    assert.ok(txt.includes(needle), `download missing: ${needle}`)
  }
  console.log('download ok (' + txt.split('\n').length + ' lines)')

  // 방 닫기
  await t.click('text=방 닫기')
  await s1.waitForSelector('text=오늘 대화는 여기까지')
  const left = await fetch('http://127.0.0.1:9000/rooms.json?ns=demo-talkroom', { headers: { Authorization: 'Bearer owner' } }).then((x) => x.json())
  assert.equal(left, null); console.log('room closed, DB empty')
  await t.screenshot({ path: process.env.SHOT || 'teacher.png' })
  await browser.close()
  console.log('E2E PASS')
}
main().catch((e) => { console.error('E2E FAIL', e); process.exit(1) })

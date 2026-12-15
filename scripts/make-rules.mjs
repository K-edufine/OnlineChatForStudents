// database.rules.json(자리표시자 포함)에 교사 이메일을 넣어 rules.deploy.json 생성.
// 이메일은 환경변수 TEACHER_EMAIL 또는 .env.local 의 TEACHER_EMAIL 에서 읽습니다. (저장소에는 올리지 않음)
import fs from 'node:fs'
const PLACEHOLDER = 'TEACHER_EMAIL@example.com'
let email = process.env.TEACHER_EMAIL
if (!email && fs.existsSync('.env.local')) {
  const m = fs.readFileSync('.env.local', 'utf8').match(/^TEACHER_EMAIL=(.+)$/m)
  if (m) email = m[1].trim()
}
const forDeploy = process.argv.includes('--deploy')
if (forDeploy && (!email || email === PLACEHOLDER)) {
  console.error('TEACHER_EMAIL 이 없습니다. .env.local 에 TEACHER_EMAIL=교사이메일 을 추가하세요.')
  process.exit(1)
}
if (email && !/^[^\s'"\\]+@[^\s'"\\]+$/.test(email)) { console.error('이메일 형식이 올바르지 않습니다.'); process.exit(1) }
const src = fs.readFileSync('database.rules.json', 'utf8')
fs.writeFileSync('rules.deploy.json', src.split(PLACEHOLDER).join(email || PLACEHOLDER))
console.log('rules.deploy.json 생성 (교사 이메일 ' + (email ? '적용' : '자리표시자') + ')')

# 배스킨라빈스 41 단체 대화방

국어 「예절을 지키며 온라인 대화하기」 수업용 임시 채팅방. 로그인 없이 입장 코드 + 교사 승인, 방 닫기 시 대화 전체 삭제.

## 2단계 기능
- 모둠 3~5개, 주제 입력, 교사 직접 배정 / 무작위 배정 / 학생 스스로 고르기(교사가 켜고 끔)
- 나눈 뒤에도 교사가 학생을 바로 다른 모둠으로 이동
- 전체방 + 모둠방을 한 화면에서 모니터링, 방을 눌러 끼어들기
- 전체 공지(학생 화면 위 노란 띠), 전체방으로 모으기
- 💾 대화 내려받기(방별 txt) — 방 닫기 전에 저장

## 사진·그림 (이미지 첨부)
- 교사 화면 맨 위 스위치 "사진·그림 보내기 허용"을 켜면 학생에게 📷 사진 / 🎨 그림 버튼이 보입니다(기본 꺼짐). 교사는 스위치와 상관없이 보낼 수 있어요.
- 사진은 가로·세로 최대 800px JPEG로 줄여(보통 60~140KB) Realtime Database에 저장합니다. Firebase Storage는 Blaze(유료) 필수라 쓰지 않습니다.
- 다시 그려서 올리므로 위치정보 같은 숨은 정보는 지워집니다. 교사의 "숨기기"는 사진 데이터도 함께 삭제합니다.
- 방을 닫으면 사진도 모두 삭제됩니다. 대화 내려받기 txt에는 "📷 사진"/"🎨 그림"으로만 표시됩니다.
- 보안 규칙: 허용 스위치, 승인된 학생, 자기 방, JPEG 형식, 크기 18만 자 이하를 서버에서 확인합니다.

## 1단계에 들어 있는 것
- 교사: 이메일 로그인 → 방 열기(6자리 코드) → 입장 승인/모두 승인/내보내기 → 전체방 대화(그림말, 메시지 숨기기) → 방 닫기(전체 삭제)
- 학생: 코드 + 번호 + 이름 → 승인 대기 → 전체방 대화(그림말) → 새로고침해도 이어서 입장
- 보안 규칙(`database.rules.json`): 승인된 학생만 자기 방을 읽고 쓰기, 교사만 모든 방 접근
- (2단계 대비) 규칙에는 모둠방 g1~g9, 공지(notices) 구조가 이미 포함

## Firebase 준비 (약 5분)
1. 새 프로젝트 만들기 (Analytics 끄기, Spark 무료 플랜 유지)
2. Build → Realtime Database 만들기 (위치: asia-southeast1)
3. Build → Authentication → 로그인 방법: **익명**, **이메일/비밀번호** 사용 설정
4. Authentication → 사용자 → 교사 계정 추가(이메일/비밀번호)
5. 프로젝트 설정 → 웹 앱 추가 → firebaseConfig 값을 `.env.local`(또는 Vercel 환경변수)에 입력 (`.env.local.example` 참고)
6. `.env.local` 에 `TEACHER_EMAIL=교사이메일` 을 넣으세요. 배포할 때 자동으로 규칙에 적용됩니다(저장소에는 이메일이 남지 않음). 규칙 배포:
   `npx firebase deploy --only database --project <프로젝트ID>`
   (또는 콘솔 Realtime Database → 규칙 탭에 붙여넣기)

## 배포 (Firebase Hosting)
선생님 컴퓨터에서 (Node.js 설치 필요):
```
npm install
cp .env.local.example .env.local     # firebaseConfig 값 입력
npx firebase login
npm run deploy                        # 빌드 + 보안 규칙 + 호스팅을 한 번에 배포
```
배포가 끝나면 `https://onlinechatforstudents.web.app` 에서 접속할 수 있습니다. (교사: `/teacher/`)
`.firebaserc`의 프로젝트 ID가 다르면 고쳐 주세요.

## 자동 배포 (GitHub Actions)
`main` 브랜치에 push하면 `.github/workflows/deploy.yml` 이 규칙 테스트 → 빌드 → 배포를 자동으로 합니다.
GitHub 저장소 Settings → Secrets and variables → Actions 에 아래 7개 시크릿이 필요합니다.
`FIREBASE_SERVICE_ACCOUNT`(서비스 계정 키 JSON 전체), `TEACHER_EMAIL`,
`NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_DATABASE_URL`,
`NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`

## 실행
```
npm install
npm run dev        # http://localhost:3000  (학생)  /teacher (교사)
```

## 테스트
- 규칙 테스트(25개): `npm run test:rules`
- 브라우저 E2E: `tests/e2e.cjs` (에뮬레이터 + 빌드된 앱 필요, 교사 이메일 `teacher@test.dev` 규칙으로 실행)

## 알아둘 점
- 방 닫기를 깜빡하면 다음 로그인 때 24시간 지난 방을 자동 삭제합니다(서버 자동 삭제는 무료 플랜에서 불가).
- 실명 대신 번호 + 별명을 쓰게 하세요.

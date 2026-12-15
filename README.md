# 모아달 MOADAL

팀의 일정과 사진을 한곳에서 공유하는 JWD 팀의 졸업작품입니다. 달력에서 날짜를 선택하면 해당 팀의 일정과 앨범 사진을 함께 볼 수 있습니다.

## 소스와 QA 안내

1. 먼저 `AI용 프로젝트 명세.md`에서 기능별 동작과 권한을 확인한다.
2. `API_INDEX.md`에서 경로·메서드·핸들러를 찾아 `web/` 아래 구현과 대조한다.
3. `web/docs/QA_TEST_CASES_KO.md`와 `web/docs/QA_REPORT_KO.md`에서 과거 기대값과 관찰값을 확인한다. 같은 조건으로 새로 실행한 결과에는 실행 날짜와 환경을 적는다.
4. `SHA256SUMS.txt`에는 이 목록 자체를 제외한 모든 파일의 SHA-256이 있다. 소스 파일 경로는 원본 웹 프로젝트와 같은 구조다.

디자인 설명은 `디자인 명세.md`, 설치와 사용 방법은 같은 이름의 각 매뉴얼에 있다.

## 로컬 재현

Node.js 22.13 이상과 npm, Chrome 또는 Edge가 필요하다. 아래는 PowerShell 기준 명령이다. 제출용 프로젝트 폴더를 열고 그 안에서 실행한다.

```powershell
cd web
npm ci
npm ci --prefix ./tmp/qa-20261122-tools
node scripts/qa-local-runner.mjs
```

Edge를 사용할 때는 실행 전에 `$env:MOADAL_QA_BROWSER = 'msedge'`를 설정한다. QA 실행기는 임시 로컬 PostgreSQL 호환 DB(PGlite), 사진 저장소 대역, 임의 시험 계정을 만들고 Next.js 개발 서버를 로컬 포트에서 실행한다. 유출 비밀번호 조회는 모의 응답으로 대체한다. 이 명령에는 운영 계정이나 API 키가 필요하지 않다. `web/tmp/qa-20261122-tools/` 안에는 QA 도구 설치용 npm 명세와 잠금파일만 있다.

별도 개발용 Supabase에 직접 연결하려면 `web/.env.local`을 로컬에서 만든 뒤 개발용 DB·Storage 자격을 설정한다. 새 전용 프로젝트에는 `drizzle-postgres/0000…0011`의 SQL과 DB 역할·접속 자격이 필요하다. 개발 서버 실행은 `npm run dev`, 제품 빌드는 `npm run build`, 빌드 후 로컬 실행은 `npm start`다.

## 포함 범위

웹 UI, 웹 API, 서버 서비스, DB 스키마·마이그레이션, 공개 UI 자산, 패키지 잠금파일과 웹 QA를 포함한다. 모바일 뷰포트 브라우저 검사는 웹 QA에 포함된다. 별도 네이티브 앱, 앱 전용 로그인 라우트, 이전 Cloudflare 배포본·D1용 시험, 운영 환경 파일, 사용자 데이터, 업로드 사진, 빌드 캐시와 설치 패키지는 제외했다. 공용 인증 라이브러리 안에는 원본과 같은 호환 코드가 있다.

웹 제품 소스는 원본 바이트를 보존했다. 격리 QA 실행기의 사본에서는 네이티브 시연·시험 분기와 전용 인증 플래그만 제거했다. 비밀번호 정책 및 예약어에 포함된 문자열과 QA의 합성 입력은 코드의 일부다. 동봉된 과거 QA 문서는 작성 당시의 기록이며 최신 소스의 전체 통과를 의미하지 않는다.

## 다른 AI에 전달할 검토 요청 예시

“기술명세서와 웹 소스를 대조해 기능별 구현 여부를 판정해줘. 승인 대기 중인 사용자의 팀 접근, 일정 작성자의 수정 권한, 대표 사진과 기간 일정이 겹치는 달력, 탈퇴 후 데이터 정리, 브라우저 푸시의 실제 실행 경로를 중점적으로 봐줘. 각 결과에 근거 파일과 로컬 재현 절차를 붙이고 직접 실행한 결과와 코드만 보고 판단한 결과를 구분해줘.”

## 로컬 환경 변수 이름

`web/.env.local`에서 사용할 수 있는 변수입니다. 필요한 값은 별도 개발 환경에서 설정합니다.

- `DATABASE_URL`
- `SUPABASE_URL`
- `SUPABASE_SECRET_KEY`
- `SUPABASE_STORAGE_BUCKET`
- `RESEND_API_KEY`
- `MOADAL_EMAIL_FROM`
- `MOADAL_ENABLE_SOCIAL_LOGIN`
- `MOADAL_ENABLE_MOBILE_AUTH`
- `SOLAPI_API_KEY`
- `SOLAPI_API_SECRET`
- `MOADAL_SMS_FROM`
- `MOADAL_SMS_PEPPER`
- `PORTONE_STORE_ID`
- `PORTONE_CHANNEL_KEY`
- `PORTONE_API_SECRET`
- `MOADAL_VAPID_SUBJECT`
- `MOADAL_VAPID_PUBLIC_KEY`
- `MOADAL_VAPID_PRIVATE_KEY`
- `MOADAL_PUSH_DELIVERY_ENABLED`
- `CRON_SECRET`

## 일정 알림 예약 실행

일정 알림을 만들고 브라우저 푸시를 보내는 작업은 `/api/internal/reminders`가 처리한다. `web/vercel.json`의 Vercel Schedules(`event-reminders`)가 15분마다 이 경로를 호출하며, 요청에는 `Authorization: Bearer <CRON_SECRET>`가 필요하다. Vercel 프로젝트 환경 변수에 16자 이상의 임의 문자열로 `CRON_SECRET`을 설정해야 한다.

- Hobby 요금제는 15분보다 짧은 주기를 허용하지 않고 실행 시각에 최대 15분의 지연(jitter)이 있다. 그래서 알림이 정해진 시각보다 늦게 도착할 수 있다.
- Pro 이상이면 `vercel.json`의 `schedule`을 `* * * * *`로, `jitter`를 `1`로 바꾸면 거의 제시간에 보낼 수 있다.
- 외부 스케줄러(예: cron-job.org, GitHub Actions)가 같은 헤더로 1분마다 호출해도 된다. 같은 알림은 DB 고유 인덱스로 한 번만 만들어진다.
- 알림함은 사용자가 열 때도 만들어지므로 예약 실행이 늦어도 알림함 표시는 누락되지 않는다.

## 사진 파일 정리 예약 실행

사진·팀 삭제나 회원 탈퇴로 지운 사진 파일은 DB 트랜잭션 안에서 `storage_deletions` 대기열에 들어간 뒤 바로 삭제된다. Storage 삭제가 실패하면 대기열에 남고, `vercel.json`의 `storage-cleanup` 예약 실행이 매시간 `/api/internal/storage-cleanup`을 호출해 다시 지운다. 실패할 때마다 다음 시도까지 5분부터 최대 하루까지 간격을 늘리고, 12회 실패한 항목은 더 시도하지 않는다. 같은 `CRON_SECRET`을 쓴다.

# 이전 Sites 개발 문서

현재 제출본의 실행 방법은 프로젝트 루트의 설치 및 실행 설명 매뉴얼을 사용한다.

# 모아달 (MOADAL) MVP

팀원끼리 일정과 사진을 공유하는 반응형 웹 앱입니다. 한 사용자가 여러 팀에 참여할 수 있으며, 화면과 API 모두 현재 팀의 데이터를 기준으로 동작합니다. Next.js/Vinext, Cloudflare D1, R2, Drizzle ORM으로 구성했습니다.

## 실행 준비

- Node.js 22.13 이상, npm
- Cloudflare D1 바인딩 `DB`와 R2 바인딩 `BUCKET` (`.openai/hosting.json`)
- 실제 신규 가입을 받을 경우 선택한 인증 방식의 외부 서비스 설정: [가입 인증 설정 가이드](docs/AUTH_RELEASE_KO.md)

기존 관리자 3개와 기존 팀·일정·사진·댓글 데이터는 테스트 환경을 새로 시작하기 위해 제거합니다. 새 관리자 계정은 `[기존 계정 ID 생략]` 하나이며, `[기존 계정 ID 생략]`, `[기존 계정 ID 생략]`, `[기존 계정 ID 생략]`은 관리자 권한이 없는 일반 테스트 계정입니다. 각 계정은 서로 다른 비밀번호의 Argon2id 해시를 D1에 저장합니다. 비밀번호를 코드·문서·로그에 저장하지 마세요. 관리자 화면에서는 서비스 현황, 사용자·팀 목록, 일반 사용자 계정 정지·해제와 관리자 작업 기록을 확인할 수 있습니다. 관리자가 팀의 일정·사진을 보려면 해당 팀의 구성원이어야 합니다. 팀 내 역할은 `OWNER`와 `MEMBER`입니다.

프로젝트 루트에서 로컬 개발 환경을 준비합니다.

```sh
npm ci
npm run build
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute site-creator-d1 --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_concerned_mysterio.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute site-creator-d1 --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0001_gifted_cerise.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute site-creator-d1 --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0002_heavy_wildside.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute site-creator-d1 --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0003_quiet_fantastic_four.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute site-creator-d1 --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0004_typical_killraven.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute site-creator-d1 --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0005_aromatic_misty_knight.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute site-creator-d1 --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0006_striped_aqueduct.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute site-creator-d1 --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0007_stormy_sister_grimm.sql
npm start
```

빌드는 로컬 D1 마이그레이션에 필요한 `dist/server/wrangler.json`을 만듭니다. 위 SQL은 **새 로컬 DB에만** 순서대로 한 번씩 적용합니다. 기존 로컬 DB에는 적용하지 않은 다음 번호의 SQL만 실행합니다. Sites 배포 시 호스팅 D1에도 대기 중인 마이그레이션이 적용됩니다. `npm start`는 빌드된 Worker를 로컬에서 실행합니다. 스키마 변경 후에는 `npm run db:generate`로 새 마이그레이션을 생성합니다.

## 구현 범위

| 단계 | 기능 | 요구사항 ID | 주요 API·데이터 |
| --- | --- | --- | --- |
| 1-1 | 이메일·SMS·PASS 중 하나를 선택한 가입, 구글·카카오 간편가입, 로그인·로그아웃·세션 | AUTH-01~04, 07~11 | `/auth/*`, `users`, `sessions`, `oauth_accounts` |
| 1-2 | 팀 생성, 코드로 가입 요청, 방장 승인, 초대 권한 부여·회수, 여러 팀 선택 | TEAM-01~03, 07~14, TEAM-B06 | `/teams`, `/teams/join`, `/teams/{teamId}/join-requests`, `team_join_requests`, `team_members` |
| 1-3 | 다가오는 일정과 최근 사진을 보여주는 팀 홈 | HOME-01~03 | `/teams/{teamId}/home` |
| 1-4 | 월간 캘린더, 날짜 확대 화면(상단 사진·하단 일정), 종일 일정, 일정 작성·수정·삭제 | CAL-01, 03~04, 06~10, 12 | `/teams/{teamId}/events`, `/teams/{teamId}/photos?from=…&to=…`, `calendar_events` |
| 1-5 | 사진 그리드·상세, 다중 업로드·삭제, 썸네일 | ALB-01~05, 07~09, 11 | `/teams/{teamId}/photos`, `photos`, R2 |
| 1-6 | 사진 댓글 작성·조회·수정·삭제 | CMT-01~04 | `/photos/{photoId}/comments`, `comments` |
| 1-7 | 팀원 목록·탈퇴·팀 삭제, 닉네임·참여 팀 확인, 비밀번호 변경 | MEM-01, 03~04, MY-01~02, 04 및 추가 기능 | `/members`, `/leave`, `/users/me`, `/users/me/password` |
| 1-8 | 팀 소속·작성자 권한 검사, 입력·이미지 검증, 오류 처리 | SEC-01~04, 08, 10~11, ERR-01~04, 06 | 각 보호 API, `login_attempts` |
| 1-9 | 관리자 현황·사용자·팀 조회, 일반 사용자 계정 정지·해제, 작업 기록 | 운영 기능 | `/admin/*`, `users`, `admin_actions` |

일정 수정·삭제와 사진 삭제는 작성자만 할 수 있습니다. 댓글 수정·삭제도 작성자만 할 수 있습니다. `MEMBER`는 팀을 탈퇴할 수 있고 `OWNER`는 팀을 삭제할 수 있습니다. 사진은 JPG/JPEG, PNG, WebP를 지원하며 한 번에 최대 10장, 파일당 최대 10MB, 요청당 총 32MB까지 받습니다. 서버는 확장자, MIME, 실제 파일 시그니처를 확인합니다.

캘린더의 날짜를 누르면 해당 날짜 칸에서 확대되는 화면이 열립니다. 그날 **업로드한 사진**은 위에, 그날의 일정은 아래에 표시됩니다. 사진 조회의 `from`·`to`는 사용자 현지 날짜의 자정을 UTC ISO 형식으로 변환해 전달하며, 서버는 `from` 이상·`to` 미만으로 조회합니다.

## API 경로

모든 경로에는 `/api/v1` 접두사가 붙습니다. 로그인 상태와 팀 소속은 서버에서 확인하며, 데이터를 바꾸는 요청은 같은 출처인지 검사합니다.

| 경로 | 메서드 | 용도 |
| --- | --- | --- |
| `/auth/signup`, `/auth/login`, `/auth/logout`, `/auth/me` | POST, POST, POST, GET | 가입·세션 |
| `/auth/verification-options`, `/auth/verify-email`, `/auth/resend-verification` | GET, POST, POST | 가입 방식 상태·이메일 확인 |
| `/auth/resume-verification`, `/auth/verification-progress`, `/auth/request-sms`, `/auth/confirm-sms`, `/auth/start-pass`, `/auth/complete-pass` | POST, GET, POST, POST, POST, POST | 중단된 인증 재개·문자·PASS |
| `/auth/oauth/options`, `/auth/oauth/{google,kakao}/start`, `/auth/oauth/{google,kakao}/callback` | GET | 간편가입 설정 상태·제공자 로그인 |
| `/users/me` | GET, PATCH | 내 정보·닉네임 |
| `/users/me/password` | POST | 현재 비밀번호 확인 후 새 비밀번호 저장. 성공 시 모든 로그인 세션 무효화 |
| `/teams`, `/teams/invite-preview`, `/teams/join` | GET/POST, GET, POST | 팀 목록·생성·코드 확인·가입 요청 |
| `/teams/join-requests/mine`, `/teams/{teamId}/join-requests`, `/teams/{teamId}/join-requests/{requestId}/{approve,reject}` | GET, GET, POST | 내 요청 상태·방장 대기 목록·방장 승인/거절 |
| `/teams/{teamId}/members/{userId}/invite-permission`, `/teams/{teamId}/invite-code` | PATCH, POST | 방장 초대 권한 부여·회수, 코드 재발급 |
| `/teams/{teamId}`, `/teams/{teamId}/members`, `/teams/{teamId}/leave` | GET/DELETE, GET, POST | 팀 정보·삭제·팀원·탈퇴 |
| `/teams/{teamId}/home` | GET | 팀 홈 요약 |
| `/teams/{teamId}/events`, `/teams/{teamId}/events/{eventId}` | GET/POST, GET/PATCH/DELETE | 일정 |
| `/teams/{teamId}/photos`, `/teams/{teamId}/photos/{photoId}` | GET/POST, GET/DELETE | 사진. 목록 GET은 선택적 `from`·`to` UTC ISO 범위(최대 50일) 지원 |
| `/teams/{teamId}/photos/{photoId}/image` | GET | 인증 후 원본·썸네일 제공 |
| `/teams/{teamId}/photos/{photoId}/comments`, `/comments/{commentId}` | GET/POST, PATCH/DELETE | 댓글 |
| `/admin/overview`, `/admin/users/{userId}/status` | GET, POST | 관리자 현황·목록·작업 기록 조회, 일반 사용자 정지·해제 |
| `/announcements`, `/announcements/{announcementId}` | GET/POST, PATCH/DELETE | 로그인 사용자 공지 조회, 관리자만 작성·수정·삭제 |

주요 코드는 `components/moadal/`(화면), `app/api/v1/`(라우트), `lib/server/`(인증·권한·도메인 서비스), `db/schema.ts`(스키마), `drizzle/`(마이그레이션)에 있습니다. D1에는 팀·일정·사진 데이터와 함께 가입 시도, 인증 토큰·진행 세션, 문자·PASS 과제, OAuth 계정·상태를 저장합니다. R2에는 비공개 이미지 파일을 저장하고 D1에는 경로와 메타데이터를 저장합니다.

## 확인할 흐름

1. 이메일·SMS·PASS 가입을 각각 진행하고, 구글·카카오 간편가입·재로그인, 중복 아이디 차단·로그인 실패·로그아웃·비로그인 API 차단을 확인합니다.
2. 사용자 A가 팀을 만들고, 사용자 B가 코드로 가입 요청합니다. 승인 전에는 팀 자료가 거부되고, 방장 A가 승인한 뒤에만 참여되는지 확인합니다. 방장 외 팀원의 승인 거부와 무효 코드·중복 요청도 확인합니다.
3. 방장이 팀원에게 초대 권한을 주면 코드가 보이고, 회수하면 기존 코드가 무효화되는지 확인합니다. 기존 팀의 과거 코드는 최초 배포 시 비활성화되므로 방장이 새 코드를 발급해야 합니다.
4. 여러 팀을 선택하며 홈·일정·사진·댓글이 선택 팀에 맞게 바뀌는지 확인합니다.
5. 일정의 종일·시간 지정 등록, 수정, 삭제와 다른 작성자의 변경 차단을 확인합니다.
6. 사진 1장·여러 장 업로드, 잘못된 파일 차단, 원본·썸네일 조회, 삭제와 댓글 연쇄 삭제를 확인합니다.
7. 댓글의 빈 내용 차단, 작성·수정·삭제와 다른 작성자의 변경 차단을 확인합니다.
8. 팀에 속하지 않은 계정으로 다른 `teamId`·`eventId`·`photoId`에 직접 접근해 거부되는지 확인합니다.
9. 모바일과 PC 너비에서 가입부터 팀 관리·마이페이지까지 화면을 확인합니다.
10. 새 관리자 계정으로 관리자 화면을 열고, 일반 계정의 접근 거부·계정 정지 후 기존 세션 무효화·해제를 확인합니다.
11. 마이페이지에서 현재 비밀번호를 확인한 뒤 새 비밀번호로 변경하고, 기존 로그인 세션이 모두 종료되는지 확인합니다. 구글·카카오 간편가입 계정에는 모아달 비밀번호 변경을 제공하지 않습니다.
12. 팀 미가입 계정과 일반 팀원 계정에서 공지사항을 읽고, 관리자 계정에서 작성·수정·삭제합니다. 일반 계정의 공지 변경 API 요청은 거부되는지 확인합니다.

정적 검사는 `npx tsc --noEmit`, 배포용 빌드는 `npm run build`로 실행합니다. 로컬 Worker와 D1을 실행한 뒤 `node scripts/test-auth-local.mjs`로 인증 통합 검사를 수행할 수 있습니다. 이 검사는 외부 발송 서비스 없이 진행하며, 실제 가입 출시 전에는 제공자 계정으로 끝까지 검증해야 합니다.

## 후속 작업과 제약

- 일정 알림함은 앱을 열었을 때 확인할 수 있습니다. 기기 푸시는 기본적으로 준비 중이며, VAPID 키만 설정해도 켜지지 않습니다. 운영 환경에 신뢰할 수 있는 1분 주기 실행기를 연결하고 실제 기기에서 수신을 검증한 뒤에만 `MOADAL_PUSH_DELIVERY_ENABLED=1`을 설정하고 다시 배포하세요. 현재 Sites 배포에서는 Worker 예약 실행 기록이 확인되지 않았습니다.
- `[기존 계정 ID 생략]`~`[기존 계정 ID 생략]`은 기능 점검용으로 만든 계정입니다. 이메일·SMS·PASS 인증을 완료한 실제 사용자 계정으로 간주하지 마세요.
- 초대 코드 재발급은 지원합니다. 코드 만료·사용 횟수 제한, 소유권 이전, 반복 일정·알림, 사진 일괄 다운로드, 결제 등은 MVP 범위 밖입니다.
- D1과 R2는 하나의 트랜잭션으로 묶이지 않습니다. 사진 또는 팀 삭제 후 R2 파일 정리가 실패하면 비공개 고아 파일이 남을 수 있으며 서버 로그에 기록됩니다. 운영 시 재시도·정리 작업을 추가할 수 있습니다.
- 비공개 Sites에 배포한 경우, 서비스 사용자는 호스팅의 접근 권한도 받아야 합니다.

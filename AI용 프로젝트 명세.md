# 모아달 웹 기술명세서

작성일 2026-12-04 · 기준은 동봉된 웹 프로젝트의 로컬 작업본이다. 이 문서의 경로는 `web/` 기준이다. 운영 서버와의 버전 일치 여부, 외부 제공자의 실제 활성화 상태는 이 스냅샷에서 판정할 수 없다.

## 1. 시스템 구성

모아달은 팀에 가입한 사용자가 월간 캘린더에 일정을 등록하고, 같은 날짜의 사진과 댓글을 공유하는 서비스다. 팀장은 참여를 승인하고, 서비스 관리자는 계정 상태와 공지를 관리한다.

| 계층 | 기술과 책임 | 코드 진입점 |
|---|---|---|
| 브라우저 | React 19.2.6, TypeScript, Tailwind CSS 4. 로그인 상태·팀 선택·뷰 전환을 관리하고 서버 API로 데이터를 요청한다. | `app/page.tsx`, `components/moadal/App.tsx`, `app/globals.css`, `lib/client/api.ts` |
| 웹 서버 | Next.js 16.3.4 App Router. 경로별 핸들러에서 요청을 읽고 세션·권한을 검사한 후 도메인 로직을 호출한다. | `app/api/`, `lib/server/` |
| 관계형 저장소 | Drizzle ORM과 node-postgres로 Supabase PostgreSQL의 `moadal_private` 스키마에 연결한다. 서버 인스턴스당 풀 연결 상한은 1이며 TLS 인증서를 검증한다. | `db/index.ts`, `db/schema.ts`, `drizzle-postgres/` |
| 사진 저장소 | 메타데이터와 댓글은 DB에, 이미지와 축소본은 Supabase Storage의 비공개 버킷에 저장한다. 브라우저는 팀 권한을 검사하는 이미지 API에서 파일을 받는다. | `lib/server/storage.ts`, `lib/server/album.ts`, `teams/[teamId]/photos/[photoId]/image` 라우트 |
| 배포 | Vercel에서 Next.js 웹 서버를 실행하는 구성이다. 잠금파일에 기록된 패키지 버전은 `package-lock.json`으로 확인한다. | `package.json`, `next.config.ts`, `README.md`의 로컬 환경 변수 안내 |

## 2. 화면·업무 규칙

| 기능 | 구현 동작 및 검증 기준 | 주요 구현 파일 |
|---|---|---|
| 가입·로그인 | 기본 가입은 아이디와 비밀번호 두 번을 받는다. 서버가 입력 일치 여부, 아이디 예약어와 유출 비밀번호를 검사한다. 이메일·SMS·PASS는 각각 별도 인증 흐름과 제공자 설정을 갖는다. Google·Kakao는 기능 플래그와 제공자 설정에 따라 노출된다. | `Auth.tsx`, `auth-service.ts`, `password-policy.ts`, `email-verification.ts`, `identity-providers.ts`, `oauth.ts` |
| 프로필·탈퇴 | 닉네임 및 비밀번호 변경을 지원한다. 일반 회원 탈퇴 시 사용자가 작성한 일정·사진·댓글과 계정을 정리한다. 팀 소유자는 먼저 방장을 넘기거나 소유 팀을 삭제해야 하며 관리자의 직접 탈퇴는 거부한다. 사진 파일은 DB 트랜잭션 안에서 삭제 대기열(`storage_deletions`)에 넣고 커밋 후 지운다. 실패한 파일은 예약 정리 작업이 다시 지운다. | `ProfileView.tsx`, `app/api/v1/users/me/`, `account-deletion.ts` |
| 팀 생성·전환·홈 | 팀을 만들면 생성자는 방장(OWNER)이 된다. 소속 팀을 선택하면 홈에서 해당 팀의 예정 일정과 최근 사진을 본다. 팀 안에서 쓰는 닉네임을 따로 설정할 수 있다. | `TeamStart.tsx`, `TeamView.tsx`, `HomeView.tsx`, `team-service.ts`, `home.ts` |
| 팀 초대·승인 | 코드를 입력하거나 초대 링크를 열어 참여를 요청한다. 대기 단계에는 팀원 권한이 없다. 방장이 승인해야 멤버십이 생기며 거절도 가능하다. 방장만 초대 권한을 부여·회수하거나 코드를 재발급한다. 초대 권한을 받은 팀원은 코드를 공유할 수 있다. 방장은 다른 팀원에게 방장을 넘길 수 있고(한 트랜잭션에서 팀 소유자와 두 사람의 역할을 바꾼다), 넘긴 사람은 초대 권한이 있는 팀원으로 남는다. 방장은 탈퇴할 수 없으므로 떠나려면 먼저 방장을 넘긴다. | `InviteDialog.tsx`, `team-service.ts`, `join-requests.ts`, `permissions.ts` |
| 캘린더·일정 | 같은 날 복수 일정, 종일·시간 지정, 기간 일정, 검색·수정·삭제를 제공한다. 작성자만 자기 일정을 수정한다. 삭제는 작성자와 방장이 할 수 있다. 여러 날 일정은 주 경계에서 나눠 가로 막대에 배치한다. 일반은 초록, 모임은 살구, 여행은 파랑, 기념일은 분홍, 기타는 보라로 표시한다. 제목 최대 120자, 본문 최대 5,000자다. | `CalendarView.tsx`, `lib/calendar-options.ts`, `calendar.ts`, `calendar-validation.ts`, `calendar-repository.ts` |
| 날짜 상세·대표 사진 | 날짜를 누르면 위쪽 사진과 아래쪽 일정 목록을 함께 본다. 선택한 날짜에서 일정·사진을 추가한다. 날짜별 대표 사진을 지정하면 기존 지정을 해제한 뒤 새 사진을 달력에 반영한다. 날짜 칸에 일정과 사진이 몰릴 때의 표시 문제는 6절을 참고한다. | `CalendarView.tsx`, `album.ts`, `drizzle-postgres/0005_calendar_photo_cover.sql` |
| 앨범·댓글 | 사진 목록·상세·축소본과 업로드·삭제를 제공한다. 앨범 목록은 60장씩 나눠 불러오며(커서 방식), 아래로 스크롤하면 다음 장을 이어 받는다. 사진 상세에서 댓글을 작성하고 본인 댓글을 수정·삭제할 수 있다. 방장은 팀원의 사진과 댓글도 삭제할 수 있지만 수정할 수는 없다. HEIC/HEIF를 포함한 입력은 클라이언트에서 변환을 시도한다. 형식·크기·픽셀 검사를 통과해야 저장된다. | `AlbumView.tsx`, `lib/client/photo-upload.ts`, `album.ts`, `comments.ts` |
| 알림 | 일정 시작 시각 또는 10·30분 전 알림, 종료 알림을 설정할 수 있다. 팀 구성원이 알림함을 조회하면 대상 알림을 생성·조회하고 읽음 표시를 저장한다. 최신 50건을 반환한다. 브라우저 푸시는 예약 실행 경로(`/api/internal/reminders`, `vercel.json`의 `event-reminders`)가 15분마다 알림을 만들고 전송한다. 서비스 워커, 구독 권한, VAPID, `CRON_SECRET`이 필요하다. 반복 일정은 회차마다 알림을 만든다. | `NotificationCenter.tsx`, `notifications.ts`, `app/api/internal/reminders/route.ts`, `vercel.json`, `lib/client/push-subscription.ts`, `public/push-sw.js` |
| 일정별 사진 | 사진을 특정 일정(여행·모임 등)에 연결한다. 일정 상세에서 사진을 바로 올리거나, 그날 내가 올린 사진을 연결·해제한다. 연결 변경은 업로더만 할 수 있고, 일정을 삭제해도 사진은 남고 연결만 해제된다. | `EventPhotos.tsx`, `album.ts`, `photos/[photoId]/event` 라우트, `drizzle-postgres/0006_photo_event_link.sql` |
| 지난 오늘의 추억 | 홈에서 예전 해의 같은 월·일에 올린 사진과 반복이 아닌 일정을 연도별로 보여준다. 2월 28일(평년)에는 2월 29일 기록도 포함한다. 내용이 없으면 카드를 숨긴다. | `HomeView.tsx`, `memories.ts`, `teams/[teamId]/memories` 라우트 |
| 반복 일정 | 매주·매월·매년 반복을 지원한다. 한 행이 반복 전체를 나타내며, 조회 기간 안의 회차를 서버가 펼쳐 반환한다. 해당 날짜가 없는 달(31일, 2월 29일)은 건너뛴다. 수정·삭제는 반복 전체에 적용되며, 한 회차의 기간은 반복 간격보다 짧아야 한다. | `CalendarView.tsx`, `recurrence.ts`, `calendar.ts`, `calendar-validation.ts`, `drizzle-postgres/0007_event_recurrence.sql` |
| 참석 여부 | 모임·여행 일정 상세에서 팀원마다 참석·미정·불참을 고르고, 응답 수와 응답자를 본다. 같은 버튼을 다시 누르면 응답을 지운다. 반복 일정은 회차마다 따로 응답한다. 현재 팀원의 응답만 집계하고, 일정을 지우면 응답도 함께 지워진다. | `EventRsvp.tsx`, `rsvp.ts`, `events/[eventId]/rsvp` 라우트, `drizzle-postgres/0009_event_rsvps.sql` |
| 비밀번호 찾기 | 내 정보에서 비밀번호를 다시 확인한 뒤 복구 코드 10개(`XXXX-XXXX-XXXX`)를 만든다. 코드는 한 번만 보여주고 DB에는 사용자별 SHA-256 해시만 저장한다. 다시 만들면 이전 코드는 모두 무효가 된다. 로그인 화면의 "비밀번호를 잊으셨나요?"에서 아이디·복구 코드·새 비밀번호를 입력하면 코드 하나를 소모하고 비밀번호를 바꾸며 모든 세션과 푸시 구독을 끊는다. 없는 아이디와 틀린 코드는 같은 401 메시지를 반환하고, IP 시간당 20회·계정 시간당 5회로 제한한다. 코드를 잃은 경우 관리자가 임시 비밀번호를 발급하며, 그 계정은 로그인 후 비밀번호 변경을 안내받는다(`password_change_required`). | `PasswordReset.tsx`, `RecoveryCodesCard.tsx`, `recovery.ts`, `signup-throttle.ts`, `auth/recover`·`users/me/recovery-codes`·`admin/users/[userId]/temporary-password` 라우트 |
| 기본 팀 | 팀 전환 메뉴, 팀 관리, 내 정보의 별 버튼으로 로그인 후 먼저 열 팀을 지정·해제한다. 멤버십 행(`team_members.is_default`)에 저장하므로 팀을 나가거나 팀이 삭제되면 함께 풀린다. 사용자당 하나만 허용한다(부분 고유 인덱스). 로그인 후 열리는 순서는 초대 링크 팀 → 기본 팀 → 이 브라우저에서 마지막으로 본 팀 → 첫 팀이다. | `App.tsx`, `ProfileView.tsx`, `TeamView.tsx`, `team-service.ts`, `users/me/default-team` 라우트 |
| 사진 반응·다운로드 | 사진 상세에서 팀원마다 반응 하나(❤️👍😂😮🥹)를 남기고, 같은 반응을 다시 누르면 지운다. 원본 저장 버튼은 `image?download=1`(첨부 파일 헤더)을 쓴다. 앨범의 "선택해서 저장"은 최대 50장의 원본을 브라우저에서 ZIP(무압축)으로 묶는다. Vercel 함수 응답 크기 제한 때문에 서버에서 ZIP을 만들지 않는다. | `AlbumView.tsx`, `lib/client/zip.ts`, `reactions.ts`, `photos/[photoId]/reactions` 라우트 |
| 댓글 알림 | 다른 팀원이 내 사진에 댓글을 달면 알림함에 `COMMENT` 알림이 생기고 푸시가 켜져 있으면 다음 예약 실행 때 전송된다. 알림을 누르면 앨범에서 그 사진을 연다. 사진이 지워지면 알림도 함께 지워진다. | `comments.ts`, `notifications.ts`, `NotificationCenter.tsx`, `public/push-sw.js` |
| 팀 저장 용량 | 팀 관리에서 사진 수·총 용량·팀원별 용량을, 관리자 화면에서 서비스 전체 용량과 팀별 용량(큰 순)을 본다. 원본 파일 크기(`photos.file_size`) 합계이며 축소본은 포함하지 않는다. 한도나 결제는 없다. | `TeamView.tsx`, `AdminView.tsx`, `usage.ts`, `admin.ts`, `teams/[teamId]/usage` 라우트 |
| 추억 앨범 | "추억" 탭에서 사진·일정이 있는 연도를 탭으로 고른다. 한 해 요약(사진·지난 일정·여행·모임·기념일 수, 사진이 가장 많았던 달, 많이 올린 팀원), 달마다 대표 사진 한 장(날짜별 대표 사진 우선), 여행·모임·기념일 타임라인(연결 사진 수·표지 포함)을 보여준다. 달을 누르면 그달 사진을 최대 300장까지 본다. 이미 지난 일정과 반복 회차만 센다. | `YearbookView.tsx`, `yearbook.ts`, `teams/[teamId]/yearbook` 라우트 |
| 일정 댓글 | 일정 상세의 "댓글" 탭에서 팀원이 댓글(500자)을 남긴다. 작성자만 수정하고, 작성자와 방장이 삭제한다. 새 댓글은 일정 작성자와 앞서 댓글을 단 현재 팀원에게 `EVENT_COMMENT` 알림으로 가고, 누르면 그 일정을 연다. 최근 300개를 오래된 순으로 보여준다. 반복 일정은 모든 회차가 같은 댓글을 공유한다. | `EventBoard.tsx`, `event-board.ts`, `events/[eventId]/comments` 라우트, `drizzle-postgres/0011_event_comments_checklist_expenses.sql` |
| 준비물·할 일 | 일정 상세의 "준비물·할 일" 탭에서 항목(100자, 일정당 100개)을 만들고 담당자를 정한다. 어떤 팀원이든 완료 표시와 담당자 변경을 할 수 있고, 이름 변경과 삭제는 만든 사람·일정 작성자·방장만 한다. 담당자가 탈퇴하면 담당이 비워진다. | `EventBoard.tsx`, `event-board.ts`, `events/[eventId]/checklist` 라우트 |
| 비용 정산 | 모임·여행 일정 상세의 "비용 정산" 탭에서 항목·금액(1원~1억 원, 정수)·결제한 사람·나눌 사람을 기록한다(일정당 200건). 각 비용은 나눌 사람에게 원 단위로 똑같이 나누고, 남는 원은 사용자 ID 순으로 앞사람에게 1원씩 더한다. 가장 많이 받을 사람과 가장 많이 낼 사람을 차례로 짝지어 송금 목록(최대 인원-1건)을 계산한다. 송금은 하지 않는다. 기록한 사람·결제한 사람·방장만 삭제하며 수정은 없다. 결제자나 참여자가 탈퇴하면 그 비용·몫도 함께 지워진다. | `EventBoard.tsx`, `event-board.ts`(`settle`), `events/[eventId]/expenses` 라우트 |
| 앨범 검색·필터 | 앨범 위쪽에서 올린 사람, 월(사진 날짜, 없으면 업로드한 현지 날짜), 연결된 일정으로 사진을 좁힌다. 필터는 60장씩 불러오기와 함께 동작하고, 선택 목록에는 사진이 있는 항목만 개수와 함께 나온다. | `AlbumView.tsx`, `album.ts`(`parseAlbumFilters`, `listAlbumFilterOptions`), `local-day.ts`, `photos/filters` 라우트 |
| 공지·관리자 | 공지 작성·수정·삭제는 서비스 관리자 권한이 필요하다. 목록은 5건 단위, 제목은 120자 이내다. 본문의 5,000자 제한은 없으며 요청 한도는 1 MiB다. 관리자 화면에서 사용자 정지 상태, 로그인 차단 기록, 공지와 최근 관리 작업을 확인한다. 긴 목록은 더보기로 펼친다. | `AnnouncementsView.tsx`, `AdminView.tsx`, `announcements.ts`, `admin.ts`, `login-throttle.ts` |

화면 파일은 `components/moadal/`, 표에 디렉터리 없이 표기한 서버 파일은 `lib/server/` 아래에 있다.

## 3. 데이터 구조 및 일관성

| 도메인 | 테이블 | 교차검증 지점 |
|---|---|---|
| 사용자·세션 | users, sessions, login_attempts, signup_attempts, recovery_codes | 계정 상태, 해시, 세션 만료, 차단 기준을 인증 서비스와 대조한다. |
| 본인 확인·간편 로그인 | email_verification_tokens, verification_sessions, sms_challenges, pass_challenges, oauth_accounts, oauth_flows | 가입 수단별 세션, 토큰 사용·만료, 외부 제공자 식별자를 구분한다. |
| 팀 | teams, team_members, team_join_requests | 팀 소유자·소속·초대 권한·참여 요청 상태가 일치하는지 확인한다. |
| 일정·알림 | calendar_events, event_rsvps, event_comments, event_checklist_items, event_expenses, event_expense_shares, notifications, push_subscriptions | 기간·시간대, 팀별 수신 범위, 수정 후 미래 알림 처리, 알림 중복을 확인한다. |
| 사진·댓글 | photos, photo_reactions, comments, storage_deletions | 날짜와 대표 여부, 원본·축소본 경로, 사진 소속 팀과 댓글 작성자를 확인한다. |
| 운영 | announcements, admin_actions | 공지 변경 및 사용자 관리 권한과 작업 기록을 확인한다. |

`db/schema.ts`에 열·외래 키·인덱스가 있다. `drizzle-postgres/0000`부터 `0011`까지는 스키마 생성, 브라우저 역할 차단, 비공개 버킷, 서버 역할, 차단 기록, 날짜별 대표 사진, 사진-일정 연결, 반복 일정, 사진 파일 삭제 대기열, 참석 여부, 복구 코드·기본 팀·사진 반응·댓글 알림, 일정 댓글·체크리스트·비용 정산 순으로 이어진다. 서버 역할 생성 SQL은 NOLOGIN 역할을 만들므로 실제 접속 자격 발급은 별도 운영 절차다. SQL에는 운영 DB 덤프가 들어 있지 않다.

## 4. 권한·오류·자원 한도

- 로그인한 사용자, 팀 멤버, 작성자, 방장, 서비스 관리자는 서로 다른 검사 대상이다. 팀 소속 확인은 `permissions.ts`, 작성자 검사는 일정·사진·댓글 서비스, 운영 권한은 관리자·공지 서비스에서 확인한다.
- 웹 세션은 HttpOnly 쿠키를 사용한다. 서버 유휴 시간은 1시간, 절대 시간은 24시간이다. 클라이언트는 사용자 활동을 서버에 알린다. 창을 닫을 때의 체감 동작은 브라우저의 세션 복원을 포함해 검증해야 한다.
- 비밀번호 신규 해시는 Argon2id(메모리 19 MiB, 반복 2회, 병렬도 1)를 사용한다. 과거 PBKDF2 해시 로그인 호환 경로가 있다. 유출 검사에는 SHA-1 접두사 5자만 전송한다. 가입·변경 과정은 외부 검사 서비스 장애의 영향을 받을 수 있다.
- 로그인 제한의 15분 창에서 계정·IP 조합, 계정, IP의 설정값은 각각 5·30·300이다. 초과 응답에는 429 및 상황에 따라 재시도 대기시간이 포함된다. 실제 차단 시작 시점은 `login-throttle.ts`의 카운터 처리로 판단한다.
- 변경 요청의 브라우저 출처 검사와 본문 크기 검사는 `http.ts`에서 수행한다. 주요 실패 응답은 입력 오류 400, 인증 필요 401, 권한 부족 403, 대상 없음 404, 상태 충돌 409, 요청 과대 413, 요청 제한 429다.
- 사진 입력은 파일당 25 MiB까지 처리하며, 브라우저가 전송용 이미지와 축소본을 만든다. 서버는 이미지당 3.5 MiB, 축소본당 256 KiB, 해상도 2,000만 픽셀 등의 한도를 적용한다. 버킷 생성 SQL의 허용 MIME은 JPEG·PNG·WebP다.
- DB의 브라우저 역할에는 비공개 스키마 접근을 열지 않는다. 서버 역할은 광범위한 데이터 접근이 가능하므로 팀·작성자 경계는 각 API의 서버 검사까지 추적해야 한다.

## 5. 실행 구성과 API 탐색

- 코드를 읽을 때는 `app/page.tsx → components/moadal/App.tsx → 각 화면 → lib/client/api.ts → app/api/…/route.ts → lib/server → db/schema.ts` 순으로 따라가면 된다. 이미지 응답은 추가로 `storage.ts`를 거친다.
- `API_INDEX.md`에는 동봉된 라우트에서 추출한 HTTP 메서드와 구현 파일을 정리했다. 예를 들어 팀 승인 요청은 `POST /api/v1/teams/[teamId]/join-requests/[requestId]/approve`다. 화면에서 버튼을 숨기는 동작과 서버의 실제 승인 권한을 각각 확인할 수 있다.
- 실서비스형 개발 환경에는 서버 전용 `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_STORAGE_BUCKET`이 필요하다. 웹 화면만 여는 것과 DB·저장소를 포함한 정상 작동은 별개다. `/api/health`는 두 서비스 상태에 따라 200 또는 503을 반환한다.
- 선택 기능의 설정은 이메일 Resend, SMS SOLAPI, PASS PortOne, Google/Kakao OAuth, Web Push VAPID로 구분한다. 샘플 환경 파일은 비밀값을 비워 둔다. 외부 서비스를 연결하지 않아도 격리 QA에서 기본 업무 흐름을 시험할 수 있다. 실행 명령은 ZIP 루트의 README에 있다.

## 6. 검증 이력과 남은 확인점

2026-11-22의 로컬 자동화 기록은 31건 중 28건 통과, 3건 실패다. 이 수치는 당시 스냅샷과 로컬 시험 환경의 결과다. 자세한 절차와 기대값은 `docs/QA_TEST_CASES_KO.md`, 관찰 결과와 당시 빌드·타입 검사 제약은 `docs/QA_REPORT_KO.md`에 있다.

| 다시 확인할 시나리오 | 관찰·판정 기준 |
|---|---|
| PC 달력에 하루 일정 8개와 사진 표시 | 일정 제목이 눌려 잘리는지, 숨은 일정을 스크롤로 읽을 수 있는지 측정한다. |
| 여러 날 일정이 겹치는 주 | 기간 막대를 하나 추가하기 전후 날짜 칸 높이와 사진 겹침을 비교한다. |
| 로컬 주소별 가입·로그인 | 같은 출처로 연 localhost와 127.0.0.1에서 각각 정상 요청이 처리되는지 확인한다. |
| 푸시와 외부 인증 | 알림함 생성, 기기 구독, 서버 전송, 실제 기기 수신을 나눠 기록한다. 외부 인증도 제공자별 자격 설정과 콜백 성공을 별도로 확인한다. |
| 탈퇴와 저장소 정리 | DB 삭제 성공 뒤 파일 삭제가 실패하는 경우 비공개 잔여 객체와 재처리 수단을 확인한다. |

다른 AI가 검토 결과를 작성할 때는 기능별로 ‘코드에서 확인’, ‘격리 환경에서 재현’, ‘외부 설정 필요’를 구분하고 파일 경로·재현 조건·기대값·관찰값을 함께 적으면 결과를 비교할 수 있다.

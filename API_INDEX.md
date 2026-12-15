# 모아달 웹 HTTP API

총 73개 경로. 대괄호는 URL 경로 매개변수다. 요청·응답 타입과 권한 검사는 링크의 구현에서 확인할 수 있다.

| 메서드 | 경로 | 구현 파일 |
|---|---|---|
| GET | `/api/health` | [route.ts](web/app/api/health/route.ts) |
| GET, POST | `/api/internal/reminders` (예약 실행 전용, `CRON_SECRET` 필요) | [route.ts](web/app/api/internal/reminders/route.ts) |
| GET, POST | `/api/internal/storage-cleanup` (예약 실행 전용, `CRON_SECRET` 필요) | [route.ts](web/app/api/internal/storage-cleanup/route.ts) |
| GET | `/api/v1/admin/login-lockouts` | [route.ts](web/app/api/v1/admin/login-lockouts/route.ts) |
| GET | `/api/v1/admin/overview` | [route.ts](web/app/api/v1/admin/overview/route.ts) |
| POST | `/api/v1/admin/users/[userId]/status` | [route.ts](web/app/api/v1/admin/users/%5BuserId%5D/status/route.ts) |
| POST | `/api/v1/admin/users/[userId]/temporary-password` | [route.ts](web/app/api/v1/admin/users/%5BuserId%5D/temporary-password/route.ts) |
| GET, POST | `/api/v1/announcements` | [route.ts](web/app/api/v1/announcements/route.ts) |
| PATCH, DELETE | `/api/v1/announcements/[announcementId]` | [route.ts](web/app/api/v1/announcements/%5BannouncementId%5D/route.ts) |
| POST | `/api/v1/auth/activity` | [route.ts](web/app/api/v1/auth/activity/route.ts) |
| POST | `/api/v1/auth/complete-pass` | [route.ts](web/app/api/v1/auth/complete-pass/route.ts) |
| POST | `/api/v1/auth/confirm-sms` | [route.ts](web/app/api/v1/auth/confirm-sms/route.ts) |
| POST | `/api/v1/auth/login` | [route.ts](web/app/api/v1/auth/login/route.ts) |
| POST | `/api/v1/auth/logout` | [route.ts](web/app/api/v1/auth/logout/route.ts) |
| GET | `/api/v1/auth/me` | [route.ts](web/app/api/v1/auth/me/route.ts) |
| GET | `/api/v1/auth/oauth/google/callback` | [route.ts](web/app/api/v1/auth/oauth/google/callback/route.ts) |
| GET | `/api/v1/auth/oauth/google/start` | [route.ts](web/app/api/v1/auth/oauth/google/start/route.ts) |
| GET | `/api/v1/auth/oauth/kakao/callback` | [route.ts](web/app/api/v1/auth/oauth/kakao/callback/route.ts) |
| GET | `/api/v1/auth/oauth/kakao/start` | [route.ts](web/app/api/v1/auth/oauth/kakao/start/route.ts) |
| GET | `/api/v1/auth/oauth/options` | [route.ts](web/app/api/v1/auth/oauth/options/route.ts) |
| POST | `/api/v1/auth/recover` | [route.ts](web/app/api/v1/auth/recover/route.ts) |
| POST | `/api/v1/auth/request-sms` | [route.ts](web/app/api/v1/auth/request-sms/route.ts) |
| POST | `/api/v1/auth/resend-verification` | [route.ts](web/app/api/v1/auth/resend-verification/route.ts) |
| POST | `/api/v1/auth/resume-verification` | [route.ts](web/app/api/v1/auth/resume-verification/route.ts) |
| POST | `/api/v1/auth/signup` | [route.ts](web/app/api/v1/auth/signup/route.ts) |
| POST | `/api/v1/auth/start-pass` | [route.ts](web/app/api/v1/auth/start-pass/route.ts) |
| GET | `/api/v1/auth/verification-options` | [route.ts](web/app/api/v1/auth/verification-options/route.ts) |
| GET | `/api/v1/auth/verification-progress` | [route.ts](web/app/api/v1/auth/verification-progress/route.ts) |
| POST | `/api/v1/auth/verify-email` | [route.ts](web/app/api/v1/auth/verify-email/route.ts) |
| PATCH, DELETE | `/api/v1/comments/[commentId]` | [route.ts](web/app/api/v1/comments/%5BcommentId%5D/route.ts) |
| GET | `/api/v1/notifications` | [route.ts](web/app/api/v1/notifications/route.ts) |
| PATCH | `/api/v1/notifications/[notificationId]/read` | [route.ts](web/app/api/v1/notifications/%5BnotificationId%5D/read/route.ts) |
| GET | `/api/v1/notifications/push-config` | [route.ts](web/app/api/v1/notifications/push-config/route.ts) |
| POST, DELETE | `/api/v1/notifications/subscriptions` | [route.ts](web/app/api/v1/notifications/subscriptions/route.ts) |
| GET, POST | `/api/v1/teams` | [route.ts](web/app/api/v1/teams/route.ts) |
| GET, DELETE | `/api/v1/teams/[teamId]` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/route.ts) |
| GET, POST | `/api/v1/teams/[teamId]/events` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/events/route.ts) |
| GET, PATCH, DELETE | `/api/v1/teams/[teamId]/events/[eventId]` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/events/%5BeventId%5D/route.ts) |
| GET, POST | `/api/v1/teams/[teamId]/events/[eventId]/checklist` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/events/%5BeventId%5D/checklist/route.ts) |
| PATCH, DELETE | `/api/v1/teams/[teamId]/events/[eventId]/checklist/[itemId]` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/events/%5BeventId%5D/checklist/%5BitemId%5D/route.ts) |
| GET, POST | `/api/v1/teams/[teamId]/events/[eventId]/comments` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/events/%5BeventId%5D/comments/route.ts) |
| PATCH, DELETE | `/api/v1/teams/[teamId]/events/[eventId]/comments/[commentId]` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/events/%5BeventId%5D/comments/%5BcommentId%5D/route.ts) |
| GET, POST | `/api/v1/teams/[teamId]/events/[eventId]/expenses` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/events/%5BeventId%5D/expenses/route.ts) |
| DELETE | `/api/v1/teams/[teamId]/events/[eventId]/expenses/[expenseId]` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/events/%5BeventId%5D/expenses/%5BexpenseId%5D/route.ts) |
| GET, PUT | `/api/v1/teams/[teamId]/events/[eventId]/rsvp` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/events/%5BeventId%5D/rsvp/route.ts) |
| GET | `/api/v1/teams/[teamId]/home` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/home/route.ts) |
| POST | `/api/v1/teams/[teamId]/invite-code` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/invite-code/route.ts) |
| GET | `/api/v1/teams/[teamId]/join-requests` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/join-requests/route.ts) |
| POST | `/api/v1/teams/[teamId]/join-requests/[requestId]/approve` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/join-requests/%5BrequestId%5D/approve/route.ts) |
| POST | `/api/v1/teams/[teamId]/join-requests/[requestId]/reject` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/join-requests/%5BrequestId%5D/reject/route.ts) |
| POST | `/api/v1/teams/[teamId]/leave` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/leave/route.ts) |
| GET | `/api/v1/teams/[teamId]/memories` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/memories/route.ts) |
| GET | `/api/v1/teams/[teamId]/members` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/members/route.ts) |
| PATCH | `/api/v1/teams/[teamId]/members/[userId]/invite-permission` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/members/%5BuserId%5D/invite-permission/route.ts) |
| POST | `/api/v1/teams/[teamId]/members/[userId]/owner` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/members/%5BuserId%5D/owner/route.ts) |
| PATCH | `/api/v1/teams/[teamId]/my-nickname` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/my-nickname/route.ts) |
| GET, POST | `/api/v1/teams/[teamId]/photos` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/photos/route.ts) |
| GET, DELETE | `/api/v1/teams/[teamId]/photos/[photoId]` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/photos/%5BphotoId%5D/route.ts) |
| PUT | `/api/v1/teams/[teamId]/photos/[photoId]/calendar-cover` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/photos/%5BphotoId%5D/calendar-cover/route.ts) |
| PUT | `/api/v1/teams/[teamId]/photos/[photoId]/event` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/photos/%5BphotoId%5D/event/route.ts) |
| GET, POST | `/api/v1/teams/[teamId]/photos/[photoId]/comments` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/photos/%5BphotoId%5D/comments/route.ts) |
| GET | `/api/v1/teams/[teamId]/photos/[photoId]/image` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/photos/%5BphotoId%5D/image/route.ts) |
| GET, PUT | `/api/v1/teams/[teamId]/photos/[photoId]/reactions` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/photos/%5BphotoId%5D/reactions/route.ts) |
| GET | `/api/v1/teams/[teamId]/photos/filters` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/photos/filters/route.ts) |
| GET | `/api/v1/teams/[teamId]/usage` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/usage/route.ts) |
| GET | `/api/v1/teams/[teamId]/yearbook` | [route.ts](web/app/api/v1/teams/%5BteamId%5D/yearbook/route.ts) |
| GET | `/api/v1/teams/invite-preview` | [route.ts](web/app/api/v1/teams/invite-preview/route.ts) |
| POST | `/api/v1/teams/join` | [route.ts](web/app/api/v1/teams/join/route.ts) |
| GET | `/api/v1/teams/join-requests/mine` | [route.ts](web/app/api/v1/teams/join-requests/mine/route.ts) |
| GET, PATCH, DELETE | `/api/v1/users/me` | [route.ts](web/app/api/v1/users/me/route.ts) |
| PUT | `/api/v1/users/me/default-team` | [route.ts](web/app/api/v1/users/me/default-team/route.ts) |
| POST | `/api/v1/users/me/password` | [route.ts](web/app/api/v1/users/me/password/route.ts) |
| GET, POST | `/api/v1/users/me/recovery-codes` | [route.ts](web/app/api/v1/users/me/recovery-codes/route.ts) |

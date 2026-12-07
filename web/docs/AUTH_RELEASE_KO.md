> 개발 당시 작성한 이력이다. 제출본의 실행 조건과 서비스 상태는 루트의 명세·매뉴얼을 기준으로 확인한다. 공유 사본에서 기존 계정 ID, 배포 식별자 등은 생략했다.

# 모아달 실제 사용자 가입 인증 준비

## 가입 방식

사용자는 **이메일 인증, SMS 인증, PASS 본인확인 중 하나**를 선택해 가입합니다. 세 방식은 독립적이며 이메일을 먼저 인증한 뒤 SMS/PASS로 넘어가지 않습니다. 이메일 가입자는 이메일 주소와 비밀번호를, SMS/PASS 가입자는 별도 로그인 아이디와 비밀번호를 사용합니다. SMS는 전화번호를 사용할 수 있는지 확인하는 절차이며 실명 본인확인은 아닙니다. PASS는 PortOne V2의 KG이니시스 통합인증 채널에서 PASS를 지정하고, 서버가 결과를 다시 조회합니다.

구글·카카오 간편가입은 별도 선택지입니다. 인증 제공자가 돌려준 고유 사용자 ID로 모아달 계정을 찾거나 만듭니다. 동일한 이메일 주소가 있다는 이유만으로 기존 비밀번호 계정에 자동 연결하지 않습니다. 간편가입 사용자는 모아달 비밀번호를 새로 만들지 않습니다.

비밀번호로 로그인하는 계정은 마이페이지에서 현재 비밀번호를 입력하고 새 비밀번호로 변경할 수 있습니다. 변경 요청은 `POST /api/v1/users/me/password`로 처리하며, 현재 비밀번호를 서버에서 확인한 뒤 새 비밀번호를 Argon2id 해시로 저장합니다. 변경에 성공하면 해당 계정의 모든 로그인 세션을 무효화하므로 새 비밀번호로 다시 로그인해야 합니다. 구글·카카오 간편가입 계정에는 모아달 비밀번호가 없으므로 이 기능을 제공하지 않습니다.

외부 발송·인증 서비스가 설정되지 않은 방식은 화면에서 비활성화되고 서버도 거절합니다. 공개 가입 절차에 개발용 인증 우회는 없습니다. 현재 외부 서비스 계정이 없어 **신규 가입 방식을 실제 사용자에게 열 수 없습니다**. 준비된 코드와 배포는 별개이며, 실사용 전 각 제공자 설정과 실제 수신·인증 검증이 필요합니다.

별도로 준비한 `[기존 계정 ID 생략]`, `[기존 계정 ID 생략]`, `[기존 계정 ID 생략]`은 일반 사용자 권한의 기능 점검용 계정입니다. 이 계정들은 이메일·SMS·PASS 본인확인을 마친 실제 가입자가 아닙니다. 운영용 관리자 계정은 `[기존 계정 ID 생략]` 하나이며 관리자 화면 접근 권한이 있습니다. 이전 관리자 계정 3개와 그 데이터는 제거합니다.

## 배포 전 준비할 계정

| 방식 | 준비할 것 | 서버 환경 변수 |
| --- | --- | --- |
| 이메일 | 소유 도메인을 Resend에 등록하고 발신 도메인 인증 | `RESEND_API_KEY` (비밀), `MOADAL_EMAIL_FROM` (인증된 발신 주소) |
| SMS | SOLAPI 계정, 발신번호 등록, 잔액·과금 설정 | `SOLAPI_API_KEY` (비밀), `SOLAPI_API_SECRET` (비밀), `MOADAL_SMS_FROM` (등록 발신번호), `MOADAL_SMS_PEPPER` (32자 이상 무작위 비밀) |
| PASS | PortOne V2 계정, KG이니시스 통합인증 계약, PASS 실운영(LIVE) 채널, 사이트 주소 등록 | `PORTONE_STORE_ID`, `PORTONE_CHANNEL_KEY`, `PORTONE_API_SECRET` (비밀) |
| 구글 | Google Cloud OAuth 웹 클라이언트, 동의 화면, 승인된 리디렉션 URI | `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` (비밀), `GOOGLE_OAUTH_REDIRECT_URI` |
| 카카오 | Kakao Developers 앱, 카카오 로그인, 승인된 리디렉션 URI, 클라이언트 시크릿 활성화 | `KAKAO_REST_API_KEY`, `KAKAO_CLIENT_SECRET` (비밀), `KAKAO_OAUTH_REDIRECT_URI` |

비밀값은 Git, 문서, 채팅에 붙여넣지 않고 Sites의 서버 환경 변수에 입력합니다. `MOADAL_SMS_PEPPER`는 32자 이상 무작위 값으로 생성합니다. 실제 사용하려는 방식만 연결하면 됩니다. 계정을 아직 준비하지 않았다면 비활성화된 선택지를 그대로 유지합니다.

구글 승인된 리디렉션 URI는 `https://moadal-dabin-20261013.dabin7235.chatgpt.site/api/v1/auth/oauth/google/callback`입니다. 카카오 Redirect URI는 `https://moadal-dabin-20261013.dabin7235.chatgpt.site/api/v1/auth/oauth/kakao/callback`입니다. 서버의 해당 환경 변수에도 같은 주소를 정확히 입력해야 합니다. 도메인을 바꾸면 제공자 설정과 서버 설정을 함께 바꿉니다.

## 적용된 보호

- 이메일 방식은 인증 링크를 24시간 안에 한 번 사용해야 로그인할 수 있습니다. 링크 토큰은 256비트 무작위 값이며 DB에는 SHA-256 해시만 저장합니다. 토큰은 URL 조각(`#`)에 담아 일반 HTTP 요청과 Referer에 실리지 않게 했습니다.
- SMS/PASS 방식은 가입 직후 30분 유효한 `HttpOnly`, `SameSite=Lax`, HTTPS `Secure` 인증 진행 쿠키로 후속 절차에 진입합니다. 쿠키가 만료되면 아이디와 비밀번호로 가입 인증을 다시 이어갈 수 있습니다.
- SMS 코드는 5분 유효하며 최대 5회 입력할 수 있습니다. 코드 자체는 저장하지 않고 서버 비밀키로 HMAC 처리합니다. PASS 완료 여부는 브라우저 응답 대신 PortOne 서버 API에서 `VERIFIED` 상태, 설정한 채널 키, 실운영 채널 종류와 인증 고객 정보를 확인합니다.
- 가입 요청은 1시간 기준 IP당 10회, 가입 식별자당 3회로 제한합니다. 이메일 재발송과 SMS/PASS 시작에도 별도 제한이 있습니다. D1의 원자적 카운터를 사용합니다.
- 비밀번호는 OWASP Password Storage Cheat Sheet의 Argon2id 최소 설정인 메모리 19 MiB, 2회 반복, 병렬 1로 저장합니다. 기존 PBKDF2 해시는 로그인 성공 시 Argon2id로 교체합니다.
- 새 관리자와 테스트 계정의 비밀번호도 각자 다른 Argon2id 해시로 D1에 저장합니다. 이전 관리자 로그인에 쓰던 `MOADAL_ADMIN_PASSWORD` 서버 비밀값은 사용하지 않습니다. 관리자 화면과 API는 서버에서 관리자 권한을 확인하며, 계정을 정지하면 활성 세션을 무효화하고 작업 기록을 남깁니다.
- 간편가입은 제공자별 고유 사용자 ID로 계정을 구분합니다. OAuth `state`는 일회용 서버 기록과 브라우저 쿠키로 검증합니다. 구글은 PKCE·nonce·서명된 ID 토큰을 확인하고, 카카오는 서버가 교환한 액세스 토큰으로 사용자 정보를 조회합니다.

## 출시 순서

1. 실제 사용할 발송 서비스 및 OAuth 제공자 계정을 만들고 도메인·리디렉션 URI를 등록합니다.
2. 해당 서버 환경 변수를 설정합니다. 브라우저에 노출되는 설정값과 서버 비밀값을 구분합니다.
3. 테스트 이메일, 휴대전화, PASS 계정 및 구글·카카오 테스트 계정으로 **각 경로를 따로** 끝까지 검증합니다. 실제 메일·SMS 수신, PASS 결과, 제공자 로그인과 재로그인을 확인합니다.
4. 검증이 끝난 버전을 배포합니다. Sites는 Worker 업로드 전에 `drizzle`의 대기 중인 D1 마이그레이션을 적용합니다.
5. 공개 화면에서 설정되지 않은 방식이 비활성화되는지 확인하고 실제 사용자 초대를 시작합니다.

참고: [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [Resend 도메인 인증](https://resend.com/docs/dashboard/domains/introduction), [SOLAPI API 인증](https://solapi.com/developers/api/authentication-api-key), [PortOne V2 본인확인](https://developers.portone.io/opi/ko/extra/identity-verification/readme-v2), [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect), [Kakao Login REST API](https://developers.kakao.com/docs/en/kakaologin/rest-api)

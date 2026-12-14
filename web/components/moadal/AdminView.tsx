"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, CalendarDays, Camera, CheckCircle2, ChevronDown, ChevronUp, Copy, HardDrive, KeyRound, LockKeyhole, MessageCircle, RefreshCw, Search, ShieldCheck, UsersRound } from "lucide-react";
import { api, formatBytes, initials, json } from "@/lib/client/api";
import { Empty, Loading, Modal, Pill } from "./ui";

type AdminStats = { users: number; teams: number; events: number; photos: number; comments: number; storageBytes?: number };
type AdminUser = {
  id: string;
  username: string | null;
  email: string;
  nickname: string;
  isAdmin: boolean;
  verificationMethod: string;
  createdAt: string | number;
  suspendedAt: string | number | null;
  teamCount: number;
};
type AdminTeam = {
  id: string;
  name: string;
  ownerNickname: string;
  memberCount: number;
  eventCount: number;
  photoCount: number;
  storageBytes?: number;
};
type AdminAction = { id: string; action: string; target: string; createdAt: string | number };
type AdminOverview = { stats: AdminStats; users: AdminUser[]; teams: AdminTeam[]; recentActions: AdminAction[] };
type LoginLockout = {
  id: string;
  scope: "pair" | "account" | "ip" | "legacy";
  accountLabel: string | null;
  failures: number;
  blockedUntil: number;
  remainingSeconds: number;
};

const USER_PAGE_SIZE = 5;
const ACTION_PAGE_SIZE = 5;

const lockoutScopeLabels: Record<LoginLockout["scope"], string> = {
  pair: "계정·접속 환경",
  account: "계정",
  ip: "접속 환경",
  legacy: "이전 기록",
};

const statCards = [
  { key: "users", label: "가입 계정", icon: UsersRound },
  { key: "teams", label: "팀", icon: ShieldCheck },
  { key: "events", label: "일정", icon: CalendarDays },
  { key: "photos", label: "사진", icon: Camera },
  { key: "comments", label: "댓글", icon: MessageCircle },
] as const;

function formatDate(value: string | number | null): string {
  if (value === null) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "-" : new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "short", day: "numeric" }).format(date);
}

function accountLabel(user: AdminUser): string {
  return user.username || user.email || "간편가입 계정";
}

function formatRemaining(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  if (whole < 60) return `${whole}초`;
  const minutes = Math.floor(whole / 60);
  return `${minutes}분${whole % 60 ? ` ${whole % 60}초` : ""}`;
}

function formatExpiry(value: number): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "-" : new Intl.DateTimeFormat("ko-KR", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}

export default function AdminView() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lockouts, setLockouts] = useState<LoginLockout[] | null>(null);
  const [lockoutsLoading, setLockoutsLoading] = useState(true);
  const [lockoutsError, setLockoutsError] = useState("");
  const [message, setMessage] = useState("");
  const [userQuery, setUserQuery] = useState("");
  const [visibleUserCount, setVisibleUserCount] = useState(USER_PAGE_SIZE);
  const [visibleActionCount, setVisibleActionCount] = useState(ACTION_PAGE_SIZE);
  const [teamQuery, setTeamQuery] = useState("");
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const [temporary, setTemporary] = useState<{ nickname: string; password: string } | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setOverview(await api<AdminOverview>("/admin/overview"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "운영 현황을 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadLockouts = useCallback(async () => {
    setLockoutsLoading(true);
    setLockoutsError("");
    try {
      const result = await api<{ lockouts: LoginLockout[] }>("/admin/login-lockouts");
      setLockouts(result.lockouts);
    } catch (cause) {
      setLockoutsError(cause instanceof Error ? cause.message : "로그인 잠금 현황을 불러오지 못했습니다.");
    } finally {
      setLockoutsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void api<AdminOverview>("/admin/overview")
      .then(result => { if (active) setOverview(result); })
      .catch(cause => {
        if (active) setError(cause instanceof Error ? cause.message : "운영 현황을 불러오지 못했습니다.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    void api<{ lockouts: LoginLockout[] }>("/admin/login-lockouts")
      .then(result => { if (active) setLockouts(result.lockouts); })
      .catch(cause => {
        if (active) setLockoutsError(cause instanceof Error ? cause.message : "로그인 잠금 현황을 불러오지 못했습니다.");
      })
      .finally(() => { if (active) setLockoutsLoading(false); });
    return () => { active = false; };
  }, []);

  async function issueTemporaryPassword(user: AdminUser) {
    if (user.isAdmin || pendingUserId) return;
    if (!window.confirm(`${user.nickname} 계정에 임시 비밀번호를 발급할까요?\n\n본인임을 먼저 확인해주세요. 발급하면 지금 비밀번호는 바로 사용할 수 없고 모든 기기에서 로그아웃됩니다.`)) return;
    setPendingUserId(user.id); setError(""); setMessage("");
    try {
      const result = await api<{ temporaryPassword: string }>(`/admin/users/${encodeURIComponent(user.id)}/temporary-password`, json("POST"));
      setTemporary({ nickname: user.nickname, password: result.temporaryPassword });
      await loadOverview();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "임시 비밀번호를 발급하지 못했습니다.");
    } finally { setPendingUserId(null); }
  }

  async function changeStatus(user: AdminUser) {
    if (user.isAdmin || pendingUserId) return;
    const suspend = !user.suspendedAt;
    if (suspend && !window.confirm(`${user.nickname} 계정의 이용을 제한할까요? 현재 로그인된 세션도 종료됩니다.`)) return;
    setPendingUserId(user.id);
    setError("");
    setMessage("");
    try {
      await api<{ ok: true }>(`/admin/users/${encodeURIComponent(user.id)}/status`, json("POST", { suspended: suspend }));
      setOverview(current => current ? {
        ...current,
        users: current.users.map(item => item.id === user.id
          ? { ...item, suspendedAt: suspend ? new Date().toISOString() : null }
          : item),
      } : current);
      setMessage(`${user.nickname} 계정이 ${suspend ? "이용 제한" : "다시 활성화"}되었습니다.`);
      await loadOverview();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "계정 상태를 바꾸지 못했습니다.");
    } finally {
      setPendingUserId(null);
    }
  }

  const filteredUsers = overview?.users.filter(user =>
    [user.nickname, user.username || "", user.email].some(value => value.toLocaleLowerCase("ko-KR").includes(userQuery.trim().toLocaleLowerCase("ko-KR")))) ?? [];
  const visibleUsers = filteredUsers.slice(0, visibleUserCount);
  const remainingUsers = Math.max(0, filteredUsers.length - visibleUserCount);
  const visibleActions = overview?.recentActions.slice(0, visibleActionCount) ?? [];
  const remainingActions = Math.max(0, (overview?.recentActions.length ?? 0) - visibleActionCount);
  const filteredTeams = overview?.teams.filter(team =>
    [team.name, team.ownerNickname].some(value => value.toLocaleLowerCase("ko-KR").includes(teamQuery.trim().toLocaleLowerCase("ko-KR")))) ?? [];

  async function copyTemporary() {
    if (!temporary) return;
    try { await navigator.clipboard.writeText(temporary.password); setMessage("임시 비밀번호를 복사했습니다."); }
    catch { setError("복사하지 못했습니다. 직접 선택해 복사해주세요."); }
  }

  return <div className="page-content admin-page">
    {temporary && <Modal title="임시 비밀번호" onClose={() => setTemporary(null)}>
      <div className="modal-form">
        <p><strong>{temporary.nickname}</strong>님의 임시 비밀번호예요. 이 창을 닫으면 다시 볼 수 없어요. 본인에게만 안전하게 전달해주세요.</p>
        <p className="temporary-password"><code>{temporary.password}</code></p>
        <p className="field-hint">로그인하면 새 비밀번호로 바꾸라는 안내가 표시됩니다.</p>
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => void copyTemporary()}><Copy size={15} /> 복사</button><button type="button" className="primary-button" onClick={() => setTemporary(null)}>닫기</button></div>
      </div>
    </Modal>}
    <div className="page-heading admin-heading"><div><span className="eyebrow">SERVICE OPERATIONS</span><h1>관리자 페이지</h1><p>서비스 현황과 계정·팀을 확인하고 운영합니다.</p></div><button className="secondary-button admin-refresh" onClick={() => { void loadOverview(); void loadLockouts(); }} disabled={loading || lockoutsLoading}><RefreshCw size={16} className={loading || lockoutsLoading ? "admin-spinning" : ""} /> 새로고침</button></div>

    {error && <div className="admin-alert admin-alert-error" role="alert">{error}<button className="text-link" onClick={() => void loadOverview()}>다시 시도</button></div>}
    {message && <div className="admin-alert" role="status"><CheckCircle2 size={17} />{message}</div>}

    {!overview && loading ? <section className="surface-card"><Loading /></section> : overview && <>
      <div className="admin-stats" aria-label="서비스 현황">{statCards.map(({ key, label, icon: Icon }) => <article className="admin-stat" key={key}><span className="admin-stat-icon"><Icon size={20} /></span><span>{label}</span><strong>{overview.stats[key].toLocaleString("ko-KR")}</strong></article>)}<article className="admin-stat"><span className="admin-stat-icon"><HardDrive size={20} /></span><span>사진 저장 용량</span><strong>{formatBytes(overview.stats.storageBytes ?? 0)}</strong></article></div>

      <section className="surface-card admin-section admin-lockout-section"><div className="section-head"><div><span className="eyebrow">LOGIN SECURITY</span><h2>로그인 잠금 현황</h2></div><Pill tone={lockouts?.length ? "peach" : "mint"}>{lockouts === null ? lockoutsLoading ? "확인 중" : "확인 불가" : `${lockouts.length}건`}</Pill></div><p className="admin-lockout-help">로그인 시도가 많아 일시 차단된 기록을 최대 100건 표시합니다. 남은 시간은 마지막 조회 시점 기준이며 새로고침하면 갱신됩니다.</p>
        {lockoutsError && <div className="admin-alert admin-alert-error" role="alert">{lockoutsError}<button className="text-link" onClick={() => void loadLockouts()}>다시 시도</button></div>}
        {lockouts === null ? lockoutsLoading ? <Loading /> : null : lockouts.length ? <div className="admin-lockout-list">{lockouts.map(lockout => <article className="admin-lockout-row" key={lockout.id}><span className="admin-lockout-icon"><LockKeyhole size={18} /></span><div className="admin-lockout-main"><strong>{lockout.accountLabel || `${lockoutScopeLabels[lockout.scope]} 차단`}</strong><small>{lockoutScopeLabels[lockout.scope]} · 시도 {lockout.failures}회</small></div><div className="admin-lockout-expiry"><strong>남은 시간 {formatRemaining(lockout.remainingSeconds)}</strong><small>{formatExpiry(lockout.blockedUntil)} 해제 예정</small></div></article>)}</div> : <Empty icon={<LockKeyhole size={26} />} title="현재 잠긴 로그인이 없어요" text="일시 차단 중인 로그인 시도가 생기면 여기에 표시됩니다." />}
      </section>

      <div className="admin-columns">
        <section className="surface-card admin-section"><div className="section-head"><div><span className="eyebrow">ACCOUNTS</span><h2>사용자 계정</h2></div><Pill>최근 {overview.users.length}명 조회</Pill></div>
          <label className="admin-search"><Search size={17} /><span className="sr-only">사용자 검색</span><input type="search" value={userQuery} onChange={event => { setUserQuery(event.target.value); setVisibleUserCount(USER_PAGE_SIZE); }} placeholder="이름, 아이디, 이메일 검색" /></label>
          <div className="admin-list">{filteredUsers.length ? visibleUsers.map(user => <article className="admin-user-row" key={user.id}><span className="avatar" aria-hidden="true">{initials(user.nickname)}</span><div className="admin-row-main"><strong>{user.nickname}</strong><small>{accountLabel(user)}</small><span className="admin-row-meta">{user.verificationMethod.toUpperCase()} · {user.teamCount}개 팀 · {formatDate(user.createdAt)} 가입</span></div><div className="admin-user-controls">{user.isAdmin ? <Pill tone="peach">관리자</Pill> : <><Pill tone={user.suspendedAt ? "peach" : "mint"}>{user.suspendedAt ? "이용 제한" : "활성"}</Pill>{user.verificationMethod !== "google" && user.verificationMethod !== "kakao" && <button className="icon-button outlined admin-temp-password" disabled={pendingUserId !== null} onClick={() => void issueTemporaryPassword(user)} aria-label={`${user.nickname} 임시 비밀번호 발급`} title="임시 비밀번호 발급"><KeyRound size={15} /></button>}<button className="secondary-button admin-status-button" disabled={pendingUserId !== null} onClick={() => void changeStatus(user)} aria-label={`${user.nickname} 계정 ${user.suspendedAt ? "다시 활성화" : "이용 제한"}`}>{pendingUserId === user.id ? "처리 중..." : user.suspendedAt ? "활성화" : "이용 제한"}</button></>}</div></article>) : <Empty icon={<UsersRound size={26} />} title={userQuery ? "검색 결과가 없어요" : "계정이 없어요"} text={userQuery ? "다른 검색어를 입력해주세요." : "가입된 계정이 여기에 표시됩니다."} />}</div>
          {remainingUsers > 0 && <div className="admin-list-more"><button type="button" className="secondary-button" onClick={() => setVisibleUserCount(count => count + USER_PAGE_SIZE)} aria-label={`사용자 ${Math.min(USER_PAGE_SIZE, remainingUsers)}명 더 보기, ${remainingUsers}명 남음`}>사용자 더보기 (남은 {remainingUsers}명)<ChevronDown size={16} aria-hidden="true" /></button></div>}
        </section>

        <div className="admin-side-stack"><section className="surface-card admin-section"><div className="section-head"><div><span className="eyebrow">TEAMS</span><h2>팀 현황</h2></div><Pill>최근 {overview.teams.length}개 표시</Pill></div><label className="admin-search"><Search size={17} /><span className="sr-only">팀 검색</span><input type="search" value={teamQuery} onChange={event => setTeamQuery(event.target.value)} placeholder="팀 이름, 소유자 검색" /></label><div className="admin-list">{filteredTeams.length ? filteredTeams.map(team => <article className="admin-team-row" key={team.id}><span className="team-menu-avatar" aria-hidden="true">{initials(team.name)}</span><div><strong>{team.name}</strong><small>소유자 {team.ownerNickname} · 팀원 {team.memberCount}명</small><span className="admin-row-meta">일정 {team.eventCount}개 · 사진 {team.photoCount}장 · {formatBytes(team.storageBytes ?? 0)}</span></div></article>) : <Empty icon={<UsersRound size={26} />} title={teamQuery ? "검색 결과가 없어요" : "팀이 없어요"} text={teamQuery ? "다른 검색어를 입력해주세요." : "만들어진 팀이 여기에 표시됩니다."} />}</div></section>

          <section className="surface-card admin-section"><div className="section-head"><div><span className="eyebrow">ACTIVITY</span><h2>최근 관리자 작업</h2></div><Activity size={19} className="admin-section-icon" /></div><div className="admin-list">{overview.recentActions.length ? visibleActions.map(action => <article className="admin-action-row" key={action.id}><span className="admin-action-dot" /><div><strong>{action.action}</strong><small>{action.target}</small></div><time>{formatDate(action.createdAt)}</time></article>) : <Empty icon={<Activity size={26} />} title="아직 작업 기록이 없어요" text="관리자 작업을 수행하면 여기에 기록됩니다." />}</div>
            {remainingActions > 0 ? <div className="admin-list-more"><button type="button" className="secondary-button" onClick={() => setVisibleActionCount(count => count + ACTION_PAGE_SIZE)} aria-label={`관리 작업 ${Math.min(ACTION_PAGE_SIZE, remainingActions)}건 더 보기, ${remainingActions}건 남음`}>관리 작업 더보기 (남은 {remainingActions}건)<ChevronDown size={16} aria-hidden="true" /></button></div> : overview.recentActions.length > ACTION_PAGE_SIZE && <div className="admin-list-more"><button type="button" className="secondary-button" onClick={() => setVisibleActionCount(ACTION_PAGE_SIZE)}>관리 작업 접기<ChevronUp size={16} aria-hidden="true" /></button></div>}
          </section></div>
      </div>
    </>}
  </div>;
}

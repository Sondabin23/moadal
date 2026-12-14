"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BookHeart, CalendarDays, Camera, ChevronDown, House, LogOut, Megaphone, Plus, Settings2, Share2, ShieldCheck, Star, UserRound, UsersRound, X } from "lucide-react";
import { ApiError, api, json, initials } from "@/lib/client/api";
import { clearInviteCodeFromLocation, inviteCodeFromLocation } from "@/lib/client/invite-link";
import { usePullToRefresh } from "@/hooks/use-pull-to-refresh";
import { disableCurrentBrowserPush } from "@/lib/client/push-subscription";
import type { Team, User, View } from "./types";
import Auth from "./Auth";
import TeamStart from "./TeamStart";
import HomeView from "./HomeView";
import CalendarView from "./CalendarView";
import AlbumView from "./AlbumView";
import TeamView from "./TeamView";
import ProfileView from "./ProfileView";
import AdminView from "./AdminView";
import AnnouncementsView from "./AnnouncementsView";
import YearbookView from "./YearbookView";
import InviteDialog from "./InviteDialog";
import NotificationCenter from "./NotificationCenter";
import { Loading, Modal } from "./ui";

const nav = [
  { view: "home" as View, label: "홈", icon: House },
  { view: "calendar" as View, label: "캘린더", icon: CalendarDays },
  { view: "album" as View, label: "앨범", icon: Camera },
  { view: "memories" as View, label: "추억", icon: BookHeart },
  { view: "announcements" as View, label: "공지사항", icon: Megaphone },
  { view: "profile" as View, label: "마이페이지", icon: UserRound },
];
const SESSION_IDLE_MS = 60 * 60 * 1000;
const ACTIVITY_SYNC_MS = 30 * 1000;
const idleDeadline = () => Date.now() + SESSION_IDLE_MS;

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [view, setView] = useState<View>("home");
  const [booting, setBooting] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [newTeamOpen, setNewTeamOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [authNotice, setAuthNotice] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [focusEvent, setFocusEvent] = useState<{ teamId: string; eventId: string } | null>(null);
  const [focusPhoto, setFocusPhoto] = useState<{ teamId: string; photoId: string } | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const calendarRefreshComplete = useRef<(() => void) | null>(null);
  const sessionExpiry = useRef<number | null>(null);
  const onCalendarRefreshComplete = useCallback(() => {
    calendarRefreshComplete.current?.();
    calendarRefreshComplete.current = null;
  }, []);

  function consumeNotificationLink(availableTeams: Team[]) {
    const address = new URL(window.location.href);
    const linkedTeam = address.searchParams.get("teamId");
    const linkedEvent = address.searchParams.get("eventId");
    const linkedPhoto = address.searchParams.get("photoId");
    if (!linkedTeam || (!linkedEvent && !linkedPhoto)) return;
    address.searchParams.delete("teamId");
    address.searchParams.delete("eventId");
    address.searchParams.delete("photoId");
    window.history.replaceState(null, "", `${address.pathname}${address.search}${address.hash}`);
    const linkedId = linkedEvent ?? linkedPhoto ?? "";
    if (!availableTeams.some(item => item.id === linkedTeam) || linkedId.length > 80) return;
    setTeamId(linkedTeam);
    window.localStorage.setItem("moadal.teamId", linkedTeam);
    if (linkedEvent) { setFocusEvent({ teamId: linkedTeam, eventId: linkedEvent }); setView("calendar"); }
    else { setFocusPhoto({ teamId: linkedTeam, photoId: linkedId }); setView("album"); }
  }

  /** After login the default team comes first; otherwise the explicit or last-viewed team. */
  const loadTeams = useCallback(async (preferredId?: string, preferDefault = false) => {
    const result = await api<{ teams: Team[] }>("/teams");
    const next = result.teams;
    setTeams(next);
    const defaultId = preferDefault ? next.find(team => team.isDefault)?.id : undefined;
    const stored = preferredId || defaultId || window.localStorage.getItem("moadal.teamId");
    const chosen = next.find(team => team.id === stored)?.id || next[0]?.id || null;
    setTeamId(chosen);
    if (chosen) window.localStorage.setItem("moadal.teamId", chosen);
    else window.localStorage.removeItem("moadal.teamId");
    return next;
  }, []);

  useEffect(() => {
    let live = true;
    (async () => {
      // An email link can belong to a different account than the current session.
      // Let Auth exchange it and run any selected second verification step.
      const location = new URL(window.location.href);
      if (new URLSearchParams(location.hash.slice(1)).has("verify-email") ||
        location.searchParams.has("identityVerificationId") || location.searchParams.has("code")) {
        if (live) setBooting(false);
        return;
      }
      try {
        const result = await api<{ user: User; expiresAt: number }>("/auth/me");
        if (live) {
          sessionExpiry.current = result.expiresAt;
          setUser(result.user);
          const nextTeams = await loadTeams(undefined, true);
          if (result.user.isAdmin && nextTeams.length === 0) setView("admin");
          if (result.user.passwordChangeRequired) { setView("profile"); setNotice("임시 비밀번호로 로그인했어요. 마이페이지에서 새 비밀번호로 바꿔주세요."); }
          if (nextTeams.length > 0 && inviteCodeFromLocation()) setNewTeamOpen(true);
          consumeNotificationLink(nextTeams);
        }
      } catch { /* 401 is expected for guests. */ }
      finally { if (live) setBooting(false); }
    })();
    return () => { live = false; };
  }, [loadTeams]);

  const team = teams.find(item => item.id === teamId) || null;
  const currentUserId = user?.id;

  const refreshActiveView = useCallback(async () => {
    try {
      await loadTeams(teamId ?? undefined);
      if (view === "calendar" && teamId) {
        await new Promise<void>(resolve => {
          const timeout = window.setTimeout(() => { calendarRefreshComplete.current = null; resolve(); }, 8000);
          calendarRefreshComplete.current = () => { window.clearTimeout(timeout); resolve(); };
          setRefreshKey(key => key + 1);
        });
        return;
      }
      const path = view === "admin" ? "/admin/overview"
        : view === "announcements" ? "/announcements?page=1"
        : !teamId ? null
        : view === "home" ? `/teams/${teamId}/home`
        : view === "album" ? `/teams/${teamId}/photos`
        : view === "memories" ? `/teams/${teamId}/yearbook?offsetMinutes=${new Date().getTimezoneOffset()}`
        : view === "team" ? `/teams/${teamId}/members`
        : null;
      if (path) await api(path);
      setRefreshKey(key => key + 1);
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "새로고침하지 못했습니다.");
      throw cause;
    }
  }, [loadTeams, teamId, view]);
  const pullRefresh = usePullToRefresh(mainRef, refreshActiveView, Boolean(user) && !booting);

  useEffect(() => {
    if (view !== "profile" || !currentUserId) return;
    const timer = window.setTimeout(() => {
      void loadTeams().catch(cause => setNotice(cause instanceof Error ? cause.message : "팀 목록을 불러오지 못했습니다."));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [view, currentUserId, loadTeams]);

  function chooseTeam(id: string) { setTeamId(id); window.localStorage.setItem("moadal.teamId", id); setMenuOpen(false); setView("home"); setRefreshKey(key => key + 1); }
  async function afterLogin(nextUser: User) {
    sessionExpiry.current = idleDeadline();
    setAuthNotice(""); setUser(nextUser); setBooting(true);
    try {
      const nextTeams = await loadTeams(undefined, true);
      setView(nextUser.passwordChangeRequired ? "profile" : nextUser.isAdmin && nextTeams.length === 0 ? "admin" : "home");
      if (nextUser.passwordChangeRequired) setNotice("임시 비밀번호로 로그인했어요. 마이페이지에서 새 비밀번호로 바꿔주세요.");
      else void remindRecoveryCodes(nextUser);
      if (nextTeams.length > 0 && inviteCodeFromLocation()) setNewTeamOpen(true);
      consumeNotificationLink(nextTeams);
    }
    catch (cause) { setNotice(cause instanceof Error ? cause.message : "팀 목록을 불러오지 못했습니다."); }
    finally { setBooting(false); }
  }
  /** One gentle reminder per login when a password account has no or few recovery codes. */
  async function remindRecoveryCodes(nextUser: User) {
    if (!nextUser.hasPassword) return;
    try {
      const status = await api<{ total: number; remaining: number }>("/users/me/recovery-codes");
      if (status.total === 0) setNotice("비밀번호를 잊었을 때를 대비해 마이페이지에서 복구 코드를 만들어 두세요.");
      else if (status.remaining <= 3) setNotice(`남은 복구 코드가 ${status.remaining}개예요. 마이페이지에서 새 코드를 만들어 두세요.`);
    } catch { /* A reminder is optional. */ }
  }
  async function changeDefaultTeam(nextId: string | null) {
    try {
      await api("/users/me/default-team", json("PUT", { teamId: nextId }));
      setTeams(current => current.map(item => ({ ...item, isDefault: item.id === nextId })));
      setNotice(nextId ? "로그인하면 이 팀이 먼저 열려요." : "기본 팀 지정을 해제했어요.");
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "기본 팀을 바꾸지 못했습니다.");
    }
  }
  function openPhotoFromNotification(targetTeamId: string, photoId: string) {
    if (!teams.some(item => item.id === targetTeamId)) {
      setNotice("이 사진이 속한 팀에 접근할 수 없습니다.");
      return;
    }
    setTeamId(targetTeamId);
    window.localStorage.setItem("moadal.teamId", targetTeamId);
    setFocusPhoto({ teamId: targetTeamId, photoId });
    setView("album");
    setRefreshKey(key => key + 1);
  }
  async function afterTeam(team: Team) {
    setTeams(current => [team, ...current.filter(item => item.id !== team.id)]);
    setTeamId(team.id);
    window.localStorage.setItem("moadal.teamId", team.id);
    setNewTeamOpen(false); setView("home"); setRefreshKey(key => key + 1); setNotice("팀에 오신 것을 환영해요!");
  }
  async function refreshTeamsAfterRequest() {
    const previousIds = new Set(teams.map(item => item.id));
    const next = await loadTeams();
    const approved = next.find(item => !previousIds.has(item.id));
    if (approved) {
      setNewTeamOpen(false);
      chooseTeam(approved.id);
      setNotice("방장이 가입 요청을 승인했습니다. 팀에 오신 것을 환영해요!");
    }
  }
  async function afterTeamRemoved() { await loadTeams(); setView("home"); setRefreshKey(key => key + 1); }
  const afterTeamUpdated = useCallback((updated: Team) => {
    setTeams(current => current.map(item => item.id === updated.id ? updated : item));
  }, []);
  const clearSignedInState = useCallback((message = "") => {
    sessionExpiry.current = null;
    setAuthNotice(message);
    setNotice(""); setUser(null); setTeams([]); setTeamId(null);
    setMenuOpen(false); setInviteOpen(false);
    window.localStorage.removeItem("moadal.teamId");
  }, []);

  useEffect(() => {
    if (!currentUserId) return;
    let active = true;
    let activityPending = false;
    let checkingExpiry = false;
    let lastActivitySync = 0;
    const expiredMessage = "1시간 동안 사용하지 않아 로그아웃됐어요. 다시 로그인해주세요.";
    const signOutExpired = () => {
      if (!active) return;
      clearSignedInState(expiredMessage);
    };
    const clearSwitchedAccount = () => {
      if (active) clearSignedInState("다른 계정으로 로그인했어요. 다시 확인해주세요.");
    };
    const checkExpiry = async () => {
      if (checkingExpiry || sessionExpiry.current === null || Date.now() < sessionExpiry.current) return;
      checkingExpiry = true;
      try {
        // Another open tab may have extended this same server session.
        const result = await api<{ user: User; expiresAt: number }>("/auth/me");
        if (!active) return;
        if (result.user.id !== currentUserId) { clearSwitchedAccount(); return; }
        sessionExpiry.current = result.expiresAt;
      } catch {
        signOutExpired();
      } finally { checkingExpiry = false; }
    };
    const onActivity = () => {
      if (sessionExpiry.current === null || activityPending) return;
      const now = Date.now();
      if (now < sessionExpiry.current && now - lastActivitySync < ACTIVITY_SYNC_MS) return;
      activityPending = true;
      lastActivitySync = now;
      void api<{ userId: string; expiresAt: number }>("/auth/activity", json("POST"))
        .then(result => {
          if (!active) return;
          if (result.userId !== currentUserId) { clearSwitchedAccount(); return; }
          sessionExpiry.current = result.expiresAt;
        })
        .catch(cause => {
          if (!active) return;
          if (cause instanceof ApiError && cause.status === 401) signOutExpired();
          else lastActivitySync = 0;
        })
        .finally(() => { activityPending = false; });
    };
    const onVisible = () => { if (document.visibilityState === "visible") void checkExpiry(); };
    const timer = window.setInterval(() => { void checkExpiry(); }, 5_000);
    window.addEventListener("pointerdown", onActivity, { passive: true });
    window.addEventListener("keydown", onActivity);
    window.addEventListener("wheel", onActivity, { passive: true });
    window.addEventListener("touchstart", onActivity, { passive: true });
    window.addEventListener("focus", checkExpiry);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("pointerdown", onActivity);
      window.removeEventListener("keydown", onActivity);
      window.removeEventListener("wheel", onActivity);
      window.removeEventListener("touchstart", onActivity);
      window.removeEventListener("focus", checkExpiry);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [currentUserId, clearSignedInState]);

  async function logout() {
    let pushCleanupFailed = false;
    let pushCleanupTimer: number | undefined;
    try {
      await Promise.race([
        disableCurrentBrowserPush(true),
        new Promise<void>((_, reject) => {
          pushCleanupTimer = window.setTimeout(() => reject(new Error("Push cleanup timed out")), 5_000);
        }),
      ]);
    } catch { pushCleanupFailed = true; }
    finally { if (pushCleanupTimer !== undefined) window.clearTimeout(pushCleanupTimer); }
    try { await api("/auth/logout", json("POST")); }
    catch (cause) { setNotice(cause instanceof Error ? cause.message : "로그아웃하지 못했습니다. 다시 시도해주세요."); return; }
    clearSignedInState(pushCleanupFailed
      ? "로그아웃했습니다. 이 브라우저의 알림 연결을 해제하지 못했어요. 브라우저 알림 설정을 확인해주세요."
      : "");
  }

  function afterPasswordChanged() {
    setUser(current => current ? { ...current, passwordChangeRequired: false } : current);
    void disableCurrentBrowserPush(false).catch(() => {});
    clearSignedInState("비밀번호를 변경했어요. 새 비밀번호로 다시 로그인해주세요.");
  }

  function afterAccountDeleted() {
    void disableCurrentBrowserPush(false).catch(() => {});
    clearSignedInState("회원탈퇴가 완료됐습니다.");
  }

  function openEventFromNotification(targetTeamId: string, eventId: string) {
    if (!teams.some(item => item.id === targetTeamId)) {
      setNotice("이 일정이 속한 팀에 접근할 수 없습니다.");
      return;
    }
    setTeamId(targetTeamId);
    window.localStorage.setItem("moadal.teamId", targetTeamId);
    setFocusEvent({ teamId: targetTeamId, eventId });
    setView("calendar");
  }

  if (booting) return <div className="boot-screen"><span className="brand-mark large"><i /><i /><i /><i /></span><Loading /></div>;
  if (!user) return <Auth onAuthenticated={afterLogin} initialSuccess={authNotice} />;

  return <div className="app-shell">
    <aside className="sidebar"><div className="brand"><span className="brand-mark"><i /><i /><i /><i /></span><span>모아달<span className="brand-en"> MOADAL</span></span></div>
      <div className="sidebar-content"><div className="sidebar-label">WORKSPACE</div><div className="team-switch-wrap"><button className="team-switch" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen}><span className="team-switch-icon"><UsersRound size={19} /></span><span className="team-switch-copy"><small>현재 팀</small><strong>{team?.name || "팀을 선택하세요"}</strong></span><ChevronDown size={16} /></button>{menuOpen && <div className="team-menu"><div className="team-menu-label">참여 중인 팀</div>{teams.map(item => <button key={item.id} onClick={() => chooseTeam(item.id)} className={item.id === teamId ? "selected" : ""}><span className="team-menu-avatar">{initials(item.name)}</span><span>{item.name}</span>{item.isDefault && <Star className="team-menu-default" size={13} fill="currentColor" aria-label="기본 팀" />}{item.id === teamId && <span className="current-dot" />}</button>)}<button className="team-menu-add" onClick={() => { setMenuOpen(false); setNewTeamOpen(true); }}><Plus size={17} /> 팀 추가하기</button></div>}</div>
      <div className="sidebar-label nav-label">MENU</div><nav className="side-nav" aria-label="주요 메뉴">{nav.map(item => <button key={item.view} className={view === item.view ? "active" : ""} onClick={() => { setView(item.view); setMenuOpen(false); }}><item.icon size={20} /><span>{item.label}</span></button>)}<button className={view === "team" ? "active" : ""} onClick={() => { setView("team"); setMenuOpen(false); }}><Settings2 size={20} /><span>팀 관리</span></button>{user.isAdmin && <button className={view === "admin" ? "active" : ""} onClick={() => { setView("admin"); setMenuOpen(false); }}><ShieldCheck size={20} /><span>관리자 페이지</span></button>}</nav></div>
      <div className="sidebar-bottom"><div className="sidebar-profile"><div className="avatar">{initials(user.nickname)}</div><div><strong>{user.nickname}</strong><small>{user.isAdmin ? "관리자" : "모아달 멤버"}</small></div></div><button className="logout-button" title="로그아웃" aria-label="로그아웃" onClick={logout}><LogOut size={18} /></button></div>
    </aside>
    <div className="main-frame"><header className="topbar"><div className="mobile-brand brand"><span className="brand-mark"><i /><i /><i /><i /></span><span>모아달</span></div><div className="breadcrumb"><span>모아달</span><span className="slash">/</span><strong>{view === "admin" ? "관리자 페이지" : view === "announcements" ? "공지사항" : team?.name || "팀 시작"}</strong></div><div className="topbar-actions"><NotificationCenter onOpenEvent={openEventFromNotification} onOpenPhoto={openPhotoFromNotification} /><button className="top-team-button" onClick={() => setMenuOpen(!menuOpen)}>{team?.name || "팀 선택"}<ChevronDown size={15} /></button><button className="top-avatar" onClick={() => setView("profile")} aria-label="마이페이지">{initials(user.nickname)}</button></div>{menuOpen && <div className="mobile-team-menu team-menu"><div className="team-menu-label">참여 중인 팀</div>{teams.map(item => <button key={item.id} onClick={() => chooseTeam(item.id)}>{item.name}{item.isDefault && <Star className="team-menu-default" size={13} fill="currentColor" aria-label="기본 팀" />}</button>)}<button className="team-menu-add" onClick={() => { setNewTeamOpen(true); setMenuOpen(false); }}><Plus size={17} /> 팀 추가하기</button></div>}</header>
      <main ref={mainRef} className="main-content"><div className={`pull-refresh-indicator${pullRefresh.distance || pullRefresh.refreshing ? " visible" : ""}`} role="status" aria-live="polite" style={{ transform: `translate(-50%, ${pullRefresh.distance}px)` }}>{pullRefresh.refreshing ? "새로고침 중..." : pullRefresh.ready ? "놓으면 새로고침" : "아래로 당겨 새로고침"}</div>{notice && <div className="notice" role="status">{notice}<button aria-label="알림 닫기" onClick={() => setNotice("")}><X size={16} /></button></div>}
        {view === "admin" && user.isAdmin ? <AdminView key={refreshKey} /> : view === "announcements" ? <AnnouncementsView key={refreshKey} user={user} /> : view === "profile" ? <ProfileView key={refreshKey} user={user} teams={teams} onUser={setUser} onTeamUpdated={afterTeamUpdated} logout={logout} onPasswordChanged={afterPasswordChanged} onAccountDeleted={afterAccountDeleted} onDefaultTeam={changeDefaultTeam} chooseTeam={chooseTeam} notify={setNotice} /> : !team ? <TeamStart key={refreshKey} onDone={afterTeam} onRefreshTeams={refreshTeamsAfterRequest} /> : <>
          {view === "home" && <HomeView key={`${team.id}-${refreshKey}`} team={team} user={user} navigate={setView} notify={setNotice} />}
          {view === "calendar" && <CalendarView key={team.id} team={team} user={user} notify={setNotice} refreshToken={refreshKey} onRefreshComplete={onCalendarRefreshComplete} focusEventId={focusEvent?.teamId === team.id ? focusEvent.eventId : null} />}
          {view === "album" && <AlbumView key={`${team.id}-${refreshKey}`} team={team} user={user} notify={setNotice} focusPhotoId={focusPhoto?.teamId === team.id ? focusPhoto.photoId : null} onFocusHandled={() => setFocusPhoto(null)} />}
          {view === "memories" && <YearbookView key={`${team.id}-${refreshKey}`} team={team} notify={setNotice} />}
          {view === "team" && <TeamView key={`${team.id}-${refreshKey}`} team={team} user={user} onRemoved={afterTeamRemoved} onUpdated={afterTeamUpdated} onInvite={() => setInviteOpen(true)} onDefaultTeam={changeDefaultTeam} notify={setNotice} />}
        </>}
      </main>
    </div>
    <nav className={`bottom-nav${user.isAdmin ? " admin-bottom-nav" : ""}${team?.canInvite ? " has-invite" : ""}`} aria-label="모바일 주요 메뉴">{nav.map(item => <button key={item.view} className={view === item.view ? "active" : ""} onClick={() => setView(item.view)}><item.icon size={22} /><span>{item.label}</span></button>)}{team?.canInvite && <button type="button" className="bottom-invite-button" onClick={() => setInviteOpen(true)}><Share2 size={22} /><span>초대</span></button>}{user.isAdmin && <button className={view === "admin" ? "active" : ""} onClick={() => setView("admin")}><ShieldCheck size={22} /><span>관리자</span></button>}</nav>
    {newTeamOpen && <Modal title="팀 추가하기" onClose={() => { setNewTeamOpen(false); clearInviteCodeFromLocation(); }} wide><TeamStart onDone={afterTeam} onRefreshTeams={refreshTeamsAfterRequest} embedded /></Modal>}
    {inviteOpen && team && <InviteDialog team={team} onClose={() => setInviteOpen(false)} onUpdated={afterTeamUpdated} notify={setNotice} />}
  </div>;
}

"use client";

import { useEffect, useState } from "react";
import { Check, Clock3, Copy, Crown, DoorOpen, HardDrive, Hash, RefreshCw, Share2, ShieldCheck, Star, Trash2, UsersRound, X } from "lucide-react";
import { api, formatBytes, initials, json } from "@/lib/client/api";
import type { Member, OwnerJoinRequest, Team, TeamUsage, User } from "./types";
import { Empty, Loading, Pill } from "./ui";

type Props = {
  team: Team;
  user: User;
  onRemoved: () => Promise<void>;
  onUpdated: (team: Team) => void;
  onInvite: () => void;
  onDefaultTeam: (teamId: string | null) => Promise<void>;
  notify: (message: string) => void;
};

export default function TeamView({ team, user, onRemoved, onUpdated, onInvite, onDefaultTeam, notify }: Props) {
  const [usage, setUsage] = useState<TeamUsage | null>(null);
  const [defaultBusy, setDefaultBusy] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  const [requests, setRequests] = useState<OwnerJoinRequest[]>([]);
  const [freshTeam, setFreshTeam] = useState<Team | null>(null);
  const [loading, setLoading] = useState(true);
  const [requestLoading, setRequestLoading] = useState(team.role === "OWNER");
  const [requestError, setRequestError] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    api<{ members: Member[] }>(`/teams/${team.id}/members`)
      .then(result => { if (live) setMembers(result.members); })
      .catch(cause => notify(cause instanceof Error ? cause.message : "팀원을 불러오지 못했습니다."))
      .finally(() => { if (live) setLoading(false); });
    // A fresh server response clears a code after invite permission was revoked.
    api<{ team: Team }>(`/teams/${team.id}`)
      .then(result => { if (live) { setFreshTeam(result.team); onUpdated(result.team); } })
      .catch(cause => notify(cause instanceof Error ? cause.message : "초대 설정을 불러오지 못했습니다."));
    api<TeamUsage>(`/teams/${team.id}/usage`)
      .then(result => { if (live) setUsage(result); })
      .catch(() => { if (live) setUsage(null); });
    if (team.role === "OWNER") {
      api<{ requests: OwnerJoinRequest[] }>(`/teams/${team.id}/join-requests`)
        .then(result => { if (live) { setRequests(result.requests); setRequestError(""); } })
        .catch(cause => { if (live) setRequestError(cause instanceof Error ? cause.message : "가입 요청을 불러오지 못했습니다."); })
        .finally(() => { if (live) setRequestLoading(false); });
    }
    return () => { live = false; };
  }, [team.id, team.role, notify, onUpdated]);

  async function refreshRequests() {
    setRequestLoading(true); setRequestError("");
    try {
      const result = await api<{ requests: OwnerJoinRequest[] }>(`/teams/${team.id}/join-requests`);
      setRequests(result.requests);
    } catch (cause) {
      setRequestError(cause instanceof Error ? cause.message : "가입 요청을 불러오지 못했습니다.");
    } finally { setRequestLoading(false); }
  }

  async function copyCode() {
    if (!freshTeam?.inviteCode) return;
    try {
      await navigator.clipboard.writeText(freshTeam.inviteCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch { notify("복사하지 못했습니다. 코드를 직접 선택해 복사해주세요."); }
  }

  async function rotateCode() {
    if (busy || team.role !== "OWNER") return;
    if (freshTeam?.inviteCode && !window.confirm("새 초대 코드를 발급할까요? 이전 코드는 즉시 사용할 수 없고, 새 코드를 다시 알려줘야 합니다.")) return;
    setBusy(true);
    try {
      const result = await api<{ team: Team }>(`/teams/${team.id}/invite-code`, json("POST"));
      setFreshTeam(result.team);
      onUpdated(result.team);
      setCopied(false);
      notify("새 초대 코드가 발급됐습니다. 이전 코드는 더 이상 사용할 수 없습니다.");
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "초대 코드를 발급하지 못했습니다.");
    } finally { setBusy(false); }
  }

  async function decideRequest(requestId: string, decision: "approve" | "reject") {
    if (busyAction) return;
    setBusyAction(requestId);
    try {
      await api(`/teams/${team.id}/join-requests/${requestId}/${decision}`, json("POST"));
      setRequests(current => current.filter(request => request.id !== requestId));
      if (decision === "approve") {
        const result = await api<{ members: Member[] }>(`/teams/${team.id}/members`);
        setMembers(result.members);
      }
      notify(decision === "approve" ? "가입 요청을 승인했습니다." : "가입 요청을 거절했습니다.");
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "가입 요청을 처리하지 못했습니다.");
      await refreshRequests();
    } finally { setBusyAction(""); }
  }

  async function changeInvitePermission(member: Member) {
    if (busyAction || team.role !== "OWNER" || member.role === "OWNER") return;
    if (member.canInvite && !window.confirm("초대 권한을 회수할까요? 기존 초대 코드는 무효화되고 새 코드가 발급될 수 있습니다.")) return;
    setBusyAction(member.userId);
    try {
      const result = await api<{ member: Member; team?: Team }>(`/teams/${team.id}/members/${member.userId}/invite-permission`, json("PATCH", { canInvite: !member.canInvite }));
      setMembers(current => current.map(item => item.userId === member.userId ? result.member : item));
      if (result.team) { setFreshTeam(result.team); onUpdated(result.team); setCopied(false); }
      notify(member.canInvite ? `${member.nickname}님의 초대 권한을 회수했습니다.` : `${member.nickname}님에게 초대 권한을 부여했습니다.`);
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "초대 권한을 변경하지 못했습니다.");
    } finally { setBusyAction(""); }
  }

  async function handOver(member: Member) {
    if (busyAction || team.role !== "OWNER" || member.role === "OWNER") return;
    if (!window.confirm(`${member.nickname}님에게 방장을 넘길까요? 넘긴 뒤에는 일반 팀원이 되고, 가입 승인과 팀 삭제는 새 방장만 할 수 있어요.`)) return;
    setBusyAction(`owner:${member.userId}`);
    try {
      const result = await api<{ team: Team; members: Member[] }>(`/teams/${team.id}/members/${member.userId}/owner`, json("POST"));
      setMembers(result.members);
      setRequests([]);
      setFreshTeam(result.team); onUpdated(result.team); setCopied(false);
      notify(`${member.nickname}님이 새 방장이 됐습니다.`);
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "방장을 넘기지 못했습니다.");
    } finally { setBusyAction(""); }
  }

  async function leaveOrDelete() {
    const owner = team.role === "OWNER";
    if (!window.confirm(owner ? `‘${team.name}’ 팀과 모든 일정·사진·댓글을 영구 삭제할까요?` : `‘${team.name}’ 팀에서 탈퇴할까요?`)) return;
    setBusy(true);
    try {
      await api(`/teams/${team.id}${owner ? "" : "/leave"}`, json(owner ? "DELETE" : "POST"));
      await onRemoved();
      notify(owner ? "팀을 삭제했습니다." : "팀에서 탈퇴했습니다.");
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : owner ? "팀을 삭제하지 못했습니다." : "팀에서 탈퇴하지 못했습니다.");
    } finally { setBusy(false); }
  }

  const canSeeInvite = freshTeam?.role === "OWNER" || freshTeam?.canInvite === true;

  return <div className="page-content">
    <div className="page-heading"><div><span className="eyebrow">TEAM SETTINGS</span><h1>팀 관리</h1><p>팀원, 가입 요청과 초대 권한을 관리하세요.</p></div><Pill>{team.role === "OWNER" ? "내가 만든 팀" : "참여 중인 팀"}</Pill></div>
    <div className="team-info-card"><div className="team-large-avatar">{initials(team.name)}</div><div><span className="eyebrow">CURRENT TEAM</span><h2>{team.name}</h2><p><UsersRound size={16} /> 함께하는 팀원 {members.length}명</p></div><div className="team-info-actions"><span className="team-role">{team.role === "OWNER" ? <Crown size={15} /> : <ShieldCheck size={15} />}{team.role}</span><button type="button" className={`secondary-button default-team-button${team.isDefault ? " active" : ""}`} disabled={defaultBusy} aria-pressed={Boolean(team.isDefault)} onClick={async () => { setDefaultBusy(true); try { await onDefaultTeam(team.isDefault ? null : team.id); } finally { setDefaultBusy(false); } }}><Star size={15} fill={team.isDefault ? "currentColor" : "none"} />{team.isDefault ? "기본 팀" : "기본 팀으로 지정"}</button></div></div>
    <div className="team-two-col">
      <section className="surface-card"><div className="section-head"><div><span className="eyebrow">MEMBERS</span><h2>팀원 목록</h2></div><Pill>{members.length}명</Pill></div>
        {loading ? <Loading /> : members.length ? <div className="member-list">{members.map(member => <div className="member-row" key={member.userId}>
          <span className="avatar">{initials(member.nickname)}</span>
          <div className="member-details"><strong>{member.nickname}{member.userId === user.id && <span className="member-me">나</span>}</strong><small>{member.role === "OWNER" ? "방장" : member.canInvite ? "초대 권한이 있는 팀원" : "팀원"}</small></div>
          {member.role === "OWNER" ? <Pill tone="peach">방장</Pill> : team.role === "OWNER" ? <div className="member-actions"><button type="button" className={`secondary-button member-invite-button${member.canInvite ? " member-invite-active" : ""}`} onClick={() => changeInvitePermission(member)} disabled={Boolean(busyAction)} aria-label={`${member.nickname}님 초대 권한 ${member.canInvite ? "회수" : "부여"}`}>{busyAction === member.userId ? "처리 중..." : member.canInvite ? "권한 회수" : "초대 권한 주기"}</button><button type="button" className="icon-button outlined member-owner-button" onClick={() => handOver(member)} disabled={Boolean(busyAction)} aria-label={`${member.nickname}님에게 방장 넘기기`} title="방장 넘기기">{busyAction === `owner:${member.userId}` ? <RefreshCw size={15} /> : <Crown size={15} />}</button></div> : member.canInvite ? <Pill>초대 가능</Pill> : null}
        </div>)}</div> : <Empty icon={<UsersRound size={26} />} title="팀원이 없어요" text="초대 코드를 공유하면 방장에게 가입 요청이 도착합니다." />}
      </section>
      <div className="team-side-stack">
        {team.role === "OWNER" && <section className="surface-card join-requests-card"><div className="section-head"><div><span className="eyebrow">JOIN REQUESTS</span><h2>가입 요청</h2></div><button type="button" className="icon-button outlined" onClick={refreshRequests} disabled={requestLoading} aria-label="가입 요청 새로고침"><RefreshCw size={16} /></button></div>
          {requestLoading ? <Loading /> : requests.length ? <div className="join-requests-list">{requests.map(request => <div className="join-request-row" key={request.id}><span className="avatar">{initials(request.nickname)}</span><div><strong>{request.nickname}</strong><small><Clock3 size={12} /> 승인 대기</small></div><div className="join-request-actions"><button type="button" className="secondary-button" onClick={() => decideRequest(request.id, "reject")} disabled={Boolean(busyAction)}><X size={14} /> 거절</button><button type="button" className="primary-button" onClick={() => decideRequest(request.id, "approve")} disabled={Boolean(busyAction)}><Check size={14} /> 승인</button></div></div>)}</div> : <p className="team-card-note">대기 중인 가입 요청이 없습니다.</p>}
          {requestError && <p className="form-error" role="alert">{requestError}</p>}
        </section>}
        <section className="surface-card invite-card"><div className="section-head"><div><span className="eyebrow">INVITE YOUR TEAM</span><h2>초대 코드</h2></div><span className="invite-symbol"><Hash size={21} /></span></div>
          {!freshTeam ? <Loading /> : canSeeInvite ? <>
            <p>코드를 받은 사람은 가입 요청을 보낼 수 있습니다. 방장이 승인해야 팀에 참여합니다.</p>
            {freshTeam.inviteCode ? <div className="code-box"><strong>{freshTeam.inviteCode}</strong><button type="button" className="secondary-button" onClick={copyCode}>{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? "복사됨" : "코드 복사"}</button></div> : <p className="team-card-note">현재 사용할 수 있는 초대 코드가 없습니다. 방장이 새 코드를 발급해야 가입 요청을 받을 수 있습니다.</p>}
            {freshTeam.inviteCode && <button type="button" className="secondary-button invite-link-button" onClick={onInvite}><Share2 size={16} /> 초대 링크 복사·공유</button>}
            {team.role === "OWNER" && <div className="invite-rotate"><p>{freshTeam.inviteCode ? "새로 발급하면 이전 코드는 즉시 무효화됩니다." : "이전 초대 코드는 사용할 수 없습니다."}</p><button type="button" className="secondary-button" disabled={busy} onClick={rotateCode}><RefreshCw size={15} />{busy ? "발급 중..." : "새 코드 발급"}</button></div>}
          </> : <p className="team-card-note">초대 권한이 있는 팀원만 코드를 확인하고 공유할 수 있습니다. 권한은 방장에게 요청하세요.</p>}
        </section>
        <section className="surface-card usage-card"><div className="section-head"><div><span className="eyebrow">STORAGE</span><h2>우리 팀 사용량</h2></div><span className="invite-symbol"><HardDrive size={20} /></span></div>
          {!usage ? <Loading /> : <>
            <div className="usage-total"><strong>{formatBytes(usage.bytes)}</strong><span>사진 {usage.photoCount.toLocaleString("ko-KR")}장</span></div>
            {usage.members.length > 0 ? <ul className="usage-list">{usage.members.map(member => <li key={member.userId}>
              <span className="usage-name">{member.nickname}{!member.isMember && <small> (탈퇴)</small>}</span>
              <span className="usage-bar" aria-hidden="true"><i style={{ width: `${usage.bytes ? Math.max(2, Math.round(member.bytes / usage.bytes * 100)) : 0}%` }} /></span>
              <span className="usage-value">{formatBytes(member.bytes)} · {member.photoCount}장</span>
            </li>)}</ul> : <p className="team-card-note">아직 올린 사진이 없어요.</p>}
            <p className="team-card-note">올린 사진 원본 기준이에요. 미리보기용 작은 이미지는 포함하지 않아요.</p>
          </>}
        </section>
        <section className="surface-card danger-card"><div className="section-head"><div><span className="eyebrow">TEAM ACCOUNT</span><h2>{team.role === "OWNER" ? "팀 삭제" : "팀 탈퇴"}</h2></div></div><p>{team.role === "OWNER" ? "팀을 삭제하면 일정, 사진, 댓글도 함께 삭제됩니다. 이 작업은 되돌릴 수 없어요. 팀을 남기고 떠나려면 팀원 목록의 왕관 버튼으로 방장을 먼저 넘겨주세요." : "탈퇴하면 이 팀의 일정, 사진, 댓글에 더 이상 접근할 수 없습니다."}</p><button type="button" className="danger-button" disabled={busy} onClick={leaveOrDelete}>{team.role === "OWNER" ? <Trash2 size={16} /> : <DoorOpen size={16} />}{busy ? "처리 중..." : team.role === "OWNER" ? "팀 삭제하기" : "팀에서 탈퇴하기"}</button></section>
      </div>
    </div>
  </div>;
}

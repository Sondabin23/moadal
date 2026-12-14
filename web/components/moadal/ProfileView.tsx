"use client";

import { useState, type FormEvent } from "react";
import { ArrowRight, Check, Crown, LockKeyhole, LogOut, Mail, Pencil, ShieldCheck, Star, Trash2, UserRound, UsersRound } from "lucide-react";
import { api, initials, json } from "@/lib/client/api";
import type { Team, User } from "./types";
import { Modal, Pill } from "./ui";
import RecoveryCodesCard from "./RecoveryCodesCard";

export default function ProfileView({ user, teams, onUser, onTeamUpdated, onPasswordChanged, onAccountDeleted, onDefaultTeam, logout, chooseTeam, notify }: { user: User; teams: Team[]; onUser: (user: User) => void; onTeamUpdated: (team: Team) => void; onPasswordChanged: () => void; onAccountDeleted: () => void; onDefaultTeam: (teamId: string | null) => Promise<void>; logout: () => void; chooseTeam: (id: string) => void; notify: (message: string) => void }) {
  const [nickname, setNickname] = useState(user.nickname);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [teamNickname, setTeamNickname] = useState("");
  const [teamNicknameBusy, setTeamNicknameBusy] = useState(false);
  const [teamNicknameError, setTeamNicknameError] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [deletionOpen, setDeletionOpen] = useState(false);
  const [deletionConfirmation, setDeletionConfirmation] = useState("");
  const [deletionPassword, setDeletionPassword] = useState("");
  const [deletionBusy, setDeletionBusy] = useState(false);
  const [deletionError, setDeletionError] = useState("");
  const [defaultBusy, setDefaultBusy] = useState(false);
  const ownedTeams = teams.filter(team => team.role === "OWNER");
  async function toggleDefault(team: Team) {
    if (defaultBusy) return;
    setDefaultBusy(true);
    try { await onDefaultTeam(team.isDefault ? null : team.id); }
    finally { setDefaultBusy(false); }
  }
  async function save(event: FormEvent) {
    event.preventDefault(); setError(""); setBusy(true);
    try { const result = await api<{ user: User }>("/users/me", json("PATCH", { nickname: nickname.trim() })); onUser(result.user); setEditing(false); notify("닉네임을 변경했습니다."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "닉네임을 변경하지 못했습니다."); }
    finally { setBusy(false); }
  }
  function editTeamNickname(team: Team) {
    setEditingTeamId(team.id);
    setTeamNickname(team.teamNickname ?? "");
    setTeamNicknameError("");
  }
  async function updateTeamNickname(team: Team, nickname: string | null) {
    setTeamNicknameBusy(true); setTeamNicknameError("");
    try {
      const result = await api<{ team: Team }>(`/teams/${team.id}/my-nickname`, json("PATCH", { nickname }));
      onTeamUpdated(result.team);
      setEditingTeamId(null);
      notify(nickname === null ? "기본 닉네임을 다시 사용합니다." : "팀 닉네임을 변경했습니다.");
    } catch (cause) {
      setTeamNicknameError(cause instanceof Error ? cause.message : "팀 닉네임을 변경하지 못했습니다.");
    } finally { setTeamNicknameBusy(false); }
  }
  async function saveTeamNickname(event: FormEvent, team: Team) {
    event.preventDefault();
    const next = teamNickname.trim();
    if (!next) { setTeamNicknameError("팀 닉네임은 1~30자로 입력해주세요."); return; }
    await updateTeamNickname(team, next);
  }
  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError("");
    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordError("모든 비밀번호 항목을 입력해 주세요.");
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      setPasswordError("새 비밀번호는 8~128자로 입력해 주세요.");
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError("현재 비밀번호와 다른 새 비밀번호를 입력해 주세요.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("새 비밀번호가 확인 입력과 일치하지 않습니다.");
      return;
    }

    setPasswordBusy(true);
    try {
      await api("/users/me/password", json("POST", { currentPassword, newPassword }));
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      onPasswordChanged();
    } catch (cause) {
      setPasswordError(cause instanceof Error ? cause.message : "비밀번호를 변경하지 못했습니다. 다시 시도해 주세요.");
      setCurrentPassword("");
    } finally {
      setPasswordBusy(false);
    }
  }
  function closeDeletion() {
    if (deletionBusy) return;
    setDeletionOpen(false);
    setDeletionConfirmation("");
    setDeletionPassword("");
    setDeletionError("");
  }
  async function submitDeletion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDeletionError("");
    if (deletionConfirmation !== "회원탈퇴" || (user.hasPassword && !deletionPassword)) {
      setDeletionError("확인 문구와 현재 비밀번호를 입력해 주세요.");
      return;
    }
    setDeletionBusy(true);
    try {
      await api("/users/me", json("DELETE", {
        confirmation: deletionConfirmation,
        ...(user.hasPassword ? { password: deletionPassword } : {}),
      }));
      onAccountDeleted();
    } catch (cause) {
      setDeletionError(cause instanceof Error ? cause.message : "회원탈퇴를 완료하지 못했습니다. 다시 시도해 주세요.");
      setDeletionPassword("");
    } finally {
      setDeletionBusy(false);
    }
  }
  return <div className="page-content"><div className="page-heading"><div><span className="eyebrow">MY PAGE</span><h1>마이페이지</h1><p>내 정보와 함께하고 있는 팀을 확인하세요.</p></div></div>
    <div className="profile-hero"><div className="profile-avatar">{initials(user.nickname)}</div><div><span className="eyebrow">MY PROFILE</span><h2>{user.nickname}</h2><p>{user.isAdmin ? "모아달 관리자 계정" : "모아달 멤버"}</p></div><Pill>{teams.length}개 팀 참여 중</Pill></div>
    <div className="profile-grid"><section className="surface-card"><div className="section-head"><div><span className="eyebrow">ACCOUNT</span><h2>기본 정보</h2></div></div><div className="info-row"><span className="info-icon">{user.email ? <Mail size={18} /> : <UserRound size={18} />}</span><div><small>{user.email ? "이메일" : user.username ? "로그인 아이디" : "가입 방법"}</small><strong>{user.email || user.username || "간편가입 계정"}</strong></div></div><div className="info-row"><span className="info-icon"><UserRound size={18} /></span><div><small>닉네임</small><strong>{user.nickname}</strong></div><button className="text-link" onClick={() => setEditing(!editing)}><Pencil size={15} /> 변경</button></div>{editing && <form className="nickname-form" onSubmit={save}><label className="field-label">새 닉네임<input required maxLength={30} value={nickname} onChange={e => setNickname(e.target.value)} /></label>{error && <p className="form-error" role="alert">{error}</p>}<div><button className="secondary-button" type="button" onClick={() => { setEditing(false); setNickname(user.nickname); }}>취소</button><button className="primary-button" disabled={busy}><Check size={16} /> 저장</button></div></form>}</section>
      <section className="surface-card"><div className="section-head"><div><span className="eyebrow">MY TEAMS</span><h2>참여 중인 팀</h2></div><Pill>{teams.length}개</Pill></div>{teams.length > 0 && <p className="default-team-hint"><Star size={13} /> 별을 누르면 로그인했을 때 그 팀이 먼저 열려요.</p>}{teams.length ? <div className="profile-team-list">{teams.map(team => <div className="profile-team-item" key={team.id}>
        <div className="profile-team-row"><button type="button" className="profile-team-open" onClick={() => chooseTeam(team.id)}><span className="team-menu-avatar">{initials(team.name)}</span><span><strong>{team.name}</strong><small>{team.role === "OWNER" ? <Crown size={13} /> : <ShieldCheck size={13} />}{team.role} · {team.teamNickname ?? user.nickname}</small></span><ArrowRight size={17} /></button><button type="button" className={`icon-button default-team-star${team.isDefault ? " active" : ""}`} disabled={defaultBusy} onClick={() => void toggleDefault(team)} aria-pressed={Boolean(team.isDefault)} aria-label={team.isDefault ? `${team.name} 기본 팀 해제` : `${team.name}을 기본 팀으로 지정`} title={team.isDefault ? "기본 팀 해제" : "로그인하면 이 팀부터 열기"}><Star size={16} fill={team.isDefault ? "currentColor" : "none"} /></button><button type="button" className="text-link team-nickname-edit" onClick={() => editTeamNickname(team)} aria-label={`${team.name} 팀 닉네임 변경`}><Pencil size={14} /> 닉네임</button></div>
        {editingTeamId === team.id && <form className="nickname-form team-nickname-form" onSubmit={event => saveTeamNickname(event, team)}><label className="field-label">{team.name}에서 사용할 닉네임<input required maxLength={30} value={teamNickname} onChange={event => setTeamNickname(event.target.value)} placeholder={user.nickname} /></label><p>이 팀의 팀원 목록, 일정, 사진, 댓글에 표시됩니다.</p>{teamNicknameError && <p className="form-error" role="alert">{teamNicknameError}</p>}<div><button type="button" className="secondary-button" onClick={() => setEditingTeamId(null)}>취소</button>{team.teamNickname && <button type="button" className="secondary-button" disabled={teamNicknameBusy} onClick={() => updateTeamNickname(team, null)}>기본 닉네임 사용</button>}<button className="primary-button" disabled={teamNicknameBusy}><Check size={16} />{teamNicknameBusy ? "저장 중..." : "저장"}</button></div></form>}
      </div>)}</div> : <div className="profile-empty"><UsersRound size={24} /><p>아직 참여한 팀이 없습니다.</p></div>}</section></div>
    {user.passwordChangeRequired && <p className="profile-deletion-warning password-change-required" role="alert">관리자가 발급한 임시 비밀번호로 로그인했어요. 아래에서 새 비밀번호로 바꿔주세요.</p>}
    <section className="surface-card profile-password-card">
      <div className="section-head"><div><span className="eyebrow">SECURITY</span><h2>비밀번호 변경</h2></div><span className="info-icon"><LockKeyhole size={18} /></span></div>
      {user.hasPassword ? <>
        <p className="profile-password-description">현재 비밀번호를 확인한 뒤 새 비밀번호로 변경합니다. 변경하면 모든 기기에서 로그아웃됩니다.</p>
        <form className="profile-password-form" onSubmit={changePassword} noValidate>
          <label className="field-label">현재 비밀번호<input type="password" autoComplete="current-password" value={currentPassword} onChange={event => { setCurrentPassword(event.target.value); setPasswordError(""); }} disabled={passwordBusy} maxLength={128} /></label>
          <label className="field-label">새 비밀번호<input type="password" autoComplete="new-password" value={newPassword} onChange={event => { setNewPassword(event.target.value); setPasswordError(""); }} disabled={passwordBusy} maxLength={128} /></label>
          <label className="field-label">새 비밀번호 확인<input type="password" autoComplete="new-password" value={confirmPassword} onChange={event => { setConfirmPassword(event.target.value); setPasswordError(""); }} disabled={passwordBusy} maxLength={128} /></label>
          <p className="profile-password-hint">8~128자로 입력하고, 현재 비밀번호와 다르게 설정해 주세요.</p>
          {passwordError && <p className="form-error" role="alert">{passwordError}</p>}
          <button className="primary-button" type="submit" disabled={passwordBusy}>{passwordBusy ? "변경 중..." : "비밀번호 변경"}</button>
        </form>
      </> : <p className="profile-password-description">간편가입 계정은 연결한 서비스에서 비밀번호를 관리합니다.</p>}
    </section>
    <RecoveryCodesCard user={user} notify={notify} />
    <section className="surface-card profile-deletion-card">
      <div className="section-head"><div><span className="eyebrow">ACCOUNT</span><h2>회원탈퇴</h2></div><span className="profile-deletion-icon"><Trash2 size={18} /></span></div>
      <p>탈퇴하면 계정과 로그인 정보가 삭제되고 모든 기기에서 로그아웃됩니다. 내가 작성한 일정·사진·댓글도 팀에서 삭제됩니다. 내가 올린 사진에 다른 팀원이 남긴 댓글도 함께 삭제됩니다. 삭제한 내용은 복구할 수 없습니다.</p>
      {ownedTeams.length > 0 && <p className="profile-deletion-warning">먼저 팀 관리에서 내가 소유한 팀을 삭제해 주세요: {ownedTeams.map(team => team.name).join(", ")}</p>}
      {user.isAdmin && <p className="profile-deletion-warning">관리자 계정은 이 화면에서 탈퇴할 수 없습니다.</p>}
      {!user.hasPassword && !user.isAdmin && !ownedTeams.length && <p className="profile-deletion-hint">간편가입 계정은 로그인 후 10분 이내에 탈퇴할 수 있습니다.</p>}
      <button type="button" className="danger-button" disabled={user.isAdmin || ownedTeams.length > 0} onClick={() => setDeletionOpen(true)}><Trash2 size={16} /> 회원탈퇴</button>
    </section>
    <button className="profile-logout" onClick={logout}><LogOut size={18} /> 로그아웃</button>
    {deletionOpen && <Modal title="회원탈퇴 확인" onClose={closeDeletion}>
      <form className="modal-form profile-deletion-form" onSubmit={submitDeletion}>
        <p>탈퇴하면 계정과 내가 작성한 일정·사진·댓글이 영구 삭제됩니다. 계속하려면 아래에 <strong>회원탈퇴</strong>를 입력해 주세요.</p>
        <label className="field-label">확인 문구<input value={deletionConfirmation} onChange={event => { setDeletionConfirmation(event.target.value); setDeletionError(""); }} autoComplete="off" maxLength={4} disabled={deletionBusy} placeholder="회원탈퇴" /></label>
        {user.hasPassword && <label className="field-label">현재 비밀번호<input type="password" autoComplete="current-password" value={deletionPassword} onChange={event => { setDeletionPassword(event.target.value); setDeletionError(""); }} maxLength={128} disabled={deletionBusy} /></label>}
        {deletionError && <p className="form-error" role="alert">{deletionError}</p>}
        <div className="modal-actions"><button type="button" className="secondary-button" disabled={deletionBusy} onClick={closeDeletion}>취소</button><button type="submit" className="danger-button" disabled={deletionBusy || deletionConfirmation !== "회원탈퇴" || (user.hasPassword && !deletionPassword)}>{deletionBusy ? "처리 중..." : "영구 삭제하고 탈퇴"}</button></div>
      </form>
    </Modal>}
  </div>;
}

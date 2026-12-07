"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import { api } from "@/lib/client/api";
import { inviteLink } from "@/lib/client/invite-link";
import type { Team } from "./types";
import { Loading, Modal } from "./ui";

export default function InviteDialog({ team, onClose, onUpdated, notify }: {
  team: Team;
  onClose: () => void;
  onUpdated: (team: Team) => void;
  notify: (message: string) => void;
}) {
  const [freshTeam, setFreshTeam] = useState<Team | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    api<{ team: Team }>(`/teams/${team.id}`).then(result => {
      if (!live) return;
      setFreshTeam(result.team);
      onUpdated(result.team);
    }).catch(cause => { if (live) setError(cause instanceof Error ? cause.message : "초대 정보를 불러오지 못했습니다."); });
    return () => { live = false; };
  }, [team.id, onUpdated]);

  const canInvite = freshTeam?.role === "OWNER" || freshTeam?.canInvite === true;
  const link = canInvite && freshTeam?.inviteCode ? inviteLink(freshTeam.inviteCode) : "";

  async function copyLink() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      notify("팀 초대 링크를 복사했습니다.");
      window.setTimeout(() => setCopied(false), 2500);
    } catch { setError("복사하지 못했습니다. 링크를 길게 눌러 직접 복사해주세요."); }
  }

  async function shareLink() {
    if (!link || !navigator.share) return;
    try { await navigator.share({ title: `${team.name} 팀 초대`, text: "모아달 팀에 가입을 요청해 주세요.", url: link }); }
    catch (cause) { if (cause instanceof Error && cause.name !== "AbortError") setError("공유하지 못했습니다. 링크 복사를 이용해주세요."); }
  }

  return <Modal title="팀 초대하기" onClose={onClose} className="invite-dialog">
    {!freshTeam && !error ? <Loading /> : link ? <div className="invite-dialog-content">
      <p>링크를 받은 사람은 가입 요청을 보낼 수 있어요. 방장이 승인하면 팀에 참여합니다.</p>
      <label className="field-label">{team.name} 초대 링크<input readOnly value={link} onFocus={event => event.currentTarget.select()} /></label>
      <div className="invite-dialog-actions"><button type="button" className="primary-button" onClick={copyLink}>{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? "복사됨" : "링크 복사"}</button>{typeof navigator !== "undefined" && typeof navigator.share === "function" && <button type="button" className="secondary-button" onClick={shareLink}><Share2 size={16} />공유하기</button>}</div>
    </div> : <p className="team-card-note invite-dialog-message">{error || (canInvite ? "사용할 수 있는 초대 코드가 없습니다. 팀 관리에서 방장이 새 코드를 발급할 수 있어요." : "초대 권한이 없습니다. 방장에게 권한을 요청해 주세요.")}</p>}
    {error && link && <p className="form-error" role="alert">{error}</p>}
  </Modal>;
}

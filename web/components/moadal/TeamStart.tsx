"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Check, Clock3, Hash, Plus, RefreshCw, UsersRound } from "lucide-react";
import { api, json } from "@/lib/client/api";
import { clearInviteCodeFromLocation, inviteCodeFromLocation } from "@/lib/client/invite-link";
import type { JoinRequest, Team } from "./types";

type Props = {
  onDone: (team: Team) => Promise<void> | void;
  onRefreshTeams?: () => Promise<void>;
  embedded?: boolean;
};

export default function TeamStart({ onDone, onRefreshTeams, embedded = false }: Props) {
  const [mode, setMode] = useState<"create" | "join">(() => inviteCodeFromLocation() ? "join" : "create");
  const [name, setName] = useState("");
  const [code, setCode] = useState(() => inviteCodeFromLocation() ?? "");
  const [preview, setPreview] = useState<{ name: string; memberCount: number } | null>(null);
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [requestSent, setRequestSent] = useState("");
  const [error, setError] = useState("");
  const [statusError, setStatusError] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const codeInputRef = useRef<HTMLInputElement>(null);

  const loadRequests = useCallback(async () => {
    try {
      const result = await api<{ requests: JoinRequest[] }>("/teams/join-requests/mine");
      setRequests(result.requests);
      setStatusError("");
    } catch (cause) {
      setStatusError(cause instanceof Error ? cause.message : "가입 요청 상태를 불러오지 못했습니다.");
    }
  }, []);

  useEffect(() => {
    let live = true;
    api<{ requests: JoinRequest[] }>("/teams/join-requests/mine")
      .then(result => { if (live) { setRequests(result.requests); setStatusError(""); } })
      .catch(cause => { if (live) setStatusError(cause instanceof Error ? cause.message : "가입 요청 상태를 불러오지 못했습니다."); });
    return () => { live = false; };
  }, []);

  async function create(event: FormEvent) {
    event.preventDefault(); setError(""); setBusy(true);
    try {
      const result = await api<{ team: Team }>("/teams", json("POST", { name: name.trim() }));
      clearInviteCodeFromLocation();
      await onDone(result.team);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "팀을 만들지 못했습니다.");
    } finally { setBusy(false); }
  }

  async function lookup(event: FormEvent) {
    event.preventDefault(); setError(""); setRequestSent(""); setPreview(null); setBusy(true);
    try {
      const result = await api<{ team: { name: string; memberCount: number } }>(`/teams/invite-preview?code=${encodeURIComponent(code.trim().toUpperCase())}`);
      setPreview(result.team);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "유효하지 않은 초대 코드입니다.");
    } finally { setBusy(false); }
  }

  async function requestJoin() {
    setError(""); setBusy(true);
    try {
      const result = await api<{ request: JoinRequest }>("/teams/join", json("POST", { code: code.trim().toUpperCase() }));
      setRequestSent(result.request.teamName || preview?.name || "팀");
      setPreview(null);
      setCode("");
      clearInviteCodeFromLocation();
      await loadRequests();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "가입 요청을 보내지 못했습니다.");
    } finally { setBusy(false); }
  }

  async function refreshStatus() {
    setStatusBusy(true); setStatusError(""); setRequestSent("");
    try {
      await Promise.all([loadRequests(), onRefreshTeams?.()]);
    } catch (cause) {
      setStatusError(cause instanceof Error ? cause.message : "승인 상태를 확인하지 못했습니다.");
    } finally { setStatusBusy(false); }
  }

  function retryJoin() {
    setMode("join"); setCode(""); setPreview(null); setRequestSent(""); setError("");
    window.setTimeout(() => {
      codeInputRef.current?.focus();
      codeInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 0);
  }

  return <div className={`team-start ${embedded ? "team-start-embedded" : ""}`}>
    <div className="team-start-intro">
      <div className="start-icon"><UsersRound size={28} /></div>
      <span className="eyebrow">LET&apos;S GET TOGETHER</span>
      <h1>우리의 공간을 시작해요</h1>
      <p>새 팀을 만들거나 초대 코드로 가입을 요청하세요.</p>
    </div>
    <div className="start-card">
      <div className="start-tabs">
        <button type="button" className={mode === "create" ? "active" : ""} onClick={() => { setMode("create"); setError(""); }}><Plus size={18} /> 새 팀 만들기</button>
        <button type="button" className={mode === "join" ? "active" : ""} onClick={() => { setMode("join"); setError(""); }}><Hash size={18} /> 코드로 가입 요청</button>
      </div>
      {mode === "create" ? <form className="form-stack" onSubmit={create}>
        <div className="start-card-copy"><h2>어떤 팀을 만들어볼까요?</h2><p>프로젝트, 가족, 동아리 등 함께하고 싶은 모임이라면 무엇이든 좋아요.</p></div>
        <label className="field-label">팀 이름<input required maxLength={60} placeholder="예: 우리 가족, JWD 프로젝트팀" value={name} onChange={event => setName(event.target.value)} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button wide-button" disabled={busy}>{busy ? "만드는 중..." : "팀 만들기"}<ArrowRight size={18} /></button>
      </form> : <div>
        <form className="form-stack" onSubmit={lookup}>
          <div className="start-card-copy"><h2>초대 코드를 받으셨나요?</h2><p>팀을 확인한 뒤 가입을 요청할 수 있어요. 방장이 승인하면 참여가 완료됩니다.</p></div>
          <label className="field-label">초대 코드<input ref={codeInputRef} required maxLength={12} placeholder="예: A7M2K9" value={code} onChange={event => { setCode(event.target.value.toUpperCase()); setPreview(null); setRequestSent(""); }} className="invite-input" /></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="secondary-button wide-button" disabled={busy}>팀 확인하기<ArrowRight size={18} /></button>
        </form>
        {preview && <div className="invite-preview"><div><span className="eyebrow">가입 요청할 팀</span><h3>{preview.name}</h3><p><UsersRound size={15} /> 팀원 {preview.memberCount}명</p></div><button type="button" className="primary-button" onClick={requestJoin} disabled={busy}>{busy ? "요청 중..." : "가입 요청 보내기"}<Check size={17} /></button></div>}
        {requestSent && <p className="form-success join-request-success" role="status">‘{requestSent}’ 팀에 가입 요청을 보냈어요. 방장이 승인하면 참여할 수 있습니다.</p>}
      </div>}
    </div>
    {(requests.length > 0 || statusError) && <section className="start-card join-pending-card" aria-label="가입 요청 현황">
      <div className="section-head"><div><span className="eyebrow">JOIN REQUESTS</span><h2>가입 요청 현황</h2></div><button type="button" className="secondary-button small" onClick={refreshStatus} disabled={statusBusy}><RefreshCw size={15} />{statusBusy ? "확인 중..." : "상태 새로고침"}</button></div>
      {requests.map(request => <div className={`join-pending-row${request.status === "REJECTED" ? " join-rejected-row" : ""}`} key={request.id}><span className="join-pending-icon">{request.status === "REJECTED" ? <Hash size={18} /> : <Clock3 size={18} />}</span><div><strong>{request.teamName}</strong><small>{request.status === "REJECTED" ? "방장이 요청을 거절했습니다. 유효한 초대 코드로 다시 요청할 수 있어요." : "방장 승인 대기 중"}</small>{request.status === "REJECTED" && <button type="button" className="text-link join-retry-link" onClick={retryJoin}>새 코드로 다시 요청하기</button>}</div><span className={`pill ${request.status === "REJECTED" ? "pill-gray" : "pill-peach"}`}>{request.status === "REJECTED" ? "거절됨" : "대기 중"}</span></div>)}
      {statusError && <p className="form-error" role="alert">{statusError}</p>}
    </section>}
  </div>;
}

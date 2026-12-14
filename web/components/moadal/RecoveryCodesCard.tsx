"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Copy, Download, KeyRound, RefreshCw } from "lucide-react";
import { api, json } from "@/lib/client/api";
import { saveBlob } from "@/lib/client/zip";
import type { User } from "./types";
import { Modal, Pill } from "./ui";

type Status = { available: boolean; total: number; remaining: number };

/** Shows how many recovery codes are left and issues a new set after a password check. */
export default function RecoveryCodesCard({ user, notify }: { user: User; notify: (message: string) => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);

  useEffect(() => {
    if (!user.hasPassword) return;
    let live = true;
    api<Status>("/users/me/recovery-codes")
      .then(result => { if (live) setStatus(result); })
      .catch(() => { if (live) setStatus(null); });
    return () => { live = false; };
  }, [user.hasPassword]);

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(""); setBusy(true);
    try {
      const result = await api<{ codes: string[] }>("/users/me/recovery-codes", json("POST", { password }));
      setCodes(result.codes);
      setStatus({ available: true, total: result.codes.length, remaining: result.codes.length });
      setFormOpen(false); setPassword("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "복구 코드를 만들지 못했습니다.");
      setPassword("");
    } finally { setBusy(false); }
  }

  const codeText = codes ? [
    "모아달 복구 코드",
    `계정: ${user.username || user.email || user.nickname}`,
    `만든 날: ${new Date().toLocaleString("ko-KR")}`,
    "",
    "로그인 화면의 '비밀번호를 잊으셨나요?'에서 코드 하나로 새 비밀번호를 설정할 수 있어요.",
    "각 코드는 한 번만 쓸 수 있고, 새 코드를 만들면 이 코드들은 모두 사용할 수 없게 돼요.",
    "",
    ...codes.map((code, index) => `${String(index + 1).padStart(2, " ")}. ${code}`),
    "",
  ].join("\n") : "";

  async function copyCodes() {
    try { await navigator.clipboard.writeText(codeText); notify("복구 코드를 복사했습니다. 안전한 곳에 보관해주세요."); }
    catch { notify("복사하지 못했습니다. 코드를 직접 적어 두거나 파일로 저장해주세요."); }
  }

  if (!user.hasPassword) return null;
  const low = status !== null && status.total > 0 && status.remaining <= 3;
  return <section className="surface-card recovery-card">
    <div className="section-head"><div><span className="eyebrow">ACCOUNT RECOVERY</span><h2>복구 코드</h2></div><span className="info-icon"><KeyRound size={18} /></span></div>
    <p className="profile-password-description">비밀번호를 잊었을 때 로그인 화면에서 복구 코드 하나로 새 비밀번호를 설정할 수 있어요. 코드는 만들 때 한 번만 보여드려요.</p>
    <div className="recovery-status">{status === null ? <Pill tone="gray">확인 중</Pill> : status.total === 0 ? <Pill tone="peach">아직 만든 코드가 없어요</Pill> : <Pill tone={low ? "peach" : "mint"}>남은 코드 {status.remaining} / {status.total}개</Pill>}
      {low && <span className="recovery-warning">남은 코드가 적어요. 새 코드를 만들어 두세요.</span>}</div>
    {formOpen ? <form className="profile-password-form recovery-form" onSubmit={generate}>
      <label className="field-label">현재 비밀번호<input type="password" autoComplete="current-password" required maxLength={128} value={password} onChange={event => { setPassword(event.target.value); setError(""); }} disabled={busy} /></label>
      {status !== null && status.total > 0 && <p className="profile-password-hint">새 코드를 만들면 지금까지의 코드는 모두 사용할 수 없게 돼요.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="recovery-form-actions"><button type="button" className="secondary-button" disabled={busy} onClick={() => { setFormOpen(false); setPassword(""); setError(""); }}>취소</button><button className="primary-button" type="submit" disabled={busy || !password}>{busy ? "만드는 중..." : "복구 코드 만들기"}</button></div>
    </form> : <button type="button" className={status?.total ? "secondary-button" : "primary-button"} onClick={() => setFormOpen(true)}><RefreshCw size={15} /> {status?.total ? "새 복구 코드 만들기" : "복구 코드 만들기"}</button>}
    {codes && <Modal title="복구 코드를 보관해주세요" onClose={() => setCodes(null)}>
      <div className="modal-form recovery-codes-modal">
        <p>이 창을 닫으면 코드를 다시 볼 수 없어요. 복사하거나 파일로 저장해 안전한 곳에 보관해주세요.</p>
        <ol className="recovery-code-list">{codes.map(code => <li key={code}><code>{code}</code></li>)}</ol>
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={copyCodes}><Copy size={15} /> 복사</button><button type="button" className="secondary-button" onClick={() => saveBlob(new Blob([codeText], { type: "text/plain;charset=utf-8" }), "moadal-recovery-codes.txt")}><Download size={15} /> 파일로 저장</button><button type="button" className="primary-button" onClick={() => setCodes(null)}>보관했어요</button></div>
      </div>
    </Modal>}
  </section>;
}

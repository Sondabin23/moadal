"use client";

import { useState, type FormEvent } from "react";
import { KeyRound } from "lucide-react";
import { api, json } from "@/lib/client/api";
import { Modal } from "./ui";

/** Login-screen reset with a one-time recovery code saved earlier from My page. */
export default function PasswordReset({ initialId = "", onClose, onDone }: { initialId?: string; onClose: () => void; onDone: (message: string) => void }) {
  const [username, setUsername] = useState(initialId.includes("@") ? initialId : initialId.trim());
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password.length < 8 || password.length > 128) { setError("새 비밀번호는 8~128자로 입력해주세요."); return; }
    if (password !== confirm) { setError("새 비밀번호가 서로 다릅니다."); return; }
    setBusy(true);
    try {
      await api("/auth/recover", json("POST", { username: username.trim(), code: code.trim(), newPassword: password }));
      onDone("비밀번호를 새로 설정했어요. 사용한 복구 코드는 다시 쓸 수 없어요. 새 비밀번호로 로그인해주세요.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "비밀번호를 재설정하지 못했습니다.");
      setPassword(""); setConfirm("");
    } finally { setBusy(false); }
  }

  return <Modal title="비밀번호 찾기" onClose={() => { if (!busy) onClose(); }}>
    <form className="modal-form recovery-reset-form" onSubmit={submit}>
      <p className="recovery-reset-intro"><KeyRound size={16} /> 마이페이지에서 만들어 둔 <strong>복구 코드</strong> 하나로 새 비밀번호를 설정해요. 사용한 코드는 다시 쓸 수 없어요.</p>
      <label className="field-label">아이디 또는 이메일<input autoComplete="username" required maxLength={254} value={username} onChange={event => setUsername(event.target.value)} /></label>
      <label className="field-label">복구 코드<input autoComplete="one-time-code" required maxLength={40} placeholder="XXXX-XXXX-XXXX" value={code} onChange={event => setCode(event.target.value.toUpperCase())} spellCheck={false} /></label>
      <label className="field-label">새 비밀번호<input type="password" autoComplete="new-password" required minLength={8} maxLength={128} placeholder="8자 이상 입력하세요" value={password} onChange={event => setPassword(event.target.value)} /></label>
      <label className="field-label">새 비밀번호 확인<input type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={confirm} onChange={event => setConfirm(event.target.value)} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <p className="field-hint">복구 코드가 없다면 관리자에게 본인 확인을 요청해 임시 비밀번호를 받을 수 있어요.</p>
      <div className="modal-actions"><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>취소</button><button className="primary-button" type="submit" disabled={busy || !username.trim() || !code.trim()}>{busy ? "확인 중..." : "새 비밀번호 저장"}</button></div>
    </form>
  </Modal>;
}

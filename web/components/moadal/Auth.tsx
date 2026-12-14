"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, CalendarDays, Camera, Check, Eye, EyeOff, LockKeyhole, Mail, MessageCircle, ShieldCheck, Smartphone, UsersRound } from "lucide-react";
import { ApiError, api, json } from "@/lib/client/api";
import type { User } from "./types";
import { Modal } from "./ui";
import PasswordReset from "./PasswordReset";

type VerificationMethod = "email" | "sms" | "pass";
type SignupMethod = "password" | VerificationMethod;
type VerificationOptions = Record<VerificationMethod, boolean>;
type OAuthOptions = { google: boolean; kakao: boolean };
type AuthMode = "login" | "signup" | "pending" | "email-confirm" | "sms" | "pass";
type VerificationResult = { verified: boolean; method: VerificationMethod; email: string };
type VerificationProgress = { method: VerificationMethod | null; identifier?: string };
type PortOneResult = { code?: string; message?: string; identityVerificationId?: string };
type PortOneSdk = { requestIdentityVerification: (request: {
  storeId: string; channelKey: string; identityVerificationId: string; redirectUrl: string;
  bypass: { inicisUnified: { flgFixedUser: "N"; directAgency: "PASS" } };
}) => Promise<PortOneResult> };

async function loadPortOne(): Promise<PortOneSdk> {
  const sdkWindow = window as Window & { PortOne?: PortOneSdk };
  if (sdkWindow.PortOne) return sdkWindow.PortOne;
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.portone.io/v2/browser-sdk.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("PASS 인증 창을 불러오지 못했습니다. 다시 시도해주세요."));
    document.head.appendChild(script);
  });
  if (!sdkWindow.PortOne) throw new Error("PASS 인증 창을 불러오지 못했습니다. 다시 시도해주세요.");
  return sdkWindow.PortOne;
}

const verificationChoices = [
  { id: "password", title: "아이디로 가입", description: "아이디와 비밀번호만으로 바로 가입해요.", unavailable: "", icon: LockKeyhole },
  { id: "email", title: "이메일 인증", description: "메일로 받은 링크를 눌러 가입을 완료해요.", unavailable: "인증 메일 서비스가 연결되면 이용할 수 있어요.", icon: Mail },
  { id: "sms", title: "문자 인증", description: "휴대전화로 받은 인증번호를 입력해 가입해요.", unavailable: "문자 발송 서비스가 연결되면 이용할 수 있어요.", icon: Smartphone },
  { id: "pass", title: "PASS 본인확인", description: "PASS에서 실명 본인확인을 마치고 가입해요.", unavailable: "PASS 본인확인 계약과 연동 후 이용할 수 있어요.", icon: ShieldCheck },
] as const;

export default function Auth({ onAuthenticated, initialSuccess = "" }: { onAuthenticated: (user: User) => void; initialSuccess?: string }) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [loginId, setLoginId] = useState("");
  const [nickname, setNickname] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [verificationToken, setVerificationToken] = useState("");
  const [phone, setPhone] = useState("");
  const [smsCode, setSmsCode] = useState("");
  const [smsSent, setSmsSent] = useState(false);
  const [visible, setVisible] = useState(false);
  const [verificationMethod, setVerificationMethod] = useState<SignupMethod>("password");
  const [options, setOptions] = useState<VerificationOptions | null>(null);
  const [optionsError, setOptionsError] = useState(false);
  const [oauthOptions, setOauthOptions] = useState<OAuthOptions | null>(null);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(initialSuccess);
  const [lockoutUntil, setLockoutUntil] = useState<number | null>(null);
  const [lockoutOpen, setLockoutOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const verificationStarted = useRef(false);

  useEffect(() => {
    if (lockoutUntil === null) return;
    const interval = window.setInterval(() => {
      const now = Date.now();
      setClockNow(now);
      if (now >= lockoutUntil) {
        setLockoutUntil(null);
        setLockoutOpen(false);
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [lockoutUntil]);

  const remainingLockoutSeconds = lockoutUntil === null ? 0 : Math.max(0, Math.ceil((lockoutUntil - clockNow) / 1000));

  useEffect(() => {
    let live = true;
    api<VerificationOptions>("/auth/verification-options")
      .then(result => {
        if (!live) return;
        setOptions(result);
      })
      .catch(() => { if (live) setOptionsError(true); });
    api<OAuthOptions>("/auth/oauth/options")
      .then(result => { if (live) setOauthOptions(result); })
      .catch(() => { if (live) setOauthOptions({ google: false, kakao: false }); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (verificationStarted.current) return;
    const url = new URL(window.location.href);
    const token = new URLSearchParams(url.hash.slice(1)).get("verify-email");
    const oauthStatus = new URLSearchParams(url.hash.slice(1)).get("oauth");
    verificationStarted.current = true;
    if (oauthStatus === "error") {
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
      queueMicrotask(() => setError("간편가입 또는 로그인을 완료하지 못했어요. 다시 시도해주세요."));
    } else if (oauthStatus === "cancelled") {
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
      queueMicrotask(() => setSuccess("간편가입을 취소했어요."));
    }
    if (token) {
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
      queueMicrotask(() => { setVerificationToken(token); setMode("email-confirm"); setError(""); });
      return;
    }
    const passId = url.searchParams.get("identityVerificationId");
    const passError = url.searchParams.get("code");
    if (passId || passError) {
      for (const key of ["identityVerificationId", "code", "message", "pgCode", "pgMessage"]) url.searchParams.delete(key);
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
      queueMicrotask(() => setVerifying(true));
      api<VerificationProgress>("/auth/verification-progress")
        .then(async progress => {
          if (progress.method !== "pass") throw new Error("PASS 인증 세션이 만료됐습니다. 아이디와 비밀번호로 다시 로그인해 인증을 이어주세요.");
          setMode("pass"); setUsername(progress.identifier || ""); setLoginId(progress.identifier || "");
          if (passError || !passId) throw new Error("PASS 본인확인이 완료되지 않았습니다. 다시 시도해주세요.");
          await api("/auth/complete-pass", json("POST", { identityVerificationId: passId }));
          setMode("login"); setSuccess("PASS 본인확인이 완료됐어요. 이제 로그인해주세요.");
        })
        .catch(cause => setError(cause instanceof Error ? cause.message : "PASS 인증을 확인하지 못했어요."))
        .finally(() => setVerifying(false));
      return;
    }
    api<VerificationProgress>("/auth/verification-progress")
      .then(progress => { if (progress.method === "sms" || progress.method === "pass") {
        setMode(progress.method); setUsername(progress.identifier || ""); setLoginId(progress.identifier || "");
      } }).catch(() => { /* Guests do not have a verification session. */ });
  }, []);

  const methodAvailable = (method: SignupMethod) => method === "password" || Boolean(options?.[method]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setSuccess("");
    if (mode === "login" && lockoutUntil !== null && lockoutUntil > Date.now()) {
      setLockoutOpen(true);
      return;
    }
    if (mode === "signup" && !methodAvailable(verificationMethod)) {
      setError(optionsError ? "인증 서비스 상태를 확인하지 못했어요. 잠시 후 다시 시도해주세요." : "선택한 인증 방식을 현재 이용할 수 없어요.");
      return;
    }
    if (mode === "signup" && verificationMethod === "password" && password !== confirmPassword) {
      setError("비밀번호가 서로 다릅니다.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "login") {
        try {
          const result = await api<{ user: User }>("/auth/login", json("POST", { email: loginId.trim(), password }));
          onAuthenticated(result.user);
        } catch (cause) {
          if (cause instanceof ApiError && cause.status === 429) {
            const seconds = typeof cause.retryAfterSeconds === "number" && Number.isFinite(cause.retryAfterSeconds) && cause.retryAfterSeconds > 0
              ? Math.ceil(cause.retryAfterSeconds) : 15 * 60;
            const now = Date.now();
            setClockNow(now);
            setLockoutUntil(now + seconds * 1000);
            setLockoutOpen(true);
            setPassword("");
            return;
          }
          if (cause instanceof ApiError && cause.status === 403) {
            try {
              const progress = await api<VerificationProgress>("/auth/resume-verification", json("POST", { identifier: loginId.trim(), password }));
              if (progress.method === "sms" || progress.method === "pass") {
                setUsername(progress.identifier || loginId.trim()); setPassword(""); setMode(progress.method);
                setSuccess("중단된 가입 인증을 이어서 진행해주세요.");
                return;
              }
              if (progress.method === "email") {
                setEmail(progress.identifier || loginId.trim()); setPassword(""); setMode("pending");
                setSuccess("인증 메일을 확인하거나 다시 요청해주세요.");
                return;
              }
            } catch { /* The original login error is shown below. */ }
          }
          throw cause;
        }
      } else if (mode === "signup") {
        const result = await api<{ verificationRequired: boolean; method: SignupMethod; identifier: string }>("/auth/signup", json("POST", {
          ...(verificationMethod === "email" ? { email: email.trim() } : { username: username.trim().toLowerCase() }),
          ...(verificationMethod === "email" ? {} : verificationMethod === "password" ? { password, confirmPassword } : { nickname: nickname.trim(), password }), verificationMethod,
        }));
        setPassword(""); setConfirmPassword(""); setLoginId(result.identifier);
        if (result.method === "password" && !result.verificationRequired) {
          setMode("login"); setSuccess("가입이 완료됐어요. 새 아이디로 로그인해주세요.");
        } else if (!result.verificationRequired) {
          throw new Error("가입 상태를 확인하지 못했어요. 다시 시도해주세요.");
        } else if (result.method === "email") { setEmail(result.identifier); setMode("pending"); }
        else if (result.method === "sms" || result.method === "pass") { setUsername(result.identifier); setMode(result.method); }
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "다시 시도해주세요."); }
    finally { setBusy(false); }
  }

  async function confirmEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setSuccess("");
    if (password !== confirmPassword) { setError("비밀번호가 서로 다릅니다."); return; }
    setBusy(true);
    try {
      const result = await api<VerificationResult>("/auth/verify-email", json("POST", {
        token: verificationToken, nickname: nickname.trim(), password,
      }));
      setEmail(result.email); setLoginId(result.email); setPassword(""); setConfirmPassword("");
      setVerificationToken(""); setMode("login");
      setSuccess("이메일 인증과 비밀번호 설정이 완료됐어요. 이제 로그인해주세요.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "인증 링크를 확인하지 못했어요. 인증 메일을 다시 요청해주세요.");
    } finally { setBusy(false); }
  }

  async function resendVerification() {
    setError(""); setSuccess("");
    const address = (mode === "pending" ? email : loginId).trim();
    if (!/^\S+@\S+\.\S+$/.test(address)) { setError("인증 메일을 받을 이메일 주소를 입력해주세요."); return; }
    setResending(true);
    try {
      await api<{ sent: boolean }>("/auth/resend-verification", json("POST", { email: address }));
      setSuccess("계정에 인증이 필요하다면 메일을 보내드립니다. 받은편지함과 스팸함을 확인해주세요.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "인증 메일을 보내지 못했어요. 잠시 후 다시 시도해주세요."); }
    finally { setResending(false); }
  }

  async function requestSms(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setSuccess(""); setBusy(true);
    try {
      await api("/auth/request-sms", json("POST", { phone }));
      setSmsSent(true); setSuccess("인증번호를 전송했어요. 5분 안에 입력해주세요.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "인증 문자를 보내지 못했어요."); }
    finally { setBusy(false); }
  }

  async function confirmSms(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setSuccess(""); setBusy(true);
    try {
      await api("/auth/confirm-sms", json("POST", { code: smsCode }));
      setSmsCode(""); setMode("login"); setSuccess("휴대전화 확인이 완료됐어요. 이제 로그인해주세요.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "인증번호를 확인하지 못했어요."); }
    finally { setBusy(false); }
  }

  async function startPass() {
    setError(""); setSuccess(""); setBusy(true);
    try {
      const sdk = await loadPortOne();
      const setup = await api<{ storeId: string; channelKey: string; identityVerificationId: string }>("/auth/start-pass", json("POST"));
      const result = await sdk.requestIdentityVerification({
        ...setup,
        redirectUrl: `${window.location.origin}${window.location.pathname}`,
        bypass: { inicisUnified: { flgFixedUser: "N", directAgency: "PASS" } },
      });
      if (result.code) throw new Error(result.message || "PASS 본인확인이 완료되지 않았습니다.");
      await api("/auth/complete-pass", json("POST", { identityVerificationId: setup.identityVerificationId }));
      setMode("login"); setSuccess("PASS 본인확인이 완료됐어요. 이제 로그인해주세요.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "PASS 인증을 진행하지 못했어요."); }
    finally { setBusy(false); }
  }

  function startOauth(provider: "google" | "kakao") {
    if (!oauthOptions?.[provider]) return;
    window.location.assign(new URL(`/api/v1/auth/oauth/${provider}/start`, window.location.origin).href);
  }

  function switchMode(next: "login" | "signup") {
    if (next === "login" && mode === "pending") setLoginId(email.trim());
    if (next === "login" && (mode === "sms" || mode === "pass")) setLoginId(username.trim());
    setMode(next); setError(""); setSuccess(""); setPassword(""); setConfirmPassword(""); setVerificationToken("");
  }

  return <main className="auth-layout">
    <section className="auth-story">
      <div className="brand brand-light"><span className="brand-mark"><i /><i /><i /><i /></span><span>모아달<span className="brand-en"> MOADAL</span></span></div>
      <div className="auth-story-copy"><span className="eyebrow light">우리 팀의 모든 순간을 한곳에</span><h1>함께한 일정도,<br /><em>소중한 순간도</em><br />모아두세요.</h1><p>팀의 하루를 계획하고, 함께 남긴 사진을 나누고, 그 순간에 이야기를 더해보세요.</p>
        <div className="story-features"><span><CalendarDays size={19} /> 공유 캘린더</span><span><Camera size={19} /> 사진 앨범</span><span><UsersRound size={19} /> 우리 팀 공간</span></div>
      </div>
      <div className="story-art" aria-hidden="true"><div className="art-sheet art-sheet-back"><div className="art-dot" /><div className="art-lines"><span /><span /><span /></div></div><div className="art-sheet art-sheet-front"><div className="art-photo"><div className="art-sun" /><div className="art-hill one" /><div className="art-hill two" /></div><div className="art-card-footer"><div className="art-avatars"><b>모</b><b>아</b><b>달</b></div><div className="art-lines"><span /><span /></div></div></div><div className="art-spark art-spark-a">✳</div><div className="art-spark art-spark-b">✦</div></div>
      <p className="story-foot">더 가까워지는 팀의 기록, 모아달</p>
    </section>
    <section className="auth-panel"><div className="auth-form-wrap"><div className="auth-mobile-brand brand"><span className="brand-mark"><i /><i /><i /><i /></span><span>모아달</span></div><span className="eyebrow">WELCOME TO MOADAL</span><h2>{mode === "login" ? "다시 만나 반가워요!" : mode === "signup" ? "함께 모아볼까요?" : mode === "pending" ? "이메일을 확인해주세요" : mode === "email-confirm" ? "가입을 완료해주세요" : mode === "sms" ? "휴대전화를 확인해주세요" : "PASS 본인확인을 진행해주세요"}</h2><p className="subcopy">{mode === "login" ? "로그인하고 우리 팀의 이야기를 이어가세요." : mode === "signup" ? "계정을 만들고 팀의 새로운 공간을 시작하세요." : mode === "pending" ? "메일 속 링크를 열고 비밀번호를 설정해주세요." : mode === "email-confirm" ? "이메일 확인을 마쳤어요. 사용할 이름과 비밀번호를 정해주세요." : mode === "sms" ? "문자로 받은 번호를 입력하면 가입이 완료돼요." : "PASS 앱에서 본인확인을 마치면 가입이 완료돼요."}</p>
      {mode === "pending" ? <div className="verification-pending">
        <div className="verification-pending-icon"><Mail size={25} /></div>
        <h3>이메일 인증하기</h3>
        <p><strong>{email.trim()}</strong>의 받은편지함을 확인해주세요. 메일이 없거나 만료됐다면 아래에서 다시 받을 수 있어요.</p>
        <ol><li>메일에 있는 인증 링크 열기</li><li>닉네임과 비밀번호 설정하기</li><li>모아달에 로그인하기</li></ol>
        {error && <p className="form-error" role="alert">{error}</p>}
        {success && <p className="form-success" role="status">{success}</p>}
        <button className="secondary-button wide-button" type="button" onClick={resendVerification} disabled={resending}>{resending ? "전송 중..." : "인증 메일 다시 받기"}</button>
        <button className="text-link pending-login-link" type="button" onClick={() => switchMode("login")}>로그인 화면으로 돌아가기</button>
      </div> : mode === "email-confirm" ? <div className="verification-pending">
        <div className="verification-pending-icon"><Mail size={25} /></div>
        <h3>이메일 가입 완료</h3>
        <p>이 메일을 받은 사람만 계정 비밀번호를 설정할 수 있어요.</p>
        <form className="form-stack" onSubmit={confirmEmail}>
          <label className="field-label">닉네임<input autoComplete="nickname" required maxLength={30} placeholder="팀에서 사용할 이름" value={nickname} onChange={event => setNickname(event.target.value)} /></label>
          <label className="field-label">새 비밀번호<div className="password-wrap"><input type={visible ? "text" : "password"} autoComplete="new-password" required minLength={8} maxLength={128} placeholder="8자 이상 입력하세요" value={password} onChange={event => setPassword(event.target.value)} /><button type="button" aria-label={visible ? "비밀번호 숨기기" : "비밀번호 보기"} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></label>
          <label className="field-label">새 비밀번호 확인<input type={visible ? "text" : "password"} autoComplete="new-password" required minLength={8} maxLength={128} value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} /></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary-button wide-button" type="submit" disabled={busy || !verificationToken}>{busy ? "처리 중..." : "가입 완료하기"}<ArrowRight size={18} /></button>
        </form>
        <button className="text-link pending-login-link" type="button" onClick={() => switchMode("login")}>로그인 화면으로 돌아가기</button>
      </div> : mode === "sms" ? <div className="verification-pending">
        <div className="verification-pending-icon"><Smartphone size={25} /></div>
        <h3>문자 인증</h3><p><strong>{username}</strong> 계정에 사용할 휴대전화 번호로 인증번호를 받아주세요.</p>
        <form className="form-stack" onSubmit={requestSms}><label className="field-label">휴대전화 번호<input type="tel" inputMode="tel" autoComplete="tel" required placeholder="010-0000-0000" value={phone} onChange={event => setPhone(event.target.value)} /></label><button className="secondary-button wide-button" type="submit" disabled={busy || verifying}>{smsSent ? "인증번호 다시 받기" : "인증번호 받기"}</button></form>
        <form className="form-stack" onSubmit={confirmSms}><label className="field-label">문자 인증번호<input inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required placeholder="6자리 인증번호" value={smsCode} onChange={event => setSmsCode(event.target.value)} /></label><button className="primary-button wide-button" type="submit" disabled={busy || verifying || smsCode.length !== 6}>인증 완료하기<ArrowRight size={18} /></button></form>
        {verifying && <p className="form-success" role="status">인증 상태를 확인하고 있어요...</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {success && <p className="form-success" role="status">{success}</p>}
        <button className="text-link pending-login-link" type="button" onClick={() => switchMode("login")}>인증을 나중에 이어하기</button>
      </div> : mode === "pass" ? <div className="verification-pending">
        <div className="verification-pending-icon"><ShieldCheck size={25} /></div>
        <h3>PASS 본인확인</h3><p><strong>{username}</strong> 계정의 가입을 완료하려면 PASS에서 본인확인을 진행해주세요.</p>
        <button className="primary-button wide-button" type="button" onClick={startPass} disabled={busy || verifying}>{busy ? "인증 창 여는 중..." : "PASS로 본인확인"}<ArrowRight size={18} /></button>
        {verifying && <p className="form-success" role="status">PASS 인증 결과를 확인하고 있어요...</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {success && <p className="form-success" role="status">{success}</p>}
        <button className="text-link pending-login-link" type="button" onClick={() => switchMode("login")}>인증을 나중에 이어하기</button>
      </div> : <>
        <div className="auth-tabs"><button type="button" className={mode === "login" ? "active" : ""} onClick={() => switchMode("login")}>로그인</button><button type="button" className={mode === "signup" ? "active" : ""} onClick={() => switchMode("signup")}>회원가입</button></div>
        <form onSubmit={submit} className="form-stack">
          {mode === "signup" && <>
            <fieldset className="verification-choices"><legend>가입 방법 · 한 가지만 선택하세요</legend>
              {verificationChoices.map(choice => {
                const enabled = methodAvailable(choice.id);
                return <label key={choice.id} className={`verification-choice ${verificationMethod === choice.id ? "selected" : ""} ${!enabled ? "unavailable" : ""}`}>
                  <input type="radio" name="verificationMethod" value={choice.id} checked={verificationMethod === choice.id} disabled={busy} onChange={() => { setVerificationMethod(choice.id); setPassword(""); setConfirmPassword(""); setError(""); }} />
                  <span className="verification-choice-icon"><choice.icon size={19} /></span>
                  <span className="verification-choice-copy"><strong>{choice.title}{!enabled && <small>{options === null && !optionsError ? "확인 중" : "준비 중"}</small>}</strong><span>{enabled ? choice.description : choice.unavailable}</span></span>
                </label>;
              })}
            </fieldset>
            {!options?.email && !options?.sms && !options?.pass && <p className="verification-availability" role="status">{optionsError ? "인증 서비스 상태를 불러오지 못했습니다. 아이디로 가입은 이용할 수 있어요." : options === null ? "인증 서비스 상태를 확인하고 있어요. 아이디로 가입은 바로 이용할 수 있어요." : "이메일·문자·PASS 인증은 준비 중이에요. 아이디로 가입은 바로 이용할 수 있어요."}</p>}
          </>}
           {mode === "signup" && verificationMethod !== "email" && verificationMethod !== "password" && <label className="field-label">닉네임<input autoComplete="nickname" required maxLength={30} placeholder="팀에서 사용할 이름" value={nickname} onChange={event => setNickname(event.target.value)} /></label>}
          {mode === "login" ? <label className="field-label">이메일 또는 아이디<input type="text" autoComplete="username" required maxLength={254} placeholder="이메일 또는 아이디를 입력하세요" value={loginId} onChange={event => { setLoginId(event.target.value); setLockoutUntil(null); setLockoutOpen(false); }} /></label> : verificationMethod === "email" ? <label className="field-label">이메일<input type="email" autoComplete="email" required maxLength={254} placeholder="user@example.com" value={email} onChange={event => setEmail(event.target.value)} /></label> : <label className="field-label">로그인 아이디<input type="text" autoComplete="username" required minLength={3} maxLength={30} pattern="[A-Za-z][A-Za-z0-9._-]{2,29}" title="영문자로 시작하는 3~30자의 영문, 숫자, 마침표, 밑줄, 하이픈" placeholder="영문자로 시작하는 3~30자" value={username} onChange={event => setUsername(event.target.value)} /><span className="input-help">이메일 없이 이 아이디로 로그인해요. 영문자로 시작하고 영문·숫자·._-를 사용할 수 있어요.</span></label>}
           {(mode === "login" || verificationMethod !== "email") && <label className="field-label">비밀번호<div className="password-wrap"><input type={visible ? "text" : "password"} autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={mode === "signup" ? 8 : undefined} maxLength={128} placeholder={mode === "signup" ? "8자 이상 입력하세요" : "비밀번호를 입력하세요"} value={password} onChange={event => setPassword(event.target.value)} /><button type="button" aria-label={visible ? "비밀번호 숨기기" : "비밀번호 보기"} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></label>}
           {mode === "signup" && verificationMethod === "password" && <label className="field-label">비밀번호 확인<input type={visible ? "text" : "password"} autoComplete="new-password" required minLength={8} maxLength={128} placeholder="비밀번호를 다시 입력하세요" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} /></label>}
           {mode === "signup" && verificationMethod === "password" && <p className="field-hint">이메일 없이 가입하면 비밀번호를 잊었을 때 계정을 복구하기 어려워요.</p>}
           {mode === "signup" && verificationMethod !== "email" && <p className="field-hint"><LockKeyhole size={14} /> 비밀번호는 안전하게 해시 처리되어 저장됩니다.</p>}
          {verifying && <p className="form-success" role="status">이메일 인증 링크를 확인하고 있어요...</p>}
          {error && <p className="form-error" role="alert">{error}</p>}
          {success && <p className="form-success" role="status">{success}</p>}
          <button className="primary-button wide-button" type="submit" disabled={busy || verifying || (mode === "login" && remainingLockoutSeconds > 0) || (mode === "signup" && !methodAvailable(verificationMethod))}>{busy ? "처리 중..." : mode === "login" ? "로그인" : verificationMethod === "password" ? "아이디로 가입하기" : verificationMethod === "email" ? "인증 메일 받고 가입하기" : verificationMethod === "sms" ? "문자 인증하고 가입하기" : "PASS로 인증하고 가입하기"}<ArrowRight size={18} /></button>
          {mode === "login" && remainingLockoutSeconds > 0 && !lockoutOpen && <p className="field-hint" role="status">로그인이 잠시 제한되었어요. 약 {Math.ceil(remainingLockoutSeconds / 60)}분 후 다시 시도해주세요.</p>}
          {mode === "login" && (!loginId || loginId.includes("@")) && <button type="button" className="text-link resend-login-link" onClick={resendVerification} disabled={resending}>{resending ? "전송 중..." : "인증 메일을 못 받으셨나요?"}</button>}
          {mode === "login" && <button type="button" className="text-link forgot-password-link" onClick={() => { setError(""); setSuccess(""); setResetOpen(true); }}>비밀번호를 잊으셨나요?</button>}
        </form>
        {(oauthOptions?.google || oauthOptions?.kakao) && <div className="oauth-section">
          <div className="oauth-divider"><span>또는 간편가입 · 로그인</span></div>
          <div className="oauth-buttons">
            {oauthOptions.google && <button className="oauth-button oauth-google" type="button" onClick={() => startOauth("google")} disabled={busy || verifying}>
              <span className="oauth-google-mark" aria-hidden="true">G</span><span>Google로 계속하기</span>
            </button>}
            {oauthOptions.kakao && <button className="oauth-button oauth-kakao" type="button" onClick={() => startOauth("kakao")} disabled={busy || verifying}>
              <MessageCircle size={18} fill="currentColor" strokeWidth={1.5} aria-hidden="true" /><span>카카오로 계속하기</span>
            </button>}
          </div>
        </div>}
      </>}
      <div className="auth-bottom"><Check size={16} /> 우리 팀만의 안전한 공유 공간</div>
      </div></section>
    {resetOpen && <PasswordReset initialId={loginId} onClose={() => setResetOpen(false)} onDone={message => { setResetOpen(false); setPassword(""); setLockoutUntil(null); setSuccess(message); }} />}
    {lockoutOpen && remainingLockoutSeconds > 0 && <Modal title="로그인이 잠시 제한되었어요" onClose={() => setLockoutOpen(false)}>
      <div className="modal-form">
        <p>로그인 시도가 많아 안전을 위해 잠시 기다려 주세요.</p>
        <p role="status" aria-live="polite">약 <strong>{Math.ceil(remainingLockoutSeconds / 60)}분</strong> 후 다시 시도할 수 있어요.</p>
        <div className="modal-actions"><button type="button" className="primary-button" onClick={() => setLockoutOpen(false)}>확인</button></div>
      </div>
    </Modal>}
  </main>;
}

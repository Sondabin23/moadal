"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ChevronDown, ChevronUp, Clock3, Megaphone, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { api, json } from "@/lib/client/api";
import type { User } from "./types";
import { Empty, Loading, Modal, Pill } from "./ui";

type Announcement = {
  id: string;
  title: string;
  content: string;
  authorNickname: string;
  createdAt: string | number;
  updatedAt: string | number;
};
type AnnouncementPage = { announcements: Announcement[]; hasMore: boolean; page: number };

function displayDate(value: string | number) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "날짜 확인 중"
    : new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long", day: "numeric" }).format(date);
}

export default function AnnouncementsView({ user }: { user: User }) {
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [editor, setEditor] = useState<Announcement | "new" | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await api<AnnouncementPage>("/announcements?page=1");
      setAnnouncements(result.announcements);
      setPage(1);
      setHasMore(result.hasMore);
      setOpenId(current => current && result.announcements.some(item => item.id === current) ? current : null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "공지사항을 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  async function loadMore() {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    setError("");
    try {
      const result = await api<AnnouncementPage>(`/announcements?page=${page + 1}`);
      setAnnouncements(current => [...current, ...result.announcements.filter(item => !current.some(existing => existing.id === item.id))]);
      setPage(result.page);
      setHasMore(result.hasMore);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "다음 공지사항을 불러오지 못했습니다.");
    } finally {
      setLoadingMore(false);
    }
  }

  function openEditor(item: Announcement | "new") {
    if (!user.isAdmin) return;
    setEditor(item);
    setTitle(item === "new" ? "" : item.title);
    setContent(item === "new" ? "" : item.content);
    setFormError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user.isAdmin || !editor || saving) return;
    const nextTitle = title.trim();
    const nextContent = content.trim();
    if (!nextTitle || !nextContent) { setFormError("제목과 내용을 모두 입력해주세요."); return; }
    if (nextTitle.length > 120) { setFormError("제목은 120자 이내로 입력해주세요."); return; }
    setSaving(true);
    setFormError("");
    try {
      const result = editor === "new"
        ? await api<{ announcement: Announcement }>("/announcements", json("POST", { title: nextTitle, content: nextContent }))
        : await api<{ announcement: Announcement }>(`/announcements/${encodeURIComponent(editor.id)}`, json("PATCH", { title: nextTitle, content: nextContent }));
      setEditor(null);
      setMessage(editor === "new" ? "공지사항을 등록했습니다." : "공지사항을 수정했습니다.");
      if (editor === "new") await refresh();
      else setAnnouncements(current => current.map(item => item.id === result.announcement.id ? result.announcement : item));
      setOpenId(result.announcement.id);
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "공지사항을 저장하지 못했습니다.");
    } finally {
      setSaving(false);
    }
  }

  async function remove(item: Announcement) {
    if (!user.isAdmin || deletingId || !window.confirm(`“${item.title}” 공지사항을 삭제할까요?`)) return;
    setDeletingId(item.id);
    setError("");
    setMessage("");
    try {
      await api(`/announcements/${encodeURIComponent(item.id)}`, json("DELETE"));
      setMessage("공지사항을 삭제했습니다.");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "공지사항을 삭제하지 못했습니다.");
    } finally {
      setDeletingId(null);
    }
  }

  return <div className="page-content announcements-page">
    <div className="page-heading announcements-heading"><div><span className="eyebrow">MOADAL NEWS</span><h1>공지사항</h1><p>모아달의 새로운 기능과 중요한 소식을 확인해보세요.</p></div>{user.isAdmin && <button className="primary-button" onClick={() => openEditor("new")}><Plus size={17} /> 글 쓰기</button>}</div>

    {error && <div className="admin-alert admin-alert-error" role="alert">{error}<button className="text-link" onClick={() => void refresh()}>다시 시도</button></div>}
    {message && <div className="admin-alert" role="status">{message}</div>}

    <section className="surface-card announcements-card" aria-label="공지사항 목록">
      <div className="section-head announcements-section-head"><div><span className="eyebrow">UPDATES & NOTICES</span><h2>전체 소식</h2></div><button className="secondary-button small" onClick={() => void refresh()} disabled={loading}><RefreshCw size={15} /> 새로고침</button></div>
      {loading && announcements.length === 0 ? <Loading /> : announcements.length === 0 && !error ? <Empty icon={<Megaphone size={27} />} title="아직 등록된 공지사항이 없어요" text="새로운 소식이 올라오면 이곳에서 확인할 수 있어요." /> : <div className="announcements-list">{announcements.map(item => {
        const expanded = openId === item.id;
        const edited = new Date(item.updatedAt).getTime() - new Date(item.createdAt).getTime() > 1000;
        return <article key={item.id} className={`announcement-item${expanded ? " expanded" : ""}`}>
          <button type="button" className="announcement-summary" onClick={() => setOpenId(expanded ? null : item.id)} aria-expanded={expanded} aria-controls={expanded ? `announcement-${item.id}` : undefined}>
            <span className="announcement-icon"><Megaphone size={19} /></span><span className="announcement-summary-copy"><span className="announcement-title-row"><strong>{item.title}</strong>{edited && <Pill tone="gray">수정됨</Pill>}</span><small><Clock3 size={13} />{displayDate(item.createdAt)} · {item.authorNickname}</small></span>{expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
          {expanded && <div id={`announcement-${item.id}`} className="announcement-detail"><p>{item.content}</p>{user.isAdmin && <div className="announcement-actions"><button className="secondary-button small" onClick={() => openEditor(item)}><Pencil size={15} /> 수정</button><button className="danger-button" disabled={deletingId !== null} onClick={() => void remove(item)}><Trash2 size={15} /> {deletingId === item.id ? "삭제 중..." : "삭제"}</button></div>}</div>}
        </article>;
      })}</div>}
      {hasMore && <div className="announcements-more"><button className="secondary-button" onClick={() => void loadMore()} disabled={loadingMore}>{loadingMore ? "불러오는 중..." : "이전 소식 더 보기"}<ChevronDown size={16} /></button></div>}
    </section>

    {editor && <Modal title={editor === "new" ? "공지사항 작성" : "공지사항 수정"} onClose={() => { if (!saving) setEditor(null); }}><form className="modal-form form-stack announcement-form" onSubmit={event => void save(event)}><label className="field-label">제목<input value={title} onChange={event => setTitle(event.target.value)} maxLength={120} placeholder="공지 제목을 입력해주세요" required autoFocus /></label><label className="field-label">내용<textarea value={content} onChange={event => setContent(event.target.value)} rows={8} placeholder="업데이트 내용이나 안내 사항을 입력해주세요" required /></label><div className="announcement-length">{content.length.toLocaleString("ko-KR")}자</div>{formError && <p className="form-error" role="alert">{formError}</p>}<div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setEditor(null)} disabled={saving}>취소</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "저장 중..." : editor === "new" ? "등록하기" : "저장하기"}</button></div></form></Modal>}
  </div>;
}

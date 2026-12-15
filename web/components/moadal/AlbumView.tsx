"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Camera, CheckSquare, Download, Filter, Heart, ImagePlus, Pencil, Plus, Send, Trash2, UploadCloud, X } from "lucide-react";
import { api, formatDate, json, initials, localDate } from "@/lib/client/api";
import { isHeicCandidate, MAX_PHOTO_INPUT_MIB, PHOTO_ACCEPT, uploadPhotoFiles } from "@/lib/client/photo-upload";
import { createZip, saveBlob, type ZipEntry } from "@/lib/client/zip";
import type { Comment, Photo, ReactionKind, ReactionSummary, Team, User } from "./types";
import { Empty, Loading, Modal, Pill } from "./ui";

const REACTIONS: { kind: ReactionKind; emoji: string; label: string }[] = [
  { kind: "heart", emoji: "❤️", label: "좋아요" },
  { kind: "like", emoji: "👍", label: "최고예요" },
  { kind: "laugh", emoji: "😂", label: "웃겨요" },
  { kind: "wow", emoji: "😮", label: "놀라워요" },
  { kind: "touched", emoji: "🥹", label: "감동이에요" },
];
const MAX_ZIP_PHOTOS = 50;
const EXTENSIONS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

function photoFileName(photo: Photo): string {
  const day = photo.calendarDate ?? localDate(photo.createdAt);
  return `moadal-${day}-${photo.id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8)}.${EXTENSIONS[photo.fileType] ?? "jpg"}`;
}

type CommentPage = { comments: Comment[]; nextCursor: string | null; totalCount: number };
type AlbumPage = { photos: Photo[]; nextCursor: string | null; total: number };
type FilterOptions = {
  uploaders: { userId: string; nickname: string; count: number }[];
  months: { month: string; count: number }[];
  events: { id: string; title: string; startAt: string; allDay: boolean; count: number }[];
};
type AlbumFilter = { uploader: string; month: string; event: string };
const NO_FILTER: AlbumFilter = { uploader: "", month: "", event: "" };

function filterQuery(filter: AlbumFilter): string {
  const query = new URLSearchParams();
  if (filter.uploader) query.set("uploader", filter.uploader);
  if (filter.month) { query.set("month", filter.month); query.set("offsetMinutes", String(new Date().getTimezoneOffset())); }
  if (filter.event) query.set("event", filter.event);
  return query.toString();
}

function mergeComments(existing: Comment[], incoming: Comment[]): Comment[] {
  const byId = new Map(existing.map(comment => [comment.id, comment]));
  incoming.forEach(comment => byId.set(comment.id, comment));
  return [...byId.values()].sort((a, b) =>
    Date.parse(a.createdAt) - Date.parse(b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export default function AlbumView({ team, user, notify, focusPhotoId = null, onFocusHandled }: { team: Team; user: User; notify: (message: string) => void; focusPhotoId?: string | null; onFocusHandled?: () => void }) {
  const [reactions, setReactions] = useState<ReactionSummary | null>(null);
  const [reactionBusy, setReactionBusy] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [zipProgress, setZipProgress] = useState<string | null>(null);
  const [filter, setFilter] = useState<AlbumFilter>(NO_FILTER);
  const [filterOptions, setFilterOptions] = useState<FilterOptions | null>(null);
  const filterString = filterQuery(filter);
  const filtered = filterString !== "";
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [photoCursor, setPhotoCursor] = useState<string | null>(null);
  const [photoTotal, setPhotoTotal] = useState(0);
  const [pageLoading, setPageLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [selected, setSelected] = useState<Photo | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [commentCursor, setCommentCursor] = useState<string | null>(null);
  const [commentTotal, setCommentTotal] = useState(0);
  const [moreLoading, setMoreLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [commentInput, setCommentInput] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const activePhotoId = useRef<string | null>(null);
  const restoreScroll = useRef<{ height: number; top: number } | null>(null);
  const scrollToBottom = useRef(false);

  useLayoutEffect(() => {
    const previous = restoreScroll.current;
    const list = listRef.current;
    if (list && scrollToBottom.current) {
      list.scrollTop = list.scrollHeight;
      scrollToBottom.current = false;
    } else if (previous && list) {
      list.scrollTop = previous.top + list.scrollHeight - previous.height;
      restoreScroll.current = null;
    }
  }, [comments]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [result, options] = await Promise.all([
        api<AlbumPage>(`/teams/${team.id}/photos${filterString ? `?${filterString}` : ""}`),
        api<FilterOptions>(`/teams/${team.id}/photos/filters?offsetMinutes=${new Date().getTimezoneOffset()}`).catch(() => null),
      ]);
      setPhotos(result.photos); setPhotoCursor(result.nextCursor); setPhotoTotal(result.total);
      if (options) setFilterOptions(options);
    }
    catch (cause) { notify(cause instanceof Error ? cause.message : "사진을 불러오지 못했습니다."); }
    finally { setLoading(false); }
  }, [team.id, notify, filterString]);
  const loadMorePhotos = useCallback(async () => {
    if (!photoCursor || pageLoading) return;
    setPageLoading(true);
    try {
      const result = await api<AlbumPage>(`/teams/${team.id}/photos?cursor=${encodeURIComponent(photoCursor)}${filterString ? `&${filterString}` : ""}`);
      setPhotos(current => {
        const seen = new Set(current.map(photo => photo.id));
        return [...current, ...result.photos.filter(photo => !seen.has(photo.id))];
      });
      setPhotoCursor(result.nextCursor); setPhotoTotal(result.total);
    } catch (cause) { notify(cause instanceof Error ? cause.message : "사진을 더 불러오지 못했습니다."); }
    finally { setPageLoading(false); }
  }, [team.id, photoCursor, pageLoading, notify, filterString]);
  function changeFilter(next: Partial<AlbumFilter>) {
    setFilter(current => ({ ...current, ...next }));
    setPicked(new Set());
  }
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !photoCursor || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) void loadMorePhotos(); }, { rootMargin: "400px" });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [photoCursor, loadMorePhotos]);
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  function chooseFiles(event: ChangeEvent<HTMLInputElement>) { const selectedFiles = Array.from(event.target.files || []); setFiles(selectedFiles); setUploadError(""); }
  async function upload() {
    if (!files.length) return;
    setUploadError("");
    if (files.length > 10) return setUploadError("한 번에 사진 10장까지 올릴 수 있습니다.");
    if (files.some(file => file.size > MAX_PHOTO_INPUT_MIB * 1024 * 1024)) return setUploadError(`사진은 한 장당 ${MAX_PHOTO_INPUT_MIB}MB 이하여야 합니다.`);
    setUploading(true);
    try {
      await uploadPhotoFiles(team.id, files);
      setFiles([]); if (inputRef.current) inputRef.current.value = ""; await load(); notify("사진을 올렸습니다.");
    } catch (cause) { setUploadError(cause instanceof Error ? cause.message : "사진 업로드에 실패했습니다. 다시 시도해주세요."); }
    finally { setUploading(false); }
  }
  async function openPhoto(photo: Photo) {
    activePhotoId.current = photo.id;
    restoreScroll.current = null;
    setMoreLoading(false);
    setSelected(photo); setComments([]); setCommentCursor(null); setCommentTotal(0);
    setDetailLoading(true); setCommentInput(""); setEditId(null); setReactions(null);
    // Reactions are secondary: a failure only hides the reaction bar.
    api<ReactionSummary>(`/teams/${team.id}/photos/${photo.id}/reactions`)
      .then(result => { if (activePhotoId.current === photo.id) setReactions(result); })
      .catch(() => {});
    try {
      const [photoResult, commentResult] = await Promise.all([
        api<{ photo: Photo }>(`/teams/${team.id}/photos/${photo.id}`),
        api<CommentPage>(`/teams/${team.id}/photos/${photo.id}/comments`),
      ]);
      if (activePhotoId.current !== photo.id) return;
      setSelected(photoResult.photo);
      scrollToBottom.current = true;
      setComments(mergeComments([], commentResult.comments));
      setCommentCursor(commentResult.nextCursor);
      setCommentTotal(commentResult.totalCount);
    } catch (cause) {
      if (activePhotoId.current !== photo.id) return;
      notify(cause instanceof Error ? cause.message : "사진을 불러오지 못했습니다.");
      activePhotoId.current = null;
      setSelected(null);
    } finally {
      if (activePhotoId.current === photo.id) setDetailLoading(false);
    }
  }
  async function loadOlderComments() {
    if (!selected || !commentCursor || moreLoading) return;
    const photoId = selected.id;
    const cursor = commentCursor;
    setMoreLoading(true);
    try {
      const page = await api<CommentPage>(`/teams/${team.id}/photos/${photoId}/comments?cursor=${encodeURIComponent(cursor)}`);
      if (activePhotoId.current !== photoId) return;
      const list = listRef.current;
      if (list) restoreScroll.current = { height: list.scrollHeight, top: list.scrollTop };
      setComments(previous => mergeComments(previous, page.comments));
      setCommentCursor(page.nextCursor);
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "이전 댓글을 불러오지 못했습니다.");
    } finally {
      setMoreLoading(false);
    }
  }
  async function postComment(event: FormEvent) {
    event.preventDefault(); if (!selected || !commentInput.trim() || commentInput.trim().length > 500) return;
    const photoId = selected.id;
    setBusy(true);
    try {
      const result = await api<{ comment: Comment }>(`/teams/${team.id}/photos/${photoId}/comments`, json("POST", { content: commentInput.trim() }));
      if (activePhotoId.current !== photoId) return;
      setCommentInput("");
      scrollToBottom.current = true;
      setComments(previous => mergeComments(previous, [result.comment]));
      setCommentTotal(previous => previous + 1);
    }
    catch (cause) { notify(cause instanceof Error ? cause.message : "댓글을 등록하지 못했습니다."); }
    finally { setBusy(false); }
  }
  async function updateComment(comment: Comment) {
    if (!editText.trim() || editText.trim().length > 500) return;
    setBusy(true);
    try {
      const result = await api<{ comment: Comment }>(`/comments/${comment.id}`, json("PATCH", { content: editText.trim() }));
      if (activePhotoId.current !== comment.photoId) return;
      setComments(previous => mergeComments(previous, [result.comment]));
      setEditId(null);
    }
    catch (cause) { notify(cause instanceof Error ? cause.message : "댓글을 수정하지 못했습니다."); }
    finally { setBusy(false); }
  }
  async function deleteComment(comment: Comment) {
    if (!window.confirm(comment.userId === user.id ? "댓글을 삭제할까요?" : `방장 권한으로 ${comment.authorNickname}님의 댓글을 삭제할까요?`)) return;
    setBusy(true);
    try {
      await api(`/comments/${comment.id}`, json("DELETE"));
      if (activePhotoId.current !== comment.photoId) return;
      setComments(previous => previous.filter(item => item.id !== comment.id));
      setCommentTotal(previous => Math.max(0, previous - 1));
    }
    catch (cause) { notify(cause instanceof Error ? cause.message : "댓글을 삭제하지 못했습니다."); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    if (!focusPhotoId) return;
    // Clearing the request in the parent re-renders this view, so do it after opening.
    api<{ photo: Photo }>(`/teams/${team.id}/photos/${encodeURIComponent(focusPhotoId)}`)
      .then(result => { void openPhoto(result.photo); })
      .catch(cause => notify(cause instanceof Error ? cause.message : "사진을 찾을 수 없습니다."))
      .finally(() => onFocusHandled?.());
    // Opening runs once per requested photo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusPhotoId, team.id]);
  async function react(kind: ReactionKind) {
    if (!selected || reactionBusy) return;
    const photoId = selected.id;
    setReactionBusy(true);
    try {
      const result = await api<ReactionSummary>(`/teams/${team.id}/photos/${photoId}/reactions`, json("PUT", { kind: reactions?.mine === kind ? null : kind }));
      if (activePhotoId.current === photoId) setReactions(result);
    } catch (cause) { notify(cause instanceof Error ? cause.message : "반응을 남기지 못했습니다."); }
    finally { setReactionBusy(false); }
  }
  function togglePick(photo: Photo) {
    setPicked(current => {
      const next = new Set(current);
      if (next.has(photo.id)) next.delete(photo.id);
      else if (next.size >= MAX_ZIP_PHOTOS) { notify(`한 번에 ${MAX_ZIP_PHOTOS}장까지 내려받을 수 있어요.`); return current; }
      else next.add(photo.id);
      return next;
    });
  }
  function stopSelecting() { setSelecting(false); setPicked(new Set()); }
  async function downloadPicked() {
    const chosen = photos.filter(photo => picked.has(photo.id));
    if (!chosen.length || zipProgress) return;
    try {
      const entries: ZipEntry[] = [];
      const names = new Set<string>();
      for (const [index, photo] of chosen.entries()) {
        setZipProgress(`${index + 1}/${chosen.length}`);
        const response = await fetch(photo.imageUrl, { credentials: "same-origin", cache: "no-store" });
        if (!response.ok) throw new Error("사진 원본을 내려받지 못했습니다. 다시 시도해주세요.");
        let name = photoFileName(photo);
        for (let copy = 2; names.has(name); copy++) name = photoFileName(photo).replace(/\.(\w+)$/, `-${copy}.$1`);
        names.add(name);
        entries.push({ name, bytes: new Uint8Array(await response.arrayBuffer()), date: new Date(photo.createdAt) });
      }
      saveBlob(createZip(entries), `moadal-${localDate(new Date().toISOString())}-${chosen.length}장.zip`);
      notify(`사진 ${chosen.length}장을 묶어 내려받았어요.`);
      stopSelecting();
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "사진을 내려받지 못했습니다.");
    } finally { setZipProgress(null); }
  }
  async function deletePhoto() {
    if (!selected || !window.confirm(selected.userId === user.id ? "사진과 연결된 댓글을 모두 삭제할까요?" : `방장 권한으로 ${selected.uploaderNickname}님의 사진과 댓글을 모두 삭제할까요?`)) return;
    setBusy(true);
    try { await api(`/teams/${team.id}/photos/${selected.id}`, json("DELETE")); activePhotoId.current = null; const removedId = selected.id; setSelected(null); setPhotos(current => current.filter(photo => photo.id !== removedId)); setPhotoTotal(total => Math.max(0, total - 1)); notify("사진을 삭제했습니다."); }
    catch (cause) { notify(cause instanceof Error ? cause.message : "사진을 삭제하지 못했습니다."); }
    finally { setBusy(false); }
  }

  return <div className="page-content"><div className="page-heading"><div><span className="eyebrow">TEAM ALBUM</span><h1>공유 앨범</h1><p>{team.name}의 소중한 순간을 함께 모아보세요.</p></div><button className="primary-button" onClick={() => inputRef.current?.click()}><ImagePlus size={18} /> 사진 올리기</button></div>
    <input ref={inputRef} className="sr-only" type="file" accept={PHOTO_ACCEPT} multiple onChange={chooseFiles} />
    {files.length > 0 && <section className="upload-panel"><div><span className="upload-symbol"><UploadCloud size={25} /></span><div><strong>{files.length}장의 사진이 선택됐어요</strong><p>{files.map(file => file.name).slice(0, 3).join(", ")}{files.length > 3 ? ` 외 ${files.length - 3}장` : ""}</p>{files.some(isHeicCandidate) && <p>HEIC·HEIF 사진은 호환 형식으로 변환해 올립니다.</p>}</div></div><div className="upload-actions"><button className="icon-button" aria-label="선택 취소" onClick={() => { setFiles([]); if (inputRef.current) inputRef.current.value = ""; }}><X size={18} /></button><button className="primary-button" disabled={uploading} onClick={upload}>{uploading ? "변환 및 업로드 중..." : "업로드"}<UploadCloud size={17} /></button></div>{uploadError && <p className="form-error" role="alert">{uploadError} <button className="text-link" onClick={upload}>다시 시도</button></p>}</section>}
    <section className="surface-card album-surface"><div className="section-head"><div><span className="eyebrow">OUR MOMENTS</span><h2>함께한 사진</h2></div><div className="album-head-actions"><Pill>{Math.max(photoTotal, photos.length)}장</Pill>{photos.length > 0 && !selecting && <button type="button" className="secondary-button small" onClick={() => setSelecting(true)}><CheckSquare size={15} /> 선택해서 저장</button>}</div></div>
      {filterOptions && filterOptions.uploaders.length > 0 && <div className="album-filters" role="search" aria-label="사진 찾기">
        <Filter size={15} aria-hidden="true" />
        <select value={filter.uploader} aria-label="올린 사람" onChange={change => changeFilter({ uploader: change.target.value })}>
          <option value="">모든 팀원</option>
          {filterOptions.uploaders.map(item => <option key={item.userId} value={item.userId}>{item.nickname} ({item.count})</option>)}
        </select>
        <select value={filter.month} aria-label="월" onChange={change => changeFilter({ month: change.target.value })}>
          <option value="">모든 달</option>
          {filterOptions.months.map(item => <option key={item.month} value={item.month}>{item.month.slice(0, 4)}년 {Number(item.month.slice(5))}월 ({item.count})</option>)}
        </select>
        {filterOptions.events.length > 0 && <select value={filter.event} aria-label="일정" onChange={change => changeFilter({ event: change.target.value })}>
          <option value="">모든 일정</option>
          {filterOptions.events.map(item => <option key={item.id} value={item.id}>{item.title} · {formatDate(item.allDay ? `${item.startAt.slice(0, 10)}T12:00:00` : item.startAt, { year: "2-digit", month: "numeric", day: "numeric" })} ({item.count})</option>)}
        </select>}
        {filtered && <button type="button" className="text-link" onClick={() => changeFilter(NO_FILTER)}>초기화</button>}
      </div>}
      {selecting && <div className="album-select-bar" role="status"><span>{picked.size ? `${picked.size}장 선택됨` : `저장할 사진을 눌러 선택하세요 (최대 ${MAX_ZIP_PHOTOS}장)`}</span><div><button type="button" className="secondary-button small" disabled={Boolean(zipProgress)} onClick={stopSelecting}>취소</button><button type="button" className="primary-button small" disabled={!picked.size || Boolean(zipProgress)} onClick={() => void downloadPicked()}><Download size={15} />{zipProgress ? `준비 중 ${zipProgress}` : "ZIP으로 저장"}</button></div></div>}
      {loading ? <Loading /> : photos.length ? <div className="photo-grid">{photos.map(photo => <button key={photo.id} className={`photo-tile${selecting && picked.has(photo.id) ? " picked" : ""}`} aria-pressed={selecting ? picked.has(photo.id) : undefined} onClick={() => selecting ? togglePick(photo) : openPhoto(photo)}><img src={photo.thumbnailUrl} alt={`${photo.uploaderNickname}님이 올린 팀 사진`} loading="lazy" />{selecting && <span className="photo-pick-mark" aria-hidden="true">{picked.has(photo.id) ? "✓" : ""}</span>}<div className="photo-overlay"><span><span className="small-avatar">{initials(photo.uploaderNickname)}</span>{photo.uploaderNickname}</span></div></button>)}{photoCursor && <div ref={sentinelRef} className="album-more"><button type="button" className="secondary-button" disabled={pageLoading} onClick={() => void loadMorePhotos()}>{pageLoading ? "불러오는 중..." : "사진 더 보기"}</button></div>}</div> : filtered ? <Empty icon={<Filter size={29} />} title="조건에 맞는 사진이 없어요" text="다른 팀원이나 달을 골라보세요." action={<button className="secondary-button" onClick={() => changeFilter(NO_FILTER)}>필터 초기화</button>} /> : <Empty icon={<Camera size={29} />} title="아직 공유한 사진이 없어요" text="첫 사진을 올려 우리 팀의 앨범을 시작해보세요." action={<button className="secondary-button" onClick={() => inputRef.current?.click()}><Plus size={16} /> 사진 올리기</button>} />}</section>
    {selected && <Modal title="사진 상세" onClose={() => { activePhotoId.current = null; setSelected(null); }} wide className="album-detail-modal">
      <div className="photo-detail-grid">
        <div className="photo-detail-image">
          {detailLoading ? <Loading /> : <img src={selected.imageUrl} alt={`${selected.uploaderNickname}님이 올린 사진`} />}
        </div>
        <div className="photo-detail-side">
          <div className="photo-detail-meta">
            <div className="avatar">{initials(selected.uploaderNickname)}</div>
            <div>
              <strong>{selected.uploaderNickname}</strong>
              <small>{formatDate(selected.createdAt, { year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" })}</small>
            </div>
            <a className="icon-button" href={`${selected.imageUrl}?download=1`} download={photoFileName(selected)} aria-label="원본 사진 저장" title="원본 사진 저장"><Download size={17} /></a>
            {(selected.userId === user.id || team.role === "OWNER") && <button className="icon-button danger-icon" aria-label="사진 삭제" title="사진 삭제" disabled={busy} onClick={deletePhoto}><Trash2 size={17} /></button>}
          </div>
          {reactions && <div className="photo-reactions" role="group" aria-label="사진 반응">
            {REACTIONS.map(item => <button key={item.kind} type="button" className={`reaction-button${reactions.mine === item.kind ? " mine" : ""}`} aria-pressed={reactions.mine === item.kind} disabled={reactionBusy} onClick={() => void react(item.kind)} title={reactions.people.filter(person => person.kind === item.kind).map(person => person.nickname).join(", ") || item.label}>
              <span aria-hidden="true">{item.emoji}</span><span className="sr-only">{item.label}</span>{reactions.counts[item.kind] > 0 && <small>{reactions.counts[item.kind]}</small>}
            </button>)}
          </div>}
          <div className="comment-title"><h3>댓글</h3><span aria-live="polite">{commentTotal}</span></div>
          <div ref={listRef} className="comments-list">
            {commentCursor && <button type="button" className="comment-load-more" disabled={moreLoading} onClick={loadOlderComments}>
              {moreLoading ? "이전 댓글 불러오는 중..." : "이전 댓글 더 보기"}
            </button>}
            {detailLoading ? <Loading /> : comments.length ? comments.map(comment => <div className="comment" key={comment.id}>
              <div className="small-avatar">{initials(comment.authorNickname)}</div>
              <div className="comment-body">
                <div className="comment-meta">
                  <strong>{comment.authorNickname}</strong>
                  <div className="comment-time">
                    <time>{formatDate(comment.createdAt, { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" })}</time>
                    {Date.parse(comment.updatedAt) > Date.parse(comment.createdAt) && <span>수정됨</span>}
                  </div>
                </div>
                {editId === comment.id ? <div className="comment-edit">
                  <textarea aria-label="댓글 수정" maxLength={500} value={editText} onChange={event => setEditText(event.target.value)} />
                  <div><small>{editText.length}/500</small><button className="text-link" onClick={() => setEditId(null)}>취소</button><button className="text-link" disabled={busy || !editText.trim() || editText.trim().length > 500} onClick={() => updateComment(comment)}>저장</button></div>
                </div> : <p>{comment.content}</p>}
                {(comment.userId === user.id || team.role === "OWNER") && editId !== comment.id && <div className="comment-actions">
                  {comment.userId === user.id && <button onClick={() => { setEditId(comment.id); setEditText(comment.content); }}><Pencil size={13} /> 수정</button>}
                  <button onClick={() => deleteComment(comment)}><Trash2 size={13} /> 삭제</button>
                </div>}
              </div>
            </div>) : <div className="comment-empty"><Heart size={23} /><p>첫 댓글을 남겨보세요.</p></div>}
          </div>
          <form className="comment-composer" onSubmit={postComment}>
            <div className="comment-composer-field">
              <input aria-label="댓글 입력" maxLength={500} placeholder="따뜻한 한마디를 남겨보세요" value={commentInput} onChange={event => setCommentInput(event.target.value)} />
              <small>{commentInput.length}/500</small>
            </div>
            <button type="submit" aria-label="댓글 등록" disabled={busy || !commentInput.trim() || commentInput.trim().length > 500}><Send size={18} /></button>
          </form>
        </div>
      </div>
    </Modal>}
  </div>;
}

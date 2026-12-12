"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Image as ImageIcon, ImagePlus, Link2, Unlink, UserRound, X } from "lucide-react";
import { api, json, localTime } from "@/lib/client/api";
import { PHOTO_ACCEPT, uploadPhotoFiles } from "@/lib/client/photo-upload";
import type { EventItem, Photo, Team, User } from "./types";
import { Loading, Pill } from "./ui";

function dayBounds(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  return { from: new Date(year, month - 1, date).toISOString(), to: new Date(year, month - 1, date + 1).toISOString() };
}

/**
 * Photos that belong to one event (a trip, a meeting). Members upload straight into
 * the event or attach photos they already shared on `day`.
 */
export default function EventPhotos({ team, event, user, day, notify, onChanged }: {
  team: Team; event: EventItem; user: User; day: string; notify: (message: string) => void; onChanged?: () => void;
}) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [candidates, setCandidates] = useState<Photo[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [preview, setPreview] = useState<Photo | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<{ photos: Photo[] }>(`/teams/${team.id}/photos?eventId=${encodeURIComponent(event.id)}`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) { setPhotos(result.photos); setError(""); } })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "일정 사진을 불러오지 못했습니다."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [team.id, event.id]);

  async function upload(changeEvent: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(changeEvent.target.files ?? []);
    changeEvent.target.value = "";
    if (!files.length || uploading) return;
    setUploading(true);
    try {
      const uploaded = await uploadPhotoFiles(team.id, files, day, event.id);
      setPhotos(current => [...uploaded, ...current.filter(photo => !uploaded.some(item => item.id === photo.id))]);
      onChanged?.();
      notify(`${uploaded.length}장의 사진을 ‘${event.title}’ 일정에 추가했습니다.`);
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "사진을 올리지 못했습니다. 다시 시도해주세요.");
    } finally { setUploading(false); }
  }

  async function openPicker() {
    if (candidates) { setCandidates(null); return; }
    const { from, to } = dayBounds(day);
    try {
      const result = await api<{ photos: Photo[] }>(`/teams/${team.id}/photos?day=${encodeURIComponent(day)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
      setCandidates(result.photos.filter(photo => photo.userId === user.id && photo.eventId !== event.id));
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "사진을 불러오지 못했습니다.");
    }
  }

  async function link(photo: Photo, eventId: string | null) {
    if (busyId) return;
    setBusyId(photo.id);
    try {
      const { photo: updated } = await api<{ photo: Photo }>(`/teams/${team.id}/photos/${encodeURIComponent(photo.id)}/event`, json("PUT", { eventId }));
      if (eventId) {
        setPhotos(current => [updated, ...current.filter(item => item.id !== updated.id)]);
        setCandidates(current => current?.filter(item => item.id !== updated.id) ?? null);
        notify("사진을 일정에 연결했습니다.");
      } else {
        setPhotos(current => current.filter(item => item.id !== updated.id));
        if (preview?.id === updated.id) setPreview(null);
        notify("일정과 사진의 연결을 해제했습니다.");
      }
      onChanged?.();
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "사진 연결을 변경하지 못했습니다.");
    } finally { setBusyId(null); }
  }

  return <section className="event-photos" aria-labelledby={`event-photos-${event.id}`}>
    <div className="event-photos-head">
      <h4 id={`event-photos-${event.id}`}><ImageIcon size={16} /> 이 일정의 사진 <Pill>{photos.length}장</Pill></h4>
      <div className="event-photos-actions">
        <button type="button" className="secondary-button small" onClick={() => void openPicker()} aria-expanded={candidates !== null}><Link2 size={14} /> 내 사진 연결</button>
        <button type="button" className="secondary-button small" disabled={uploading} onClick={() => inputRef.current?.click()}><ImagePlus size={14} /> {uploading ? "업로드 중..." : "사진 추가"}</button>
        <input ref={inputRef} className="sr-only" type="file" accept={PHOTO_ACCEPT} multiple tabIndex={-1} aria-label="이 일정에 올릴 사진" onChange={upload} />
      </div>
    </div>
    {candidates !== null && <div className="event-photos-picker">
      <p>{day}에 내가 올린 사진 중 이 일정에 연결할 사진을 고르세요.</p>
      {candidates.length ? <div className="event-photos-grid">{candidates.map(photo => <button key={photo.id} type="button" className="event-photo-thumb" disabled={Boolean(busyId)} onClick={() => void link(photo, event.id)} aria-label={`${localTime(photo.createdAt)}에 올린 사진 연결`}><img src={photo.thumbnailUrl} alt="" loading="lazy" /><span><Link2 size={11} /> 연결</span></button>)}</div>
        : <p className="event-photos-empty">연결할 수 있는 내 사진이 없어요.</p>}
    </div>}
    {preview && <div className="event-photo-preview"><img src={preview.imageUrl} alt={`${preview.uploaderNickname}님이 올린 사진`} /><button type="button" className="icon-button" aria-label="크게 보기 닫기" onClick={() => setPreview(null)}><X size={18} /></button></div>}
    {loading ? <Loading /> : error ? <p className="form-error" role="alert">{error}</p> : photos.length ?
      <div className="event-photos-grid">{photos.map(photo => <div key={photo.id} className="event-photo-item">
        <button type="button" className="event-photo-thumb" onClick={() => setPreview(photo)} aria-label={`${photo.uploaderNickname}님의 사진 크게 보기`}><img src={photo.thumbnailUrl} alt={`${photo.uploaderNickname}님이 올린 사진`} loading="lazy" /><span><UserRound size={11} /> {photo.uploaderNickname}</span></button>
        {photo.userId === user.id && <button type="button" className="event-photo-unlink" disabled={Boolean(busyId)} onClick={() => void link(photo, null)} aria-label="이 사진의 일정 연결 해제" title="연결 해제"><Unlink size={12} /></button>}
      </div>)}</div>
      : <p className="event-photos-empty">아직 이 일정에 연결된 사진이 없어요.</p>}
  </section>;
}

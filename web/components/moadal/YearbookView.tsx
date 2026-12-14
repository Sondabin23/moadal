"use client";

import { useCallback, useEffect, useState } from "react";
import { BookHeart, CalendarDays, Camera, ChevronLeft, Images, MapPin, PartyPopper, UsersRound } from "lucide-react";
import { api, formatDate } from "@/lib/client/api";
import { EVENT_CATEGORY_LABELS } from "@/lib/calendar-options";
import type { Photo, Team, Yearbook, YearbookMonth } from "./types";
import { Empty, Loading, Modal, Pill } from "./ui";

const MONTH_NAMES = Array.from({ length: 12 }, (_, index) => `${index + 1}월`);

/** The year-end album: one tab per year with a summary, a cover per month and the highlights. */
export default function YearbookView({ team, notify }: { team: Team; notify: (message: string) => void }) {
  const [book, setBook] = useState<Yearbook | null>(null);
  const [loading, setLoading] = useState(true);
  const [month, setMonth] = useState<YearbookMonth | null>(null);
  const [monthPhotos, setMonthPhotos] = useState<Photo[] | null>(null);
  const [monthTruncated, setMonthTruncated] = useState(false);
  const [viewing, setViewing] = useState<Photo | null>(null);
  const offset = new Date().getTimezoneOffset();

  const load = useCallback(async (year?: number) => {
    setLoading(true);
    try {
      setBook(await api<Yearbook>(`/teams/${team.id}/yearbook?offsetMinutes=${offset}${year ? `&year=${year}` : ""}`));
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "추억 앨범을 불러오지 못했습니다.");
    } finally { setLoading(false); }
  }, [team.id, offset, notify]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function openMonth(item: YearbookMonth) {
    if (!book?.year || !item.photoCount) return;
    setMonth(item); setMonthPhotos(null); setViewing(null);
    try {
      const result = await api<{ photos: Photo[]; truncated: boolean }>(`/teams/${team.id}/yearbook?offsetMinutes=${offset}&year=${book.year}&month=${item.month}`);
      setMonthPhotos(result.photos); setMonthTruncated(result.truncated);
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "사진을 불러오지 못했습니다.");
      setMonth(null);
    }
  }

  const summary = book?.summary;
  return <div className="page-content yearbook">
    <div className="page-heading"><div><span className="eyebrow">YEAR IN MEMORIES</span><h1>추억 앨범</h1><p>{team.name}의 한 해를 연도별로 돌아봐요.</p></div>{book?.year && <Pill>{book.year}년</Pill>}</div>
    {book && book.years.length > 0 && <div className="year-tabs" role="tablist" aria-label="연도 선택">{book.years.map(year => <button key={year} type="button" role="tab" aria-selected={book.year === year} className={book.year === year ? "active" : ""} disabled={loading} onClick={() => void load(year)}>{year}</button>)}</div>}
    {loading && !book ? <Loading /> : !book || book.year === null || !summary ? <section className="surface-card"><Empty icon={<BookHeart size={28} />} title="아직 모인 추억이 없어요" text="사진을 올리거나 일정을 기록하면 연도별 추억 앨범이 만들어져요." /></section> : <>
      <section className={`surface-card yearbook-summary${loading ? " is-loading" : ""}`} aria-busy={loading}>
        <div className="section-head"><div><span className="eyebrow">{book.year} RECAP</span><h2>{book.year}년의 우리</h2></div></div>
        <div className="yearbook-stats">
          <div><Camera size={18} /><strong>{summary.photoCount.toLocaleString("ko-KR")}</strong><span>함께 모은 사진</span></div>
          <div><CalendarDays size={18} /><strong>{summary.eventCount.toLocaleString("ko-KR")}</strong><span>지나온 일정</span></div>
          <div><MapPin size={18} /><strong>{summary.tripCount}</strong><span>여행</span></div>
          <div><UsersRound size={18} /><strong>{summary.meetingCount}</strong><span>모임</span></div>
          <div><PartyPopper size={18} /><strong>{summary.anniversaryCount}</strong><span>기념일</span></div>
        </div>
        <div className="yearbook-facts">
          {summary.busiestMonth && <p>사진이 가장 많았던 달은 <strong>{summary.busiestMonth}월</strong>이에요.</p>}
          {summary.contributors.length > 0 && <p>추억을 가장 많이 남긴 팀원: {summary.contributors.map((person, index) => <span key={`${person.nickname}-${index}`} className="yearbook-contributor">{person.nickname} <small>{person.photoCount}장</small></span>)}</p>}
        </div>
      </section>
      <section className="surface-card"><div className="section-head"><div><span className="eyebrow">MONTH BY MONTH</span><h2>달마다 한 장</h2></div></div>
        <div className="yearbook-months">{book.months.map(item => <button key={item.month} type="button" className={`yearbook-month${item.cover ? "" : " empty"}`} disabled={!item.photoCount} onClick={() => void openMonth(item)} aria-label={`${MONTH_NAMES[item.month - 1]} 사진 ${item.photoCount}장${item.eventCount ? `, 일정 ${item.eventCount}개` : ""}`}>
          {item.cover ? <img src={item.cover.thumbnailUrl} alt="" loading="lazy" /> : <span className="yearbook-month-empty"><Images size={20} /></span>}
          <span className="yearbook-month-label"><strong>{MONTH_NAMES[item.month - 1]}</strong><small>{item.photoCount ? `사진 ${item.photoCount}장` : "사진 없음"}{item.eventCount ? ` · 일정 ${item.eventCount}` : ""}</small></span>
        </button>)}</div>
      </section>
      <section className="surface-card"><div className="section-head"><div><span className="eyebrow">HIGHLIGHTS</span><h2>여행 · 모임 · 기념일</h2></div><Pill>{book.highlights.length}개</Pill></div>
        {book.highlights.length ? <ol className="yearbook-timeline">{book.highlights.map(event => <li key={`${event.id}-${event.startAt}`}>
          <span className="yearbook-dot" aria-hidden="true" />
          <div className="yearbook-event">
            <div><small>{formatDate(event.allDay ? `${event.startAt.slice(0, 10)}T12:00:00` : event.startAt, { month: "long", day: "numeric", weekday: "short" })} · {EVENT_CATEGORY_LABELS[event.category] ?? event.category}{event.recurring ? " · 반복" : ""}</small><strong>{event.title}</strong><span>{event.authorNickname}{event.photoCount ? ` · 연결된 사진 ${event.photoCount}장` : ""}</span></div>
            {event.cover && <img src={event.cover.thumbnailUrl} alt={`${event.title} 사진`} loading="lazy" />}
          </div>
        </li>)}</ol> : <p className="team-card-note">이 해에 기록된 여행·모임·기념일이 아직 없어요.</p>}
      </section>
    </>}
    {month && book?.year && <Modal title={`${book.year}년 ${month.month}월의 사진`} wide onClose={() => { setMonth(null); setViewing(null); }}>
      {viewing ? <div className="yearbook-viewer">
        <button type="button" className="text-link" onClick={() => setViewing(null)}><ChevronLeft size={16} /> 목록으로</button>
        <img src={viewing.imageUrl} alt={`${viewing.uploaderNickname}님이 올린 사진`} />
        <p>{viewing.uploaderNickname} · {formatDate(viewing.calendarDate ? `${viewing.calendarDate}T12:00:00` : viewing.createdAt, { month: "long", day: "numeric" })}</p>
      </div> : monthPhotos === null ? <Loading /> : <>
        <div className="photo-grid yearbook-month-grid">{monthPhotos.map(photo => <button key={photo.id} type="button" className="photo-tile" onClick={() => setViewing(photo)}><img src={photo.thumbnailUrl} alt={`${photo.uploaderNickname}님이 올린 사진`} loading="lazy" /></button>)}</div>
        {monthTruncated && <p className="team-card-note">앞의 {monthPhotos.length}장만 보여드려요. 나머지는 앨범에서 볼 수 있어요.</p>}
      </>}
    </Modal>}
  </div>;
}

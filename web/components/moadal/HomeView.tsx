"use client";

import { useEffect, useState } from "react";
import { ArrowRight, CalendarDays, Camera, History, Plus, Settings2, Sparkles, UsersRound } from "lucide-react";
import { api, formatDate, localDate } from "@/lib/client/api";
import type { EventItem, MemoryGroup, Photo, Team, User, View } from "./types";
import { Empty, Loading, Pill } from "./ui";

export default function HomeView({ team, user, navigate, notify }: { team: Team; user: User; navigate: (view: View) => void; notify: (message: string) => void }) {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [loading, setLoading] = useState(true);
  const [mountedAt] = useState(() => Date.now());
  const [memories, setMemories] = useState<MemoryGroup[]>([]);
  useEffect(() => {
    let live = true;
    const now = new Date();
    // Memories are a bonus: a failure leaves the card hidden instead of showing an error.
    api<{ memories: MemoryGroup[] }>(`/teams/${team.id}/memories?date=${localDate(now.toISOString())}&offsetMinutes=${now.getTimezoneOffset()}`)
      .then(result => { if (live) setMemories(result.memories); })
      .catch(() => { if (live) setMemories([]); });
    return () => { live = false; };
  }, [team.id]);
  useEffect(() => {
    let live = true;
    api<{ upcomingEvents: EventItem[]; recentPhotos: Photo[] }>(`/teams/${team.id}/home`)
      .then(result => { if (live) { setEvents(result.upcomingEvents); setPhotos(result.recentPhotos); } })
      .catch(cause => notify(cause instanceof Error ? cause.message : "데이터를 불러오지 못했습니다. 다시 시도해주세요."))
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [team.id, notify]);
  const upcoming = events.filter(event => new Date(event.endAt).getTime() >= mountedAt).sort((a, b) => +new Date(a.startAt) - +new Date(b.startAt)).slice(0, 3);
  const recent = photos.slice().sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)).slice(0, 4);
  const today = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", weekday: "long" }).format(new Date());

  return <div className="page-content"><div className="page-heading home-heading"><div><span className="eyebrow">OUR TEAM SPACE</span><h1>안녕하세요, {user.nickname}님 <span className="wave">✳</span></h1><p>{today} · <strong>{team.name}</strong>의 하루를 함께 모아봐요.</p></div><Pill>현재 팀 · {team.name}</Pill></div>
    <section className="hero-card"><div className="hero-copy"><span className="hero-kicker"><Sparkles size={16} /> 함께 만드는 우리 팀의 기록</span><h2>이번 주의 순간도<br />모아달에 차곡차곡.</h2><p>일정부터 추억까지, 팀의 모든 이야기를 한곳에서 만나보세요.</p><div className="hero-actions"><button className="hero-button" onClick={() => navigate("calendar")}>일정 확인하기 <ArrowRight size={17} /></button><button className="hero-link" onClick={() => navigate("album")}>앨범 보기</button></div></div><div className="hero-art" aria-hidden="true"><div className="hero-circle c1" /><div className="hero-circle c2" /><div className="hero-calendar"><span>OCTOBER</span><div className="hero-calendar-lines"><b /><b /><b /><b /><b /><b /><b /><b /><b /></div><i /></div><div className="hero-photo"><div className="hero-photo-sun" /><div className="hero-photo-hill" /></div><div className="hero-star">✳</div></div></section>
    {memories.length > 0 && <section className="surface-card memories-card" aria-labelledby="memories-title"><div className="section-head"><div><span className="eyebrow">ON THIS DAY</span><h2 id="memories-title"><History size={18} /> 지난 오늘의 추억</h2></div></div>
      <div className="memory-groups">{memories.map(group => <div key={group.yearsAgo} className="memory-group">
        <div className="memory-label"><strong>{group.yearsAgo}년 전 오늘</strong><small>{formatDate(`${group.date}T12:00:00`, { year: "numeric", month: "long", day: "numeric", weekday: "short" })}</small></div>
        {group.events.length > 0 && <div className="memory-events">{group.events.map(event => <button key={event.id} type="button" onClick={() => navigate("calendar")}><CalendarDays size={14} /> <strong>{event.title}</strong><small>{event.allDay ? "종일" : formatDate(event.startAt, { hour: "numeric", minute: "2-digit" })} · {event.authorNickname}</small></button>)}</div>}
        {group.photos.length > 0 && <div className="memory-photos">{group.photos.slice(0, 6).map(photo => <button key={photo.id} type="button" onClick={() => navigate("album")} aria-label={`${group.yearsAgo}년 전 ${photo.uploaderNickname}님의 사진`}><img src={photo.thumbnailUrl} alt="" loading="lazy" /></button>)}{group.photos.length > 6 && <span className="memory-more">+{group.photos.length - 6}</span>}</div>}
      </div>)}</div>
    </section>}
    <div className="quick-grid"><button onClick={() => navigate("calendar")}><span className="quick-icon lavender"><CalendarDays size={23} /></span><span><strong>공유 캘린더</strong><small>우리 팀의 일정을 한눈에</small></span><ArrowRight size={18} /></button><button onClick={() => navigate("album")}><span className="quick-icon peach"><Camera size={23} /></span><span><strong>공유 앨범</strong><small>함께한 순간을 차곡차곡</small></span><ArrowRight size={18} /></button><button onClick={() => navigate("team")}><span className="quick-icon mint"><UsersRound size={23} /></span><span><strong>팀 관리</strong><small>팀원과 초대 코드 확인</small></span><ArrowRight size={18} /></button><button onClick={() => navigate("profile")}><span className="quick-icon sand"><Settings2 size={23} /></span><span><strong>마이페이지</strong><small>내 정보와 참여 팀 보기</small></span><ArrowRight size={18} /></button></div>
    <div className="home-grid"><section className="surface-card"><div className="section-head"><div><span className="eyebrow">UPCOMING</span><h2>다가오는 일정</h2></div><button className="text-link" onClick={() => navigate("calendar")}>전체 보기 <ArrowRight size={16} /></button></div>{loading ? <Loading /> : upcoming.length ? <div className="event-preview-list">{upcoming.map(event => { const displayDate = new Date(event.allDay ? `${event.startAt.slice(0, 10)}T12:00:00` : event.startAt); return <button key={event.id} className="event-preview" onClick={() => navigate("calendar")}><div className="date-chip"><strong>{displayDate.getDate()}</strong><small>{new Intl.DateTimeFormat("ko-KR", { month: "short" }).format(displayDate)}</small></div><div><strong>{event.title}</strong><small>{event.allDay ? "종일" : formatDate(event.startAt, { hour: "numeric", minute: "2-digit" })} · {event.authorNickname}</small></div><ArrowRight size={17} /></button>; })}</div> : <Empty icon={<CalendarDays size={26} />} title="아직 예정된 일정이 없어요" text="첫 일정을 등록해 팀의 하루를 계획해보세요." action={<button className="secondary-button" onClick={() => navigate("calendar")}><Plus size={16} /> 일정 만들기</button>} />}</section>
      <section className="surface-card"><div className="section-head"><div><span className="eyebrow">RECENT MOMENTS</span><h2>최근 사진</h2></div><button className="text-link" onClick={() => navigate("album")}>앨범 보기 <ArrowRight size={16} /></button></div>{loading ? <Loading /> : recent.length ? <div className="recent-photos">{recent.map(photo => <button key={photo.id} onClick={() => navigate("album")} aria-label={`${photo.uploaderNickname}님의 사진`}><img src={photo.thumbnailUrl} alt="최근 팀 사진" /><span>{localDate(photo.createdAt)}</span></button>)}</div> : <Empty icon={<Camera size={26} />} title="첫 사진을 기다리고 있어요" text="함께한 순간을 업로드하고 추억을 나눠보세요." action={<button className="secondary-button" onClick={() => navigate("album")}><Plus size={16} /> 사진 올리기</button>} />}</section></div>
  </div>;
}

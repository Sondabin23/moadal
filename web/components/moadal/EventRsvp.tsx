"use client";

import { useEffect, useState } from "react";
import { Check, CircleHelp, UsersRound, X } from "lucide-react";
import { api, json } from "@/lib/client/api";
import type { EventItem, Team } from "./types";

type RsvpStatus = "yes" | "no" | "maybe";
type RsvpSummary = {
  occurrenceAt: number;
  mine: RsvpStatus | null;
  counts: Record<RsvpStatus, number>;
  responses: { userId: string; nickname: string; status: RsvpStatus }[];
  memberCount: number;
};

const OPTIONS: { status: RsvpStatus; label: string; icon: typeof Check }[] = [
  { status: "yes", label: "참석", icon: Check },
  { status: "maybe", label: "미정", icon: CircleHelp },
  { status: "no", label: "불참", icon: X },
];

/** Meetings and trips ask every member whether they are coming (EVT-RSVP). */
export function eventTakesRsvp(event: EventItem): boolean {
  return event.category === "meeting" || event.category === "trip";
}

export default function EventRsvp({ team, event, notify }: { team: Team; event: EventItem; notify: (message: string) => void }) {
  const repeating = Boolean(event.recurrence && event.recurrence !== "none");
  const occurrenceAt = repeating ? Date.parse(event.startAt) : 0;
  const base = `/teams/${team.id}/events/${encodeURIComponent(event.id)}/rsvp`;
  const [data, setData] = useState<RsvpSummary | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api<RsvpSummary>(`${base}${repeating ? `?occurrence=${occurrenceAt}` : ""}`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) { setData(result); setError(""); } })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "참석 여부를 불러오지 못했습니다."); });
    return () => controller.abort();
  }, [base, repeating, occurrenceAt]);

  async function answer(status: RsvpStatus) {
    if (busy || !data) return;
    setBusy(true);
    try {
      const next = data.mine === status ? null : status;
      setData(await api<RsvpSummary>(base, json("PUT", repeating ? { status: next, occurrenceAt } : { status: next })));
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "참석 여부를 저장하지 못했습니다.");
    } finally { setBusy(false); }
  }

  const answered = data ? data.counts.yes + data.counts.no + data.counts.maybe : 0;
  return <section className="event-rsvp" aria-label="참석 여부">
    <div className="event-rsvp-head">
      <h4><UsersRound size={15} /> 참석 여부</h4>
      {data && <small>{data.memberCount}명 중 {answered}명 응답{repeating ? " · 이번 회차" : ""}</small>}
    </div>
    {error ? <p className="event-rsvp-error">{error}</p> : <>
      <div className="event-rsvp-options" role="group" aria-label="내 참석 여부">
        {OPTIONS.map(({ status, label, icon: Icon }) => <button key={status} type="button"
          className={`event-rsvp-option event-rsvp-${status}${data?.mine === status ? " is-selected" : ""}`}
          aria-pressed={data?.mine === status} disabled={busy || !data} onClick={() => answer(status)}>
          <Icon size={15} /> {label} <span>{data?.counts[status] ?? 0}</span>
        </button>)}
      </div>
      {data && data.responses.length > 0 && <ul className="event-rsvp-list">
        {data.responses.map(response => <li key={response.userId} className={`event-rsvp-${response.status}`}>
          {response.nickname} <span>{OPTIONS.find(option => option.status === response.status)?.label}</span>
        </li>)}
      </ul>}
    </>}
  </section>;
}

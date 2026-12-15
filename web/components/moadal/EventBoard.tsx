"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Check, ListChecks, MessageCircle, Pencil, Plus, Send, Trash2, Wallet, X } from "lucide-react";
import { api, formatDate, json } from "@/lib/client/api";
import type { EventItem, Member, Team, User } from "./types";

type Tab = "comments" | "checklist" | "expenses";
type EventComment = { id: string; userId: string; authorNickname: string; content: string; createdAt: string; updatedAt: string };
type ChecklistItem = { id: string; title: string; assigneeId: string | null; assigneeNickname: string | null; done: boolean; doneByNickname: string | null; createdBy: string; canDelete: boolean };
type ExpenseBoard = {
  expenses: { id: string; title: string; amount: number; payerId: string; payerNickname: string; participants: { userId: string; nickname: string }[]; createdAt: string; canDelete: boolean }[];
  total: number;
  people: { userId: string; nickname: string; isMember: boolean; paid: number; owed: number; balance: number }[];
  transfers: { fromUserId: string; fromNickname: string; toUserId: string; toNickname: string; amount: number }[];
};

const won = (value: number) => `${value.toLocaleString("ko-KR")}원`;
const memberName = (member: Member) => member.teamNickname || member.nickname;
const errorText = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback;

/** Expense splitting suits gatherings and trips; comments and the checklist suit any event. */
export function eventTakesExpenses(event: EventItem): boolean {
  return event.category === "meeting" || event.category === "trip";
}

/** Comments, a shared checklist and expense splitting under an event (EVT-CMT, EVT-TODO, EVT-COST). */
export default function EventBoard({ team, event, user, notify }: { team: Team; event: EventItem; user: User; notify: (message: string) => void }) {
  const base = `/teams/${team.id}/events/${encodeURIComponent(event.id)}`;
  const withExpenses = eventTakesExpenses(event);
  const [tab, setTab] = useState<Tab>("comments");
  const [members, setMembers] = useState<Member[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    api<{ members: Member[] }>(`/teams/${team.id}/members`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setMembers(result.members); })
      .catch(() => { /* The pickers fall back to "me" only. */ });
    return () => controller.abort();
  }, [team.id]);

  const tabs: { id: Tab; label: string; icon: typeof MessageCircle }[] = [
    { id: "comments", label: "댓글", icon: MessageCircle },
    { id: "checklist", label: "준비물·할 일", icon: ListChecks },
    ...(withExpenses ? [{ id: "expenses" as const, label: "비용 정산", icon: Wallet }] : []),
  ];
  return <section className="event-board" aria-label="일정 함께 쓰기">
    <div className="event-board-tabs" role="tablist">
      {tabs.map(({ id, label, icon: Icon }) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}><Icon size={15} /> {label}</button>)}
    </div>
    <div role="tabpanel">
      {tab === "comments" && <EventComments base={base} user={user} isOwner={team.role === "OWNER"} notify={notify} />}
      {tab === "checklist" && <EventChecklist base={base} members={members} notify={notify} />}
      {tab === "expenses" && withExpenses && <EventExpenses base={base} members={members} user={user} notify={notify} />}
    </div>
  </section>;
}

function EventComments({ base, user, isOwner, notify }: { base: string; user: User; isOwner: boolean; notify: (message: string) => void }) {
  const [comments, setComments] = useState<EventComment[] | null>(null);
  const [total, setTotal] = useState(0);
  const [input, setInput] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api<{ comments: EventComment[]; totalCount: number }>(`${base}/comments`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) { setComments(result.comments); setTotal(result.totalCount); } })
      .catch(cause => { if (!controller.signal.aborted) { setComments([]); notify(errorText(cause, "댓글을 불러오지 못했습니다.")); } });
    return () => controller.abort();
  }, [base, notify]);

  async function send(eventForm: FormEvent) {
    eventForm.preventDefault();
    const content = input.trim();
    if (!content || busy) return;
    setBusy(true);
    try {
      const { comment } = await api<{ comment: EventComment }>(`${base}/comments`, json("POST", { content }));
      setComments(current => [...(current ?? []), comment]); setTotal(value => value + 1); setInput("");
    } catch (cause) { notify(errorText(cause, "댓글을 남기지 못했습니다.")); }
    finally { setBusy(false); }
  }
  async function saveEdit(id: string) {
    const content = editText.trim();
    if (!content || busy) return;
    setBusy(true);
    try {
      const { comment } = await api<{ comment: EventComment }>(`${base}/comments/${id}`, json("PATCH", { content }));
      setComments(current => (current ?? []).map(item => item.id === id ? comment : item)); setEditId(null);
    } catch (cause) { notify(errorText(cause, "댓글을 고치지 못했습니다.")); }
    finally { setBusy(false); }
  }
  async function remove(id: string) {
    if (busy || !window.confirm("댓글을 삭제할까요?")) return;
    setBusy(true);
    try {
      await api(`${base}/comments/${id}`, json("DELETE"));
      setComments(current => (current ?? []).filter(item => item.id !== id)); setTotal(value => Math.max(0, value - 1));
    } catch (cause) { notify(errorText(cause, "댓글을 삭제하지 못했습니다.")); }
    finally { setBusy(false); }
  }

  if (comments === null) return <p className="event-board-empty">불러오는 중...</p>;
  return <div className="event-comments">
    {total > comments.length && <p className="event-board-note">최근 댓글 {comments.length}개만 보여드려요.</p>}
    {comments.length ? <ul className="event-comment-list">{comments.map(comment => <li key={comment.id}>
      <div className="event-comment-head"><strong>{comment.authorNickname}</strong><small>{formatDate(comment.createdAt, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}{comment.updatedAt !== comment.createdAt ? " · 수정됨" : ""}</small>
        <span className="event-comment-actions">
          {comment.userId === user.id && editId !== comment.id && <button type="button" className="icon-button" aria-label="댓글 수정" disabled={busy} onClick={() => { setEditId(comment.id); setEditText(comment.content); }}><Pencil size={13} /></button>}
          {(comment.userId === user.id || isOwner) && <button type="button" className="icon-button danger-icon" aria-label="댓글 삭제" disabled={busy} onClick={() => void remove(comment.id)}><Trash2 size={13} /></button>}
        </span>
      </div>
      {editId === comment.id ? <div className="event-comment-edit"><textarea value={editText} maxLength={500} rows={2} onChange={change => setEditText(change.target.value)} aria-label="댓글 수정 내용" /><div><button type="button" className="secondary-button small" onClick={() => setEditId(null)}>취소</button><button type="button" className="primary-button small" disabled={busy || !editText.trim()} onClick={() => void saveEdit(comment.id)}>저장</button></div></div>
        : <p>{comment.content}</p>}
    </li>)}</ul> : <p className="event-board-empty">아직 댓글이 없어요. 만날 장소나 시간을 이야기해 보세요.</p>}
    <form className="event-board-form" onSubmit={send}>
      <input value={input} maxLength={500} placeholder="댓글을 입력하세요" aria-label="일정 댓글" onChange={change => setInput(change.target.value)} />
      <button type="submit" className="primary-button small" disabled={busy || !input.trim()} aria-label="댓글 등록"><Send size={15} /></button>
    </form>
  </div>;
}

function EventChecklist({ base, members, notify }: { base: string; members: Member[]; notify: (message: string) => void }) {
  const [items, setItems] = useState<ChecklistItem[] | null>(null);
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api<{ items: ChecklistItem[] }>(`${base}/checklist`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setItems(result.items); })
      .catch(cause => { if (!controller.signal.aborted) { setItems([]); notify(errorText(cause, "체크리스트를 불러오지 못했습니다.")); } });
    return () => controller.abort();
  }, [base, notify]);

  async function run(request: Promise<{ items: ChecklistItem[] }>, fallback: string) {
    setBusy(true);
    try { setItems((await request).items); return true; }
    catch (cause) { notify(errorText(cause, fallback)); return false; }
    finally { setBusy(false); }
  }
  async function add(eventForm: FormEvent) {
    eventForm.preventDefault();
    if (!title.trim() || busy) return;
    const ok = await run(api(`${base}/checklist`, json("POST", { title: title.trim(), assigneeId: assignee || null })), "항목을 추가하지 못했습니다.");
    if (ok) { setTitle(""); setAssignee(""); }
  }

  if (items === null) return <p className="event-board-empty">불러오는 중...</p>;
  const done = items.filter(item => item.done).length;
  return <div className="event-checklist">
    {items.length > 0 && <div className="event-checklist-progress"><span style={{ width: `${Math.round(done / items.length * 100)}%` }} /><small>{items.length}개 중 {done}개 완료</small></div>}
    {items.length ? <ul className="event-checklist-list">{items.map(item => <li key={item.id} className={item.done ? "done" : ""}>
      <button type="button" className="event-check" role="checkbox" aria-checked={item.done} aria-label={`${item.title} ${item.done ? "완료 취소" : "완료"}`} disabled={busy}
        onClick={() => void run(api(`${base}/checklist/${item.id}`, json("PATCH", { done: !item.done })), "항목을 바꾸지 못했습니다.")}>{item.done && <Check size={13} />}</button>
      <div className="event-checklist-main"><span>{item.title}</span>{item.done && item.doneByNickname && <small>{item.doneByNickname} 완료</small>}</div>
      <select value={item.assigneeId ?? ""} disabled={busy} aria-label={`${item.title} 담당자`}
        onChange={change => void run(api(`${base}/checklist/${item.id}`, json("PATCH", { assigneeId: change.target.value || null })), "담당자를 바꾸지 못했습니다.")}>
        <option value="">담당 없음</option>
        {item.assigneeId && !members.some(member => member.userId === item.assigneeId) && <option value={item.assigneeId}>{item.assigneeNickname ?? "나간 팀원"}</option>}
        {members.map(member => <option key={member.userId} value={member.userId}>{memberName(member)}</option>)}
      </select>
      {item.canDelete && <button type="button" className="icon-button danger-icon" aria-label={`${item.title} 삭제`} disabled={busy}
        onClick={() => void run(api(`${base}/checklist/${item.id}`, json("DELETE")), "항목을 삭제하지 못했습니다.")}><X size={14} /></button>}
    </li>)}</ul> : <p className="event-board-empty">챙길 물건이나 할 일을 적어 두면 팀원이 함께 체크할 수 있어요.</p>}
    <form className="event-board-form" onSubmit={add}>
      <input value={title} maxLength={100} placeholder="예: 돗자리, 숙소 예약" aria-label="새 항목" onChange={change => setTitle(change.target.value)} />
      <select value={assignee} onChange={change => setAssignee(change.target.value)} aria-label="새 항목 담당자">
        <option value="">담당 없음</option>
        {members.map(member => <option key={member.userId} value={member.userId}>{memberName(member)}</option>)}
      </select>
      <button type="submit" className="primary-button small" disabled={busy || !title.trim()} aria-label="항목 추가"><Plus size={15} /></button>
    </form>
  </div>;
}

function EventExpenses({ base, members, user, notify }: { base: string; members: Member[]; user: User; notify: (message: string) => void }) {
  const [board, setBoard] = useState<ExpenseBoard | null>(null);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [payer, setPayer] = useState(user.id);
  const [participants, setParticipants] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = participants ?? new Set(members.map(member => member.userId));

  useEffect(() => {
    const controller = new AbortController();
    api<ExpenseBoard>(`${base}/expenses`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setBoard(result); })
      .catch(cause => { if (!controller.signal.aborted) notify(errorText(cause, "비용을 불러오지 못했습니다.")); });
    return () => controller.abort();
  }, [base, notify]);

  function toggle(userId: string) {
    const next = new Set(chosen);
    if (next.has(userId)) next.delete(userId); else next.add(userId);
    setParticipants(next);
  }
  async function add(eventForm: FormEvent) {
    eventForm.preventDefault();
    const value = Number(amount.replace(/[,\s원]/g, ""));
    if (!title.trim() || !Number.isInteger(value) || value < 1) { notify("항목과 금액(원 단위 정수)을 입력해주세요."); return; }
    if (!chosen.size) { notify("나눌 사람을 한 명 이상 골라주세요."); return; }
    setBusy(true);
    try {
      setBoard(await api<ExpenseBoard>(`${base}/expenses`, json("POST", { title: title.trim(), amount: value, payerId: payer, participantIds: [...chosen] })));
      setTitle(""); setAmount(""); setAdding(false);
    } catch (cause) { notify(errorText(cause, "비용을 기록하지 못했습니다.")); }
    finally { setBusy(false); }
  }
  async function remove(id: string, label: string) {
    if (busy || !window.confirm(`'${label}' 비용을 지울까요?`)) return;
    setBusy(true);
    try { setBoard(await api<ExpenseBoard>(`${base}/expenses/${id}`, json("DELETE"))); }
    catch (cause) { notify(errorText(cause, "비용을 지우지 못했습니다.")); }
    finally { setBusy(false); }
  }

  if (!board) return <p className="event-board-empty">불러오는 중...</p>;
  return <div className="event-expenses">
    <div className="event-expense-summary"><div><small>총 지출</small><strong>{won(board.total)}</strong></div><button type="button" className="secondary-button small" onClick={() => setAdding(value => !value)}>{adding ? "닫기" : <><Plus size={14} /> 비용 추가</>}</button></div>
    {adding && <form className="event-expense-form" onSubmit={add}>
      <div className="event-expense-row">
        <input value={title} maxLength={60} placeholder="항목 (예: 저녁 식사)" aria-label="비용 항목" onChange={change => setTitle(change.target.value)} />
        <input value={amount} inputMode="numeric" placeholder="금액" aria-label="금액(원)" onChange={change => setAmount(change.target.value)} />
      </div>
      <label className="event-expense-payer">결제한 사람<select value={payer} onChange={change => setPayer(change.target.value)}>
        {members.length ? members.map(member => <option key={member.userId} value={member.userId}>{memberName(member)}</option>) : <option value={user.id}>나</option>}
      </select></label>
      <fieldset className="event-expense-people"><legend>나눌 사람 ({chosen.size}명)</legend>
        {members.map(member => <label key={member.userId}><input type="checkbox" checked={chosen.has(member.userId)} onChange={() => toggle(member.userId)} />{memberName(member)}</label>)}
      </fieldset>
      <button type="submit" className="primary-button small" disabled={busy}>기록하기</button>
    </form>}
    {board.transfers.length > 0 && <div className="event-settlement"><h5>이렇게 보내면 정산이 끝나요</h5><ul>{board.transfers.map((item, index) => <li key={index}>
      <strong className={item.fromUserId === user.id ? "me" : ""}>{item.fromNickname}</strong> → <strong className={item.toUserId === user.id ? "me" : ""}>{item.toNickname}</strong><span>{won(item.amount)}</span>
    </li>)}</ul><p className="event-board-note">계산만 해 드려요. 실제 송금은 각자 해 주세요.</p></div>}
    {board.expenses.length > 0 && board.transfers.length === 0 && <p className="event-board-note">모두 정산이 끝난 상태예요.</p>}
    {board.expenses.length ? <ul className="event-expense-list">{board.expenses.map(expense => <li key={expense.id}>
      <div><strong>{expense.title}</strong><small>{expense.payerNickname} 결제 · {expense.participants.length}명이 나눔 ({expense.participants.map(person => person.nickname).join(", ")})</small></div>
      <span>{won(expense.amount)}</span>
      {expense.canDelete && <button type="button" className="icon-button danger-icon" aria-label={`${expense.title} 삭제`} disabled={busy} onClick={() => void remove(expense.id, expense.title)}><Trash2 size={13} /></button>}
    </li>)}</ul> : <p className="event-board-empty">식비, 숙소, 교통비처럼 함께 쓴 비용을 기록하면 누가 누구에게 얼마를 보내면 되는지 계산해 드려요.</p>}
    {board.people.length > 0 && <details className="event-expense-people-summary"><summary>사람별 내역</summary><ul>{board.people.map(person => <li key={person.userId}>
      <span>{person.nickname}{person.isMember ? "" : " (나간 팀원)"}</span><small>낸 돈 {won(person.paid)} · 부담 {won(person.owed)}</small><strong className={person.balance > 0 ? "plus" : person.balance < 0 ? "minus" : ""}>{person.balance > 0 ? `+${won(person.balance)}` : person.balance < 0 ? `-${won(-person.balance)}` : "0원"}</strong>
    </li>)}</ul></details>}
  </div>;
}

"use client";

import { X } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

export function Modal({ children, onClose, title, wide = false, className = "" }: { children: ReactNode; onClose: () => void; title: string; wide?: boolean; className?: string }) {
  const dialogRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus({ preventScroll: true });
    return () => previous?.focus({ preventScroll: true });
  }, []);
  function keepFocus(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "Tab") return;
    const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>("button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])") ?? []);
    if (!focusable.length) return;
    if (event.shiftKey && document.activeElement === focusable[0]) { event.preventDefault(); focusable[focusable.length - 1].focus(); }
    else if (!event.shiftKey && document.activeElement === focusable[focusable.length - 1]) { event.preventDefault(); focusable[0].focus(); }
  }
  return <div className="modal-backdrop" onMouseDown={onClose}>
    <section ref={dialogRef} className={`modal-card ${wide ? "modal-wide" : ""} ${className}`} role="dialog" aria-modal="true" aria-label={title} onMouseDown={event => event.stopPropagation()} onKeyDown={keepFocus}>
      <div className="modal-head"><h2>{title}</h2><button ref={closeRef} className="icon-button" aria-label="닫기" onClick={onClose}><X size={20} /></button></div>
      {children}
    </section>
  </div>;
}

export function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return <div className="empty-state"><div className="empty-icon">{icon}</div><h3>{title}</h3><p>{text}</p>{action}</div>;
}

export function Loading() { return <div className="loading-state"><span className="spinner" />불러오는 중...</div>; }

export function Pill({ children, tone = "mint" }: { children: ReactNode; tone?: "mint" | "peach" | "gray" }) { return <span className={`pill pill-${tone}`}>{children}</span>; }

"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

const TRIGGER_DISTANCE = 66;
const MAX_DISTANCE = 96;

/** Refresh the active view after a deliberate downward pull at the top of the page. */
export function usePullToRefresh(
  targetRef: RefObject<HTMLElement | null>,
  onRefresh: () => Promise<void>,
  enabled: boolean,
) {
  const [distance, setDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const refreshRef = useRef(onRefresh);
  const refreshingRef = useRef(false);

  useEffect(() => { refreshRef.current = onRefresh; }, [onRefresh]);

  useEffect(() => {
    const target = targetRef.current;
    if (!target || !enabled) return;
    let startX = 0;
    let startY = 0;
    let dragging = false;
    let active = false;
    let pullDistance = 0;

    function atPageTop() {
      return (document.scrollingElement?.scrollTop ?? window.scrollY) <= 2;
    }

    function onStart(event: TouchEvent) {
      const origin = event.target;
      if (refreshingRef.current || event.touches.length !== 1 || !atPageTop() ||
        !(origin instanceof Element) || origin.closest("[role='dialog'],input,textarea,select,[contenteditable='true']")) {
        active = false;
        return;
      }
      startX = event.touches[0].clientX;
      startY = event.touches[0].clientY;
      dragging = false;
      active = true;
      pullDistance = 0;
    }

    function onMove(event: TouchEvent) {
      if (!active || event.touches.length !== 1) return;
      const deltaX = event.touches[0].clientX - startX;
      const deltaY = event.touches[0].clientY - startY;
      if (!dragging && (deltaY < 12 || Math.abs(deltaX) > deltaY * 0.65 || !atPageTop())) return;
      dragging = true;
      if (deltaY <= 0) { pullDistance = 0; setDistance(0); return; }
      event.preventDefault();
      pullDistance = Math.min(MAX_DISTANCE, deltaY * 0.48);
      setDistance(pullDistance);
    }

    function onEnd() {
      if (!active) return;
      active = false;
      setDistance(0);
      if (!dragging || pullDistance < TRIGGER_DISTANCE || refreshingRef.current) return;
      refreshingRef.current = true;
      setRefreshing(true);
      void refreshRef.current().catch(() => {
        // The parent view presents the refresh error.
      }).finally(() => {
        refreshingRef.current = false;
        setRefreshing(false);
      });
    }

    function onCancel() {
      active = false;
      dragging = false;
      pullDistance = 0;
      setDistance(0);
    }

    target.addEventListener("touchstart", onStart, { passive: true });
    target.addEventListener("touchmove", onMove, { passive: false });
    target.addEventListener("touchend", onEnd);
    target.addEventListener("touchcancel", onCancel);
    return () => {
      target.removeEventListener("touchstart", onStart);
      target.removeEventListener("touchmove", onMove);
      target.removeEventListener("touchend", onEnd);
      target.removeEventListener("touchcancel", onCancel);
    };
  }, [targetRef, enabled]);

  return { distance, refreshing, ready: distance >= TRIGGER_DISTANCE };
}

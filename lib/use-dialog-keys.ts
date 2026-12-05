"use client";

import { useEffect, useRef } from "react";

/** While `open`, Escape calls `close`, focus moves into the dialog, and focus returns to the opener on close. */
export function useDialogKeys(open: boolean, close: () => void) {
  const closeRef = useRef(close);
  useEffect(() => { closeRef.current = close; });
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const raf = requestAnimationFrame(() => {
      const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"]');
      dialogs[dialogs.length - 1]?.querySelector<HTMLElement>("button, a[href], input, textarea, select")?.focus();
    });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
      opener?.focus?.();
    };
  }, [open]);
}

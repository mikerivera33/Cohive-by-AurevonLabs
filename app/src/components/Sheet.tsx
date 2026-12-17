import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

interface SheetProps {
  open: boolean;
  onClose: () => void;
  /** Accessible name of the dialog. */
  label: string;
  /** Accessible name of the backdrop's close button. */
  closeLabel: string;
  children: ReactNode;
  /** z-index over the tab bar; a sheet opened from a sheet sits higher. */
  z?: number;
}

/**
 * The Cohive bottom sheet: Escape closes, Tab stays inside, focus returns to
 * whatever opened it, and the backdrop is a real button.
 */
export function Sheet({ open, onClose, label, closeLabel, children, z = 50 }: SheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    sheetRef.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab' || !sheetRef.current) return;
      const focusables = sheetRef.current.querySelectorAll<HTMLElement>(
        'button:not(:disabled), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (opener && document.contains(opener)) opener.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      style={{ position: 'absolute', inset: 0, zIndex: z, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label={closeLabel}
        style={{
          position: 'absolute',
          inset: 0,
          background: 'rgba(4,7,14,.6)',
          backdropFilter: 'blur(3px)',
          WebkitBackdropFilter: 'blur(3px)',
          border: 'none',
          padding: 0,
          cursor: 'pointer',
          animation: 'cvfade .2s ease both',
        }}
      />
      <div ref={sheetRef} tabIndex={-1} className="cvSheet">
        <div style={{ width: 38, height: 4, borderRadius: 99, background: 'var(--lineB)', margin: '0 auto 16px' }} />
        {children}
      </div>
    </div>
  );
}

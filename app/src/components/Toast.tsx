export function Toast({ message }: { message: string }) {
  if (!message) return null;
  // Centre with a full-width flex row rather than translateX(-50%): the pop-in
  // animation sets `transform`, which used to cancel the centring and push long
  // toasts off the right edge of a phone screen.
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 104,
        zIndex: 60,
        display: 'flex',
        justifyContent: 'center',
        padding: '0 18px',
        pointerEvents: 'none',
      }}
    >
      <div
        role="status"
        aria-live="polite"
        className="grot"
        style={{
          maxWidth: '100%',
          background: 'rgba(14, 26, 50, 0.86)',
          border: '1px solid var(--lineB)',
          color: '#EAF2FF',
          borderRadius: 22,
          padding: '12px 20px',
          fontWeight: 600,
          fontSize: 12,
          lineHeight: 1.4,
          textAlign: 'center',
          boxShadow: 'var(--shadow)',
          backdropFilter: 'blur(18px)',
          WebkitBackdropFilter: 'blur(18px)',
          animation: 'cvpop .35s cubic-bezier(.2,.85,.25,1.1) both',
        }}
      >
        {message}
      </div>
    </div>
  );
}

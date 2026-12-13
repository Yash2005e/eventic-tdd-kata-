import { lazy, Suspense, useEffect, useState } from 'react';

const SeatView = lazy(() => import('./SeatView'));

function Overlay({ label, onClose, children }) {
  useEffect(() => {
    const esc = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/70 backdrop-blur-sm p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}
        className="pop w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-rose-500/30 bg-slate-900 p-5 space-y-3">
        {children}
      </div>
    </div>
  );
}

export function LogoutDialog({ onYes, onNo }) {
  return (
    <Overlay label="Log out" onClose={onNo}>
      <h2 className="text-lg font-bold">Logging out?</h2>
      <div className="flex justify-end gap-2">
        <button type="button" autoFocus onClick={onNo} className="px-4 py-2 rounded-xl bg-slate-800 text-sm">No</button>
        <button type="button" onClick={onYes} className="px-4 py-2 rounded-xl bg-rose-600 text-sm font-semibold">Yes</button>
      </div>
    </Overlay>
  );
}

export function EventDialog({ event, poster, price, qty, onQty, canBook, onBook, onClose }) {
  const [view, setView] = useState(false);
  return (
    <Overlay label={event.name} onClose={onClose}>
      <img src={poster} alt="" className="h-44 w-full rounded-xl object-cover" />
      <h2 className="text-xl font-bold">{event.name}</h2>
      <p className="text-sm text-slate-400">{event.venue}, {new Date(event.date_time).toLocaleString()}</p>
      <p className="text-sm text-slate-300 whitespace-pre-line">
        {event.description || 'The organiser has not added a description yet.'}
      </p>
      {view ? (
        <Suspense fallback={<p className="text-xs text-slate-400">Loading 3D view…</p>}><SeatView /></Suspense>
      ) : (
        <button type="button" onClick={() => setView(true)} className="w-full py-2 rounded-xl border border-orange-500/40 text-sm text-orange-300">
          Preview the view in 3D
        </button>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-lg font-bold">{price}</span>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-slate-800 text-sm">Close</button>
          {canBook && (
            <>
              <input type="number" aria-label="Tickets" min="1" max={event.seats_available} value={qty}
                onChange={(e) => onQty(Math.max(1, Number(e.target.value)))}
                className="w-16 rounded-lg bg-slate-950 border border-slate-700 text-center text-sm" />
              <button type="button" onClick={onBook} className="px-5 py-2 rounded-xl bg-rose-600 text-sm font-semibold">Book</button>
            </>
          )}
        </div>
      </div>
    </Overlay>
  );
}

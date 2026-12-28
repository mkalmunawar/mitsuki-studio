import React, { useEffect, useState } from 'react';
import { BookmarkPlus, Pause, Play, Square, X } from 'lucide-react';
import { formatTimestamp } from '../services/format';
import type { RuntimeMessage, SessionStateSnapshot } from '../services/types';

interface FloatingControlBarProps {
  compact?: boolean;
}

export const FloatingControlBar: React.FC<FloatingControlBarProps> = ({
  compact = false,
}) => {
  const [session, setSession] = useState<SessionStateSnapshot | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    chrome.runtime
      .sendMessage({ type: 'GET_SESSION_STATE' } satisfies RuntimeMessage)
      .then((res) => {
        if (res) setSession(res as SessionStateSnapshot);
      })
      .catch(() => {});

    const listener = (msg: RuntimeMessage) => {
      if (msg.type === 'SESSION_STATE_CHANGED') {
        setSession(msg.payload);
      } else if (msg.type === 'STEP_COUNT_UPDATED') {
        setSession((prev) =>
          prev ? { ...prev, stepCount: msg.payload.stepCount } : prev,
        );
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  useEffect(() => {
    if (!session || session.status === 'idle' || !session.startedAt) {
      setElapsedMs(0);
      return;
    }

    const compute = () => {
      const now = session.pausedAt ?? Date.now();
      setElapsedMs(Math.max(0, now - session.startedAt! - session.totalPausedMs));
    };
    compute();

    if (session.status === 'paused') return;
    const id = window.setInterval(compute, 500);
    return () => window.clearInterval(id);
  }, [session]);

  const send = (type: RuntimeMessage['type']) => {
    chrome.runtime
      .sendMessage({ type } as RuntimeMessage)
      .then((res) => {
        if (res && typeof res === 'object' && 'session' in res && res.session) {
          setSession(res.session as SessionStateSnapshot);
        }
      })
      .catch(() => {});
  };

  if (!session || session.status === 'idle') {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white p-4 text-center shadow-sm">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-slate-300" />
          Mitsuki — Siap Merekam
        </div>
        <p className="text-xs text-slate-500">
          Mulai rekaman dari Popup ekstensi atau tekan{' '}
          <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px]">
            Alt+Shift+R
          </kbd>
          .
        </p>
        <button
          type="button"
          onClick={() => send('OPEN_STUDIO')}
          className="mt-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
        >
          Buka Mitsuki Studio
        </button>
      </div>
    );
  }

  const isPaused = session.status === 'paused';

  return (
    <div
      className={`flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900 text-white shadow-lg ${
        compact ? 'px-3 py-2' : 'flex-col gap-3 p-4'
      }`}
    >
      <div className="flex items-center gap-2.5">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold tracking-wide ${
            isPaused
              ? 'bg-amber-500/20 text-amber-300'
              : 'bg-rose-500/20 text-rose-300'
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              isPaused ? 'bg-amber-400' : 'animate-pulse bg-rose-500'
            }`}
          />
          {isPaused ? 'PAUSED' : 'REC'}
        </span>

        <span className="font-mono text-sm font-semibold tabular-nums">
          {formatTimestamp(elapsedMs)}
        </span>

        <span className="rounded-md bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
          {session.stepCount} steps
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          title={isPaused ? 'Lanjutkan (Alt+Shift+P)' : 'Jeda (Alt+Shift+P)'}
          onClick={() => send(isPaused ? 'RESUME_SESSION' : 'PAUSE_SESSION')}
          className={`inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg text-xs font-semibold transition ${
            isPaused
              ? 'bg-emerald-600 px-2.5 text-white hover:bg-emerald-500'
              : 'w-8 bg-slate-800 text-slate-100 hover:bg-slate-700'
          }`}
        >
          {isPaused ? (
            <>
              <Play className="h-3.5 w-3.5 fill-current" />
              Lanjutkan
            </>
          ) : (
            <Pause className="h-4 w-4" />
          )}
        </button>

        <button
          type="button"
          title="Tambah Langkah Manual / Bookmark (Alt+Shift+M)"
          onClick={() => send('ADD_BOOKMARK')}
          disabled={isPaused}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-40"
        >
          <BookmarkPlus className="h-4 w-4" />
        </button>

        <button
          type="button"
          title="Selesai & Buka Studio (Alt+Shift+R)"
          onClick={() => send('STOP_SESSION')}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-rose-600 px-2.5 text-xs font-semibold text-white hover:bg-rose-500"
        >
          <Square className="h-3.5 w-3.5 fill-current" />
          Stop
        </button>

        <button
          type="button"
          title="Batalkan & Hapus Rekaman"
          onClick={() => send('CANCEL_SESSION')}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};

import React from 'react';
import ReactDOM from 'react-dom/client';
import '../../styles/global.css';
import { FloatingControlBar } from '../../components/FloatingControlBar';

const SidePanelApp: React.FC = () => {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <img src="/icon/icon-32.png" alt="Mitsuki" className="h-6 w-6 rounded-md" />
          <span className="text-sm font-bold text-slate-900">Mitsuki Control</span>
        </div>
        <span className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
          Side Panel
        </span>
      </div>

      <FloatingControlBar />

      <div className="rounded-xl border border-slate-200 bg-white p-3 text-[11px] text-slate-600">
        <p className="mb-1.5 font-semibold text-slate-800">Shortcut Keyboard:</p>
        <ul className="space-y-1">
          <li className="flex justify-between">
            <span>Mulai / Stop</span>
            <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">Alt+Shift+R</kbd>
          </li>
          <li className="flex justify-between">
            <span>Pause / Resume</span>
            <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">Alt+Shift+P</kbd>
          </li>
          <li className="flex justify-between">
            <span>Manual Step (+)</span>
            <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">Alt+Shift+M</kbd>
          </li>
        </ul>
      </div>
    </div>
  );
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <SidePanelApp />
  </React.StrictMode>,
);

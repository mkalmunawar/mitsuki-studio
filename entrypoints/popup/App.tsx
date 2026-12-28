import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import {
  CheckCircle2,
  CircleDot,
  FolderOpen,
  Highlighter,
  Mic,
  MousePointerClick,
  Settings,
  XCircle,
} from 'lucide-react';
import { FloatingControlBar } from '../../components/FloatingControlBar';
import { extractCleanDomain, formatDateSlug } from '../../services/format';
import { getSettings, saveSettings } from '../../services/settings';
import type {
  ExtensionSettings,
  RecordingMode,
  RuntimeMessage,
  SessionStateSnapshot,
} from '../../services/types';

async function openFloatingControlWindow(tabWindowId?: number) {
  // Try Document Picture-in-Picture API first so controls stay outside captured tab
  const docPip = (
    window as unknown as {
      documentPictureInPicture?: {
        requestWindow: (opts: {
          width: number;
          height: number;
        }) => Promise<Window>;
      };
    }
  ).documentPictureInPicture;

  if (docPip) {
    try {
      const pipWin = await docPip.requestWindow({ width: 460, height: 84 });
      // Copy stylesheets into PiP window
      document.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => {
        pipWin.document.head.appendChild(node.cloneNode(true));
      });
      pipWin.document.body.style.margin = '0';
      pipWin.document.body.style.padding = '8px';
      pipWin.document.body.style.background = '#0f172a';
      const mount = pipWin.document.createElement('div');
      pipWin.document.body.appendChild(mount);
      ReactDOM.createRoot(mount).render(<FloatingControlBar compact />);
      return;
    } catch {
      // Fall through to Side Panel
    }
  }

  // Fallback: Chrome Side Panel
  if (tabWindowId !== undefined && chrome.sidePanel?.open) {
    try {
      await chrome.sidePanel.open({ windowId: tabWindowId });
    } catch {
      // Ignore if sidePanel cannot be opened programmatically
    }
  }
}

export const PopupApp: React.FC = () => {
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [session, setSession] = useState<SessionStateSnapshot | null>(null);
  const [title, setTitle] = useState('');
  const [useDom, setUseDom] = useState(true);
  const [useMic, setUseMic] = useState(false);
  const [autoHighlight, setAutoHighlight] = useState(true);
  const [micDevices, setMicDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedMic, setSelectedMic] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    void (async () => {
      const [s, state, tabs] = await Promise.all([
        getSettings(),
        chrome.runtime.sendMessage({
          type: 'GET_SESSION_STATE',
        } satisfies RuntimeMessage),
        chrome.tabs.query({ active: true, currentWindow: true }),
      ]);
      setSettings(s);
      setAutoHighlight(s.autoHighlight);
      setSelectedMic(s.preferredMicId);
      setSession(state as SessionStateSnapshot);

      const activeTab = tabs[0];
      if (activeTab?.title) {
        setTitle(`${activeTab.title.slice(0, 42)} — ${formatDateSlug()}`);
      } else {
        setTitle(`Tutorial Mitsuki — ${formatDateSlug()}`);
      }

      if (navigator.mediaDevices?.enumerateDevices) {
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          setMicDevices(devices.filter((d) => d.kind === 'audioinput'));
        } catch {
          // ignore
        }
      }
    })();

    const listener = (msg: RuntimeMessage) => {
      if (msg.type === 'SESSION_STATE_CHANGED') {
        setSession(msg.payload);
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  const hasApiKey = Boolean(settings?.geminiApiKey?.trim());

  const openStudio = (tab?: string) => {
    const url = chrome.runtime.getURL(
      tab ? `studio.html?tab=${encodeURIComponent(tab)}` : 'studio.html',
    );
    chrome.tabs.create({ url }).catch(() => {});
  };

  const handleStart = async () => {
    setError(null);
    if (!useDom && !useMic) {
      setError('Pilih minimal satu mode perekaman (Klik/DOM atau Mikrofon).');
      return;
    }

    setStarting(true);
    try {
      const [activeTab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (!activeTab?.id || !activeTab.url) {
        throw new Error('Tab aktif tidak ditemukan.');
      }
      if (
        activeTab.url.startsWith('chrome://') ||
        activeTab.url.startsWith('edge://') ||
        activeTab.url.startsWith('chrome-extension://') ||
        activeTab.url.startsWith('about:') ||
        activeTab.url.startsWith('https://chromewebstore.google.com') ||
        activeTab.url.startsWith('https://chrome.google.com/webstore')
      ) {
        throw new Error(
          'Tidak dapat merekam halaman internal browser atau Chrome Web Store. Buka Web App terlebih dahulu.',
        );
      }

      const mode: RecordingMode =
        useDom && useMic ? 'combined' : useMic ? 'mic' : 'dom';

      await saveSettings({
        autoHighlight,
        preferredMicId: selectedMic,
      });

      let streamId: string | undefined;
      if (chrome.tabCapture?.getMediaStreamId) {
        streamId = await new Promise<string>((resolve, reject) => {
          chrome.tabCapture.getMediaStreamId(
            { targetTabId: activeTab.id },
            (id) => {
              if (chrome.runtime.lastError || !id) {
                reject(
                  new Error(
                    chrome.runtime.lastError?.message ||
                      'Gagal mendapatkan izin rekam tab (tabCapture).',
                  ),
                );
              } else {
                resolve(id);
              }
            },
          );
        });
      }

      const res = (await chrome.runtime.sendMessage({
        type: 'START_SESSION',
        payload: {
          tabId: activeTab.id,
          title: title.trim() || activeTab.title || 'Tutorial Mitsuki',
          mode,
          micDeviceId: selectedMic || undefined,
          autoHighlight,
          sourceUrl: activeTab.url,
          sourceDomain: extractCleanDomain(activeTab.url),
          streamId,
        },
      } satisfies RuntimeMessage)) as { ok: boolean; error?: string };

      if (!res?.ok) {
        throw new Error(res?.error || 'Gagal memulai perekaman.');
      }

      await openFloatingControlWindow(activeTab.windowId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memulai rekaman.');
    } finally {
      setStarting(false);
    }
  };

  const isActive = session && session.status !== 'idle';

  return (
    <div className="flex min-h-[430px] flex-col justify-between p-4">
      <div className="space-y-3.5">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <img
              src="/icon/icon-32.png"
              alt="Mitsuki"
              className="h-7 w-7 rounded-lg shadow-xs"
            />
            <div>
              <h1 className="text-sm font-bold leading-tight text-slate-900">
                Mitsuki
              </h1>
              <p className="text-[10px] text-slate-500">
                Step & Video Tutorial Recorder
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => openStudio('settings')}
            title="Pengaturan Gemini API Key"
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-semibold transition ${
              hasApiKey
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
            }`}
          >
            {hasApiKey ? (
              <CheckCircle2 className="h-3 w-3" />
            ) : (
              <XCircle className="h-3 w-3" />
            )}
            <span>{hasApiKey ? 'API Siap' : 'API Belum'}</span>
            <Settings className="ml-0.5 h-3 w-3 opacity-75" />
          </button>
        </div>

        {isActive ? (
          <div className="space-y-3 pt-2">
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 p-3 text-xs text-indigo-900">
              Sedang merekam: <strong>{session.projectTitle}</strong>
            </div>
            <FloatingControlBar />
          </div>
        ) : (
          <>
            {/* Project Title */}
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Nama Tutorial
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Cara Tambah Dataset"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {/* Recording Mode Checkboxes */}
            <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
              <p className="text-[11px] font-semibold text-slate-700">
                Mode Deteksi Langkah
              </p>

              <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={useDom}
                  onChange={(e) => setUseDom(e.target.checked)}
                  className="mt-0.5 accent-indigo-600"
                />
                <span className="flex-1">
                  <span className="flex items-center gap-1 font-medium text-slate-900">
                    <MousePointerClick className="h-3.5 w-3.5 text-indigo-600" />
                    Klik/Ketik + Screenshot (DOM Tracker)
                  </span>
                  <span className="block text-[10px] text-slate-500">
                    Catat klik, input, SPA route & koordinat highlight
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={useMic}
                  onChange={(e) => setUseMic(e.target.checked)}
                  className="mt-0.5 accent-indigo-600"
                />
                <span className="flex-1">
                  <span className="flex items-center gap-1 font-medium text-slate-900">
                    <Mic className="h-3.5 w-3.5 text-indigo-600" />
                    Rekam Suara Mikrofon (Narasi Langsung)
                  </span>
                  <span className="block text-[10px] text-slate-500">
                    Tersimpan terpisah untuk transkripsi AI (tidak bocor ke video)
                  </span>
                </span>
              </label>

              {useMic && (
                <div className="pt-1">
                  <select
                    value={selectedMic}
                    onChange={(e) => setSelectedMic(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-800"
                  >
                    <option value="">Mikrofon Default Sistem</option>
                    {micDevices.map((d, i) => (
                      <option key={d.deviceId || i} value={d.deviceId}>
                        {d.label || `Mikrofon ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="border-t border-slate-100 pt-2">
                <label className="flex cursor-pointer items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 font-medium text-slate-700">
                    <Highlighter className="h-3.5 w-3.5 text-rose-500" />
                    Auto-Highlight Elemen Klik
                  </span>
                  <input
                    type="checkbox"
                    checked={autoHighlight}
                    onChange={(e) => setAutoHighlight(e.target.checked)}
                    className="accent-indigo-600"
                  />
                </label>
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleStart()}
              disabled={starting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
            >
              <CircleDot className="h-4 w-4 text-rose-300" />
              {starting ? 'Menyiapkan Rekaman...' : 'Mulai Rekam Tab Ini'}
            </button>
          </>
        )}
      </div>

      {/* Footer link to Studio */}
      <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-3">
        <button
          type="button"
          onClick={() => openStudio()}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:text-indigo-700"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          Buka Riwayat Proyek (Studio)
        </button>
        <span className="font-mono text-[10px] text-slate-400">Alt+Shift+R</span>
      </div>
    </div>
  );
};

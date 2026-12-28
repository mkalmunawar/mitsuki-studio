import { db, deleteProjectCompletely } from '../services/db';
import { createId, extractCleanDomain, sanitizeUrlPath } from '../services/format';
import {
  createDefaultFrameSettings,
  createDefaultHighlightSettings,
  createDefaultTtsSettings,
  getSettings,
} from '../services/settings';
import type {
  ProjectRecord,
  RuntimeMessage,
  SessionStateSnapshot,
  StepActionType,
  StepRecord,
} from '../services/types';

const OFFSCREEN_URL = 'offscreen.html';
const SESSION_STORAGE_KEY = 'mitsuki_active_session_v1';

const IDLE_SESSION: SessionStateSnapshot = {
  status: 'idle',
  projectId: null,
  tabId: null,
  projectTitle: '',
  mode: 'dom',
  stepCount: 0,
  startedAt: null,
  pausedAt: null,
  totalPausedMs: 0,
  autoHighlight: true,
};

let session: SessionStateSnapshot = { ...IDLE_SESSION };
let sessionHydrated = false;

let stopResolver: (() => void) | null = null;

async function persistSession() {
  try {
    if (chrome.storage?.session) {
      await chrome.storage.session.set({ [SESSION_STORAGE_KEY]: session });
    }
  } catch {
    // ignore
  }
}

async function hydrateSession(): Promise<SessionStateSnapshot> {
  if (sessionHydrated) return session;
  sessionHydrated = true;
  try {
    if (chrome.storage?.session) {
      const res = await chrome.storage.session.get(SESSION_STORAGE_KEY);
      const saved = res[SESSION_STORAGE_KEY] as
        | SessionStateSnapshot
        | undefined;
      if (saved && saved.status !== 'idle' && saved.projectId) {
        session = saved;
        updateBadge();
      }
    }
  } catch {
    // ignore
  }
  return session;
}

function broadcastState() {
  void persistSession();
  chrome.runtime
    .sendMessage({
      type: 'SESSION_STATE_CHANGED',
      payload: session,
    } satisfies RuntimeMessage)
    .catch(() => {});
}

function updateBadge() {
  if (session.status === 'recording') {
    chrome.action.setBadgeText({ text: 'REC' }).catch(() => {});
    chrome.action.setBadgeBackgroundColor({ color: '#ef4444' }).catch(() => {});
  } else if (session.status === 'paused') {
    chrome.action.setBadgeText({ text: '||' }).catch(() => {});
    chrome.action.setBadgeBackgroundColor({ color: '#f59e0b' }).catch(() => {});
  } else {
    chrome.action.setBadgeText({ text: '' }).catch(() => {});
  }
}

function getActiveElapsedMs(): number {
  if (!session.startedAt) return 0;
  const now = session.pausedAt ?? Date.now();
  return Math.max(0, now - session.startedAt - session.totalPausedMs);
}

async function ensureOffscreenDocument(): Promise<void> {
  const existingContexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)],
  });
  if (existingContexts.length > 0) return;

  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: [chrome.offscreen.Reason.USER_MEDIA],
    justification: 'Merekam tab Web App dan mikrofon untuk tutorial Mitsuki.',
  });
}

async function closeOffscreenDocument(): Promise<void> {
  try {
    const existingContexts = await chrome.runtime.getContexts({
      contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    });
    if (existingContexts.length > 0) {
      await chrome.offscreen.closeDocument();
    }
  } catch {
    // ignore
  }
}

async function notifyContentScript(
  tabId: number,
  active: boolean,
  paused: boolean,
  autoHighlight: boolean,
) {
  try {
    await chrome.tabs.sendMessage(tabId, {
      type: 'CONTENT_SET_TRACKING',
      payload: { active, paused, autoHighlight },
    } satisfies RuntimeMessage);
  } catch {
    // Content script may not be loaded yet on special pages
  }
}

async function captureTabScreenshot(tabId: number): Promise<Blob | undefined> {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab.windowId) return undefined;
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
      format: 'png',
    });
    const res = await fetch(dataUrl);
    return await res.blob();
  } catch {
    return undefined;
  }
}

function buildDefaultActionTitle(
  actionType: StepActionType,
  elementLabel: string,
  pageTitle: string,
  inputValue?: string,
): string {
  switch (actionType) {
    case 'click':
      return `Klik "${elementLabel}"`;
    case 'input':
      return inputValue === '[KATA SANDI]'
        ? `Isi kata sandi pada "${elementLabel}"`
        : `Ketik "${inputValue || ''}" pada "${elementLabel}"`;
    case 'select':
      return `Pilih "${inputValue || elementLabel}" pada "${elementLabel}"`;
    case 'navigate':
      return `Buka halaman "${pageTitle}"`;
    case 'manual_bookmark':
      return `Catatan langkah di "${pageTitle}"`;
  }
}

function buildDefaultNarration(
  actionType: StepActionType,
  elementLabel: string,
  pageTitle: string,
  inputValue?: string,
): string {
  switch (actionType) {
    case 'click':
      return `Klik tombol atau menu ${elementLabel} untuk melanjutkan.`;
    case 'input':
      return inputValue === '[KATA SANDI]'
        ? `Masukkan kata sandi Anda pada kolom ${elementLabel}.`
        : `Isi kolom ${elementLabel} dengan "${inputValue || ''}".`;
    case 'select':
      return `Pilih opsi ${inputValue || elementLabel} pada bagian ${elementLabel}.`;
    case 'navigate':
      return `Arahkan ke halaman ${pageTitle}.`;
    case 'manual_bookmark':
      return `Perhatikan tampilan pada halaman ${pageTitle} berikut ini.`;
  }
}

async function startSession(
  payload: Extract<RuntimeMessage, { type: 'START_SESSION' }>['payload'],
) {
  if (session.status !== 'idle') {
    throw new Error('Sesi perekaman sudah berjalan.');
  }

  const settings = await getSettings();
  const projectId = createId('proj');
  const now = Date.now();
  const cleanDomain =
    payload.sourceDomain || extractCleanDomain(payload.sourceUrl);

  const project: ProjectRecord = {
    id: projectId,
    title: payload.title.trim() || `Tutorial ${cleanDomain}`,
    summary: '',
    createdAt: now,
    updatedAt: now,
    status: 'recording',
    mode: payload.mode,
    sourceUrl: payload.sourceUrl,
    sourceDomain: cleanDomain,
    durationMs: 0,
    activeTabId: payload.tabId,
    frameSettings: createDefaultFrameSettings(cleanDomain),
    highlightSettings: createDefaultHighlightSettings(),
    ttsSettings: createDefaultTtsSettings(settings),
    syncMode: 'auto-freeze',
  };

  await db.projects.add(project);

  try {
    await ensureOffscreenDocument();

    const streamId =
      payload.streamId ||
      (await new Promise<string>((resolve, reject) => {
        chrome.tabCapture.getMediaStreamId(
          { targetTabId: payload.tabId },
          (id) => {
            if (chrome.runtime.lastError || !id) {
              reject(
                new Error(
                  chrome.runtime.lastError?.message ||
                    'Gagal mendapatkan stream tabCapture.',
                ),
              );
            } else {
              resolve(id);
            }
          },
        );
      }));

    const recordMic = payload.mode === 'mic' || payload.mode === 'combined';
    const offscreenRes = (await chrome.runtime.sendMessage({
      type: 'OFFSCREEN_START',
      payload: {
        projectId,
        streamId,
        recordMic,
        micDeviceId: payload.micDeviceId || settings.preferredMicId || undefined,
      },
    } satisfies RuntimeMessage)) as { ok?: boolean; error?: string } | undefined;

    if (!offscreenRes?.ok) {
      throw new Error(
        offscreenRes?.error ||
          'Gagal memulai perekaman tab di offscreen document.',
      );
    }

    session = {
      status: 'recording',
      projectId,
      tabId: payload.tabId,
      projectTitle: project.title,
      mode: payload.mode,
      stepCount: 0,
      startedAt: now,
      pausedAt: null,
      totalPausedMs: 0,
      autoHighlight: payload.autoHighlight,
    };

    updateBadge();
    broadcastState();
  } catch (err) {
    await closeOffscreenDocument();
    await deleteProjectCompletely(projectId).catch(() => {});
    throw err;
  }

  if (payload.mode === 'dom' || payload.mode === 'combined') {
    await notifyContentScript(payload.tabId, true, false, payload.autoHighlight);
  }

  // Capture initial landing step
  const screenshotBlob = await captureTabScreenshot(payload.tabId);
  const initialStep: StepRecord = {
    id: createId('step'),
    projectId,
    order: 1,
    timestampMs: 0,
    actionType: 'navigate',
    pageTitle: project.title,
    urlPath: sanitizeUrlPath(payload.sourceUrl),
    elementLabel: project.title,
    elementTag: 'document',
    screenshotBlob,
    blurRegions: [],
    actionTitle: `Buka halaman "${project.title}"`,
    narrationId: `Buka halaman ${project.title} untuk memulai langkah panduan.`,
    highlightEnabled: false,
  };
  await db.steps.add(initialStep);
  session.stepCount = 1;
  broadcastState();

  return session;
}

async function pauseSession() {
  if (session.status !== 'recording' || !session.projectId) return;
  session.status = 'paused';
  session.pausedAt = Date.now();
  await db.projects.update(session.projectId, {
    status: 'paused',
    updatedAt: Date.now(),
  });
  chrome.runtime
    .sendMessage({ type: 'OFFSCREEN_PAUSE' } satisfies RuntimeMessage)
    .catch(() => {});
  if (session.tabId !== null) {
    await notifyContentScript(session.tabId, true, true, session.autoHighlight);
  }
  updateBadge();
  broadcastState();
}

async function resumeSession() {
  if (session.status !== 'paused' || !session.projectId) return;
  if (session.pausedAt !== null) {
    session.totalPausedMs += Date.now() - session.pausedAt;
    session.pausedAt = null;
  }
  session.status = 'recording';
  await db.projects.update(session.projectId, {
    status: 'recording',
    updatedAt: Date.now(),
  });
  chrome.runtime
    .sendMessage({ type: 'OFFSCREEN_RESUME' } satisfies RuntimeMessage)
    .catch(() => {});
  if (session.tabId !== null) {
    await notifyContentScript(session.tabId, true, false, session.autoHighlight);
  }
  updateBadge();
  broadcastState();
}

async function addManualBookmark() {
  if (session.status !== 'recording' || !session.projectId || session.tabId === null) {
    return;
  }
  let pageTitle = session.projectTitle;
  let urlPath = '/';
  let viewportSize: { width: number; height: number } | undefined;
  let dpr: number | undefined;

  try {
    const info = await chrome.tabs.sendMessage(session.tabId, {
      type: 'CONTENT_GET_PAGE_INFO',
    } satisfies RuntimeMessage);
    if (info) {
      pageTitle = info.pageTitle || pageTitle;
      urlPath = info.urlPath || urlPath;
      viewportSize = info.viewportSize;
      dpr = info.dpr;
    }
  } catch {
    // ignore
  }

  const screenshotBlob = await captureTabScreenshot(session.tabId);
  const nextOrder = session.stepCount + 1;
  const step: StepRecord = {
    id: createId('step'),
    projectId: session.projectId,
    order: nextOrder,
    timestampMs: getActiveElapsedMs(),
    actionType: 'manual_bookmark',
    pageTitle,
    urlPath,
    elementLabel: pageTitle,
    elementTag: 'bookmark',
    viewportSize,
    dpr,
    screenshotBlob,
    blurRegions: [],
    actionTitle: buildDefaultActionTitle('manual_bookmark', pageTitle, pageTitle),
    narrationId: buildDefaultNarration('manual_bookmark', pageTitle, pageTitle),
    highlightEnabled: false,
  };
  await db.steps.add(step);
  session.stepCount = nextOrder;
  chrome.runtime
    .sendMessage({
      type: 'STEP_COUNT_UPDATED',
      payload: { projectId: session.projectId, stepCount: nextOrder },
    } satisfies RuntimeMessage)
    .catch(() => {});
  broadcastState();
}

async function openStudioTab(projectId?: string) {
  const url = chrome.runtime.getURL(
    projectId ? `studio.html?projectId=${encodeURIComponent(projectId)}` : 'studio.html',
  );
  await chrome.tabs.create({ url });
}

async function stopSession() {
  if (session.status === 'idle' || !session.projectId) return;
  const projectId = session.projectId;
  const tabId = session.tabId;
  const elapsedMs = getActiveElapsedMs();

  if (tabId !== null) {
    await notifyContentScript(tabId, false, false, false);
  }

  const waitForOffscreen = new Promise<void>((resolve) => {
    stopResolver = resolve;
    setTimeout(resolve, 4000);
  });

  chrome.runtime
    .sendMessage({ type: 'OFFSCREEN_STOP' } satisfies RuntimeMessage)
    .catch(() => {
      stopResolver?.();
    });

  await waitForOffscreen;
  stopResolver = null;
  await closeOffscreenDocument();

  await db.projects.update(projectId, {
    status: 'completed',
    durationMs: elapsedMs,
    updatedAt: Date.now(),
  });

  session = {
    status: 'idle',
    projectId: null,
    tabId: null,
    projectTitle: '',
    mode: 'dom',
    stepCount: 0,
    startedAt: null,
    pausedAt: null,
    totalPausedMs: 0,
    autoHighlight: true,
  };
  updateBadge();
  broadcastState();
  await openStudioTab(projectId);
}

async function cancelSession() {
  if (session.status === 'idle' || !session.projectId) return;
  const projectId = session.projectId;
  const tabId = session.tabId;

  if (tabId !== null) {
    await notifyContentScript(tabId, false, false, false);
  }

  chrome.runtime
    .sendMessage({ type: 'OFFSCREEN_CANCEL' } satisfies RuntimeMessage)
    .catch(() => {});
  await closeOffscreenDocument();
  await deleteProjectCompletely(projectId);

  session = {
    status: 'idle',
    projectId: null,
    tabId: null,
    projectTitle: '',
    mode: 'dom',
    stepCount: 0,
    startedAt: null,
    pausedAt: null,
    totalPausedMs: 0,
    autoHighlight: true,
  };
  updateBadge();
  broadcastState();
}

export default defineBackground(() => {
  // Recover any stale recording projects as "interrupted" on browser startup
  chrome.runtime.onStartup.addListener(async () => {
    const stale = await db.projects
      .where('status')
      .anyOf(['recording', 'paused'])
      .toArray();
    for (const proj of stale) {
      await db.projects.update(proj.id, {
        status: 'interrupted',
        updatedAt: Date.now(),
      });
    }
  });

  chrome.commands.onCommand.addListener(async (command) => {
    await hydrateSession();
    if (command === 'toggle-recording') {
      if (session.status === 'idle') {
        const [activeTab] = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });
        if (activeTab?.id && activeTab.url) {
          const settings = await getSettings();
          await startSession({
            tabId: activeTab.id,
            title: activeTab.title || 'Tutorial Mitsuki',
            mode: 'dom',
            autoHighlight: settings.autoHighlight,
            sourceUrl: activeTab.url,
            sourceDomain: extractCleanDomain(activeTab.url),
          }).catch((err) => console.error('[mitsuki] Shortcut start failed:', err));
        }
      } else {
        await stopSession();
      }
    } else if (command === 'toggle-pause') {
      if (session.status === 'recording') {
        await pauseSession();
      } else if (session.status === 'paused') {
        await resumeSession();
      }
    } else if (command === 'add-bookmark') {
      await addManualBookmark();
    }
  });

  // Re-attach content script tracking if the recorded tab reloads
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (
      session.status !== 'idle' &&
      session.tabId === tabId &&
      changeInfo.status === 'complete' &&
      (session.mode === 'dom' || session.mode === 'combined')
    ) {
      void notifyContentScript(
        tabId,
        true,
        session.status === 'paused',
        session.autoHighlight,
      );
    }
  });

  // Mark project as interrupted if the recorded tab is closed unexpectedly
  chrome.tabs.onRemoved.addListener(async (tabId) => {
    if (session.status !== 'idle' && session.tabId === tabId && session.projectId) {
      const pid = session.projectId;
      chrome.runtime
        .sendMessage({ type: 'OFFSCREEN_STOP' } satisfies RuntimeMessage)
        .catch(() => {});
      await closeOffscreenDocument();
      await db.projects.update(pid, {
        status: 'interrupted',
        durationMs: getActiveElapsedMs(),
        updatedAt: Date.now(),
      });
      session = {
        status: 'idle',
        projectId: null,
        tabId: null,
        projectTitle: '',
        mode: 'dom',
        stepCount: 0,
        startedAt: null,
        pausedAt: null,
        totalPausedMs: 0,
        autoHighlight: true,
      };
      updateBadge();
      broadcastState();
    }
  });

  chrome.runtime.onMessage.addListener((message: RuntimeMessage, sender, sendResponse) => {
    if (message.type === 'GET_SESSION_STATE') {
      hydrateSession().then((snap) => sendResponse(snap));
      return true;
    }

    if (message.type === 'START_SESSION') {
      hydrateSession()
        .then(() => startSession(message.payload))
        .then((snap) => sendResponse({ ok: true, session: snap }))
        .catch((err) =>
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      return true;
    }

    if (message.type === 'PAUSE_SESSION') {
      hydrateSession()
        .then(() => pauseSession())
        .then(() => sendResponse({ ok: true, session }));
      return true;
    }

    if (message.type === 'RESUME_SESSION') {
      hydrateSession()
        .then(() => resumeSession())
        .then(() => sendResponse({ ok: true, session }));
      return true;
    }

    if (message.type === 'STOP_SESSION') {
      hydrateSession()
        .then(() => stopSession())
        .then(() => sendResponse({ ok: true }));
      return true;
    }

    if (message.type === 'CANCEL_SESSION') {
      hydrateSession()
        .then(() => cancelSession())
        .then(() => sendResponse({ ok: true }));
      return true;
    }

    if (message.type === 'ADD_BOOKMARK') {
      hydrateSession()
        .then(() => addManualBookmark())
        .then(() => sendResponse({ ok: true }));
      return true;
    }

    if (message.type === 'OPEN_STUDIO') {
      openStudioTab(message.payload?.projectId).then(() =>
        sendResponse({ ok: true }),
      );
      return true;
    }

    if (message.type === 'DOM_STEP_CAPTURED') {
      if (
        session.status !== 'recording' ||
        !session.projectId ||
        session.tabId === null ||
        (sender.tab?.id !== undefined && sender.tab.id !== session.tabId)
      ) {
        sendResponse({ ok: false });
        return true;
      }

      const projectId = session.projectId;
      const tabId = session.tabId;
      const timestampMs = getActiveElapsedMs();
      const nextOrder = session.stepCount + 1;
      session.stepCount = nextOrder;

      captureTabScreenshot(tabId)
        .then(async (screenshotBlob) => {
          const p = message.payload;
          const step: StepRecord = {
            id: createId('step'),
            projectId,
            order: nextOrder,
            timestampMs,
            actionType: p.actionType,
            pageTitle: p.pageTitle,
            urlPath: p.urlPath,
            elementLabel: p.elementLabel,
            elementTag: p.elementTag,
            inputValue: p.inputValue,
            boundingBox: p.boundingBox,
            viewportSize: p.viewportSize,
            dpr: p.dpr,
            screenshotBlob,
            blurRegions: [],
            actionTitle: buildDefaultActionTitle(
              p.actionType,
              p.elementLabel,
              p.pageTitle,
              p.inputValue,
            ),
            narrationId: buildDefaultNarration(
              p.actionType,
              p.elementLabel,
              p.pageTitle,
              p.inputValue,
            ),
            highlightEnabled: Boolean(p.boundingBox),
          };
          await db.steps.add(step);
          chrome.runtime
            .sendMessage({
              type: 'STEP_COUNT_UPDATED',
              payload: { projectId, stepCount: nextOrder },
            } satisfies RuntimeMessage)
            .catch(() => {});
          broadcastState();
          sendResponse({ ok: true });
        })
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (message.type === 'OFFSCREEN_STOPPED') {
      if (message.payload.projectId) {
        void db.projects.update(message.payload.projectId, {
          durationMs: message.payload.durationMs,
        });
      }
      stopResolver?.();
      sendResponse({ ok: true });
      return true;
    }

    if (message.type === 'OFFSCREEN_ERROR') {
      console.error('[mitsuki] Offscreen error:', message.payload.message);
      void cancelSession();
      sendResponse({ ok: true });
      return true;
    }

    return false;
  });
});

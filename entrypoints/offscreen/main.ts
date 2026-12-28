import { db } from '../../services/db';
import type { RuntimeMessage } from '../../services/types';

let activeProjectId: string | null = null;
let videoRecorder: MediaRecorder | null = null;
let micRecorder: MediaRecorder | null = null;
let tabStream: MediaStream | null = null;
let micStream: MediaStream | null = null;
let videoChunkIndex = 0;
let micChunkIndex = 0;
let pendingWrites: Promise<unknown>[] = [];
let startedAt = 0;
let pausedAt: number | null = null;
let totalPausedMs = 0;

function pickSupportedMimeType(candidates: string[]): string | undefined {
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return undefined;
}

function cleanupStreams() {
  tabStream?.getTracks().forEach((t) => t.stop());
  micStream?.getTracks().forEach((t) => t.stop());
  tabStream = null;
  micStream = null;
  videoRecorder = null;
  micRecorder = null;
}

async function startRecording(payload: {
  projectId: string;
  streamId: string;
  recordMic: boolean;
  micDeviceId?: string;
}) {
  cleanupStreams();
  activeProjectId = payload.projectId;
  videoChunkIndex = 0;
  micChunkIndex = 0;
  pendingWrites = [];
  startedAt = Date.now();
  pausedAt = null;
  totalPausedMs = 0;

  try {
    // Capture tab video at full HD ceiling (fallback to unconstrained if needed)
    const hdConstraints: MediaStreamConstraints = {
      video: {
        mandatory: {
          chromeMediaSource: 'tab',
          chromeMediaSourceId: payload.streamId,
          maxWidth: 1920,
          maxHeight: 1080,
          maxFrameRate: 30,
        },
      } as unknown as MediaTrackConstraints,
      audio: false,
    };

    try {
      tabStream = await navigator.mediaDevices.getUserMedia(hdConstraints);
    } catch {
      const fallbackConstraints: MediaStreamConstraints = {
        video: {
          mandatory: {
            chromeMediaSource: 'tab',
            chromeMediaSourceId: payload.streamId,
          },
        } as unknown as MediaTrackConstraints,
        audio: false,
      };
      tabStream = await navigator.mediaDevices.getUserMedia(fallbackConstraints);
    }

    const videoMime = pickSupportedMimeType([
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ]);

    try {
      videoRecorder = new MediaRecorder(tabStream, {
        ...(videoMime ? { mimeType: videoMime } : {}),
        videoBitsPerSecond: 4_000_000,
      });
    } catch {
      videoRecorder = new MediaRecorder(tabStream);
    }

    videoRecorder.onerror = (ev) => {
      const msg =
        (ev as Event & { error?: DOMException }).error?.message ||
        'MediaRecorder mengalami error saat merekam tab.';
      chrome.runtime
        .sendMessage({
          type: 'OFFSCREEN_ERROR',
          payload: { message: msg },
        } satisfies RuntimeMessage)
        .catch(() => {});
    };

    videoRecorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0 && activeProjectId) {
        const pid = activeProjectId;
        const idx = videoChunkIndex++;
        const writePromise = db.videoChunks.add({
          projectId: pid,
          kind: 'video',
          index: idx,
          blob: ev.data,
          createdAt: Date.now(),
        });
        pendingWrites.push(writePromise);
      }
    };

    videoRecorder.start(2000);

    if (payload.recordMic) {
      try {
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: payload.micDeviceId
            ? { deviceId: { exact: payload.micDeviceId } }
            : true,
          video: false,
        });
        const audioMime = pickSupportedMimeType([
          'audio/webm;codecs=opus',
          'audio/webm',
        ]);
        micRecorder = new MediaRecorder(
          micStream,
          audioMime ? { mimeType: audioMime } : undefined,
        );
        micRecorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0 && activeProjectId) {
            const pid = activeProjectId;
            const idx = micChunkIndex++;
            const writePromise = db.videoChunks.add({
              projectId: pid,
              kind: 'mic',
              index: idx,
              blob: ev.data,
              createdAt: Date.now(),
            });
            pendingWrites.push(writePromise);
          }
        };
        micRecorder.start(2000);
      } catch (micErr) {
        console.warn('[mitsuki offscreen] Mic capture unavailable:', micErr);
      }
    }
  } catch (err) {
    cleanupStreams();
    activeProjectId = null;
    throw err;
  }
}

function pauseRecording() {
  if (videoRecorder && videoRecorder.state === 'recording') {
    videoRecorder.pause();
  }
  if (micRecorder && micRecorder.state === 'recording') {
    micRecorder.pause();
  }
  if (pausedAt === null) {
    pausedAt = Date.now();
  }
}

function resumeRecording() {
  if (pausedAt !== null) {
    totalPausedMs += Date.now() - pausedAt;
    pausedAt = null;
  }
  if (videoRecorder && videoRecorder.state === 'paused') {
    videoRecorder.resume();
  }
  if (micRecorder && micRecorder.state === 'paused') {
    micRecorder.resume();
  }
}

function stopRecorderAsync(recorder: MediaRecorder | null): Promise<void> {
  if (!recorder || recorder.state === 'inactive') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const onStop = () => {
      recorder.removeEventListener('stop', onStop);
      resolve();
    };
    recorder.addEventListener('stop', onStop);
    try {
      recorder.stop();
    } catch {
      resolve();
    }
  });
}

async function stopRecording(cancel = false) {
  const pid = activeProjectId;
  if (pausedAt !== null) {
    totalPausedMs += Date.now() - pausedAt;
    pausedAt = null;
  }
  const durationMs = Math.max(0, Date.now() - startedAt - totalPausedMs);

  await Promise.all([
    stopRecorderAsync(videoRecorder),
    stopRecorderAsync(micRecorder),
  ]);
  await Promise.allSettled(pendingWrites);
  cleanupStreams();
  activeProjectId = null;

  if (!cancel && pid) {
    chrome.runtime.sendMessage({
      type: 'OFFSCREEN_STOPPED',
      payload: { projectId: pid, durationMs },
    } satisfies RuntimeMessage);
  }
}

chrome.runtime.onMessage.addListener(
  (message: RuntimeMessage, _sender, sendResponse) => {
    switch (message.type) {
      case 'OFFSCREEN_START':
        startRecording(message.payload)
          .then(() => sendResponse({ ok: true }))
          .catch((err) => {
            const msg =
              err instanceof Error
                ? `${err.name}: ${err.message}`
                : String(err);
            sendResponse({ ok: false, error: msg });
          });
        return true;
      case 'OFFSCREEN_PAUSE':
        pauseRecording();
        sendResponse({ ok: true });
        return true;
      case 'OFFSCREEN_RESUME':
        resumeRecording();
        sendResponse({ ok: true });
        return true;
      case 'OFFSCREEN_STOP':
        void stopRecording(false);
        sendResponse({ ok: true });
        return true;
      case 'OFFSCREEN_CANCEL':
        void stopRecording(true);
        sendResponse({ ok: true });
        return true;
    }
    return false;
  },
);

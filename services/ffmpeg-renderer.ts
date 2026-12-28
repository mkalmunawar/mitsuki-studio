import { FFmpeg } from '@ffmpeg/ffmpeg';
import type {
  ProjectRecord,
  StepRecord,
  SyncMode,
  VideoCutRange,
} from './types';
import {
  renderBrowserFramePng,
  renderClickHighlightPng,
} from './video-compositor';

export interface StepSyncPlanItem {
  stepId: string;
  order: number;
  originalStartSec: number;
  gapToNextSec: number;
  audioDurationSec: number;
  freezeAddedSec: number;
  adjustedStartSec: number;
  highlightStartSec: number;
  highlightEndSec: number;
  hasCollision: boolean;
  isCut?: boolean;
}

export interface SyncPlan {
  items: StepSyncPlanItem[];
  totalOriginalSec: number;
  totalFinalSec: number;
}

export function mergeCutRanges(
  cuts: VideoCutRange[] | undefined,
  maxDurationSec: number,
): Array<{ startSec: number; endSec: number }> {
  if (!cuts || cuts.length === 0) return [];
  const valid = cuts
    .map((c) => ({
      startSec: Math.max(0, Math.min(maxDurationSec, Number(c.startSec) || 0)),
      endSec: Math.max(0, Math.min(maxDurationSec, Number(c.endSec) || 0)),
    }))
    .filter((c) => c.endSec - c.startSec >= 0.1)
    .sort((a, b) => a.startSec - b.startSec);

  const merged: Array<{ startSec: number; endSec: number }> = [];
  for (const r of valid) {
    const last = merged[merged.length - 1];
    if (last && r.startSec <= last.endSec + 0.05) {
      last.endSec = Math.max(last.endSec, r.endSec);
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

function mapOriginalToKeptSec(
  origSec: number,
  mergedCuts: Array<{ startSec: number; endSec: number }>,
): { keptSec: number; isCut: boolean } {
  let removedBefore = 0;
  for (const c of mergedCuts) {
    if (origSec >= c.startSec && origSec < c.endSec) {
      return { keptSec: Math.max(0, c.startSec - removedBefore), isCut: true };
    }
    if (origSec >= c.endSec) {
      removedBefore += c.endSec - c.startSec;
    }
  }
  return { keptSec: Math.max(0, origSec - removedBefore), isCut: false };
}

export function computeKeptRanges(
  mergedCuts: Array<{ startSec: number; endSec: number }>,
  totalOriginalSec: number,
): Array<{ startSec: number; endSec: number }> {
  if (mergedCuts.length === 0) {
    return [{ startSec: 0, endSec: totalOriginalSec }];
  }
  const kept: Array<{ startSec: number; endSec: number }> = [];
  let cursor = 0;
  for (const c of mergedCuts) {
    if (c.startSec - cursor >= 0.05) {
      kept.push({ startSec: cursor, endSec: c.startSec });
    }
    cursor = Math.max(cursor, c.endSec);
  }
  if (totalOriginalSec - cursor >= 0.05) {
    kept.push({ startSec: cursor, endSec: totalOriginalSec });
  }
  return kept.length > 0 ? kept : [{ startSec: 0, endSec: totalOriginalSec }];
}

export function computeSyncPlan(
  steps: StepRecord[],
  videoDurationMs: number,
  syncMode: SyncMode,
  highlightDurationSec = 1.4,
  cutRanges?: VideoCutRange[],
): SyncPlan {
  const totalOriginalSec = Math.max(
    1,
    videoDurationMs / 1000,
    steps.length > 0 ? steps[steps.length - 1].timestampMs / 1000 + 2 : 1,
  );

  const mergedCuts = mergeCutRanges(cutRanges, totalOriginalSec);
  const totalRemovedSec = mergedCuts.reduce(
    (sum, c) => sum + (c.endSec - c.startSec),
    0,
  );
  const totalKeptSec = Math.max(0.5, totalOriginalSec - totalRemovedSec);

  const mappedSteps = steps.map((step) => {
    const origStart = Math.max(0, step.timestampMs / 1000);
    const { keptSec, isCut } = mapOriginalToKeptSec(origStart, mergedCuts);
    return { step, origStart, keptSec, isCut };
  });

  const items: StepSyncPlanItem[] = [];
  let cumulativeShiftSec = 0;
  let prevAudioEndSec = 0;

  for (let i = 0; i < mappedSteps.length; i++) {
    const { step, origStart, keptSec, isCut } = mappedSteps[i];
    if (isCut) {
      items.push({
        stepId: step.id,
        order: step.order,
        originalStartSec: Number(origStart.toFixed(2)),
        gapToNextSec: 0,
        audioDurationSec: Number(((step.audioDurationMs ?? 0) / 1000).toFixed(2)),
        freezeAddedSec: 0,
        adjustedStartSec: Number((keptSec + cumulativeShiftSec).toFixed(2)),
        highlightStartSec: 0,
        highlightEndSec: 0,
        hasCollision: false,
        isCut: true,
      });
      continue;
    }

    const nextKept = mappedSteps
      .slice(i + 1)
      .find((m) => !m.isCut)?.keptSec;
    const nextStart =
      nextKept !== undefined
        ? Math.max(keptSec + 0.2, nextKept)
        : totalKeptSec;
    const gapSec = Math.max(0.2, nextStart - keptSec);
    const audioSec = (step.audioDurationMs ?? 0) / 1000;
    const breathPadSec = 0.22;

    let freezeAddedSec = 0;
    let hasCollision = false;

    const plannedStartSec = keptSec + cumulativeShiftSec;
    const adjustedStartSec = Number(
      Math.max(
        plannedStartSec,
        prevAudioEndSec > 0 ? prevAudioEndSec + breathPadSec : 0,
      ).toFixed(2),
    );

    if (audioSec > 0) {
      const neededWindow = audioSec + breathPadSec;
      const availableWindow =
        keptSec + cumulativeShiftSec + gapSec - adjustedStartSec;
      if (neededWindow > availableWindow) {
        if (syncMode === 'auto-freeze') {
          freezeAddedSec = Number((neededWindow - availableWindow).toFixed(2));
        } else {
          hasCollision = true;
        }
      }
      prevAudioEndSec = adjustedStartSec + audioSec;
    }

    const highlightStartSec = Math.max(
      0,
      Number((adjustedStartSec - 0.15).toFixed(2)),
    );
    const highlightEndSec = Number(
      (
        adjustedStartSec +
        Math.max(highlightDurationSec, freezeAddedSec + 0.6)
      ).toFixed(2),
    );

    items.push({
      stepId: step.id,
      order: step.order,
      originalStartSec: Number(origStart.toFixed(2)),
      gapToNextSec: Number(gapSec.toFixed(2)),
      audioDurationSec: Number(audioSec.toFixed(2)),
      freezeAddedSec,
      adjustedStartSec,
      highlightStartSec,
      highlightEndSec,
      hasCollision,
      isCut: false,
    });

    cumulativeShiftSec += freezeAddedSec;
  }

  const totalFinalSec = Math.max(
    totalKeptSec + cumulativeShiftSec,
    prevAudioEndSec > 0 ? prevAudioEndSec + 0.4 : 0,
  );

  return {
    items,
    totalOriginalSec: Number(totalOriginalSec.toFixed(2)),
    totalFinalSec: Number(totalFinalSec.toFixed(2)),
  };
}

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoaded = false;

async function getLoadedFFmpeg(): Promise<FFmpeg> {
  if (ffmpegInstance && ffmpegLoaded) return ffmpegInstance;

  const classWorkerURL = chrome.runtime.getURL('ffmpeg/worker.js');
  const ffmpeg = new FFmpeg();

  // Use single-threaded ffmpeg-core in Chrome extensions to avoid
  // @ffmpeg/core-mt pthread pool deadlocks during complex filtergraphs + libx264.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    await ffmpeg.load(
      {
        classWorkerURL,
        coreURL: chrome.runtime.getURL('ffmpeg/ffmpeg-core.js'),
        wasmURL: chrome.runtime.getURL('ffmpeg/ffmpeg-core.wasm'),
      },
      { signal: controller.signal },
    );
  } finally {
    clearTimeout(timer);
  }

  ffmpegInstance = ffmpeg;
  ffmpegLoaded = true;
  return ffmpeg;
}

function parseFfmpegTimeSec(line: string): number | null {
  const match = line.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!match) return null;
  return (
    Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3])
  );
}

function probeVideoDimensions(
  blob: Blob,
): Promise<{ width: number; height: number } | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    const cleanup = () => {
      URL.revokeObjectURL(url);
      video.src = '';
    };
    const timer = setTimeout(() => {
      cleanup();
      resolve(undefined);
    }, 3000);
    video.onloadedmetadata = () => {
      clearTimeout(timer);
      const dims =
        video.videoWidth > 0 && video.videoHeight > 0
          ? { width: video.videoWidth, height: video.videoHeight }
          : undefined;
      cleanup();
      resolve(dims);
    };
    video.onerror = () => {
      clearTimeout(timer);
      cleanup();
      resolve(undefined);
    };
    video.src = url;
  });
}

export async function renderTutorialVideo(params: {
  project: ProjectRecord;
  steps: StepRecord[];
  rawVideoBlob: Blob;
  onProgress?: (ratio: number, stage: string) => void;
}): Promise<{ finalVideoBlob: Blob; voiceoverFullBlob?: Blob }> {
  const { project, steps, rawVideoBlob, onProgress } = params;
  onProgress?.(0.05, 'Memuat mesin FFmpeg lokal...');
  const ffmpeg = await getLoadedFFmpeg();

  const createdFiles: string[] = [];
  const ffmpegLogs: string[] = [];
  let expectedVideoDurationSec = Math.max(1, project.durationMs / 1000);
  let activePass: 'audio' | 'video' | null = null;

  const onLog = ({ message }: { message: string }) => {
    if (!message) return;
    ffmpegLogs.push(message);
    if (ffmpegLogs.length > 30) ffmpegLogs.shift();

    if (activePass === 'video') {
      const timeSec = parseFfmpegTimeSec(message);
      const frameMatch = message.match(/frame=\s*(\d+)/);
      if (timeSec !== null) {
        const pct = Math.min(1, Math.max(0, timeSec / expectedVideoDurationSec));
        const ratio = 0.45 + pct * 0.5;
        const frameText = frameMatch ? ` (frame ${frameMatch[1]})` : '';
        onProgress?.(
          ratio,
          `Merender video final ${Math.round(pct * 100)}%${frameText}...`,
        );
      }
    }
  };
  ffmpeg.on('log', onLog);

  const writeTemp = async (name: string, data: Uint8Array) => {
    await ffmpeg.writeFile(name, data);
    createdFiles.push(name);
  };

  const execChecked = async (cmdArgs: string[], stepLabel: string) => {
    ffmpegLogs.length = 0;
    const code = await ffmpeg.exec(cmdArgs);
    if (code !== 0) {
      const tail = ffmpegLogs.slice(-6).join(' | ');
      throw new Error(
        `FFmpeg gagal saat ${stepLabel} (kode ${code})${tail ? `: ${tail}` : ''}`,
      );
    }
  };

  try {
    onProgress?.(0.12, 'Menyiapkan video mentah & bingkai browser...');
    const [rawVideoBytes, probedVideoSize] = await Promise.all([
      rawVideoBlob.arrayBuffer().then((buf) => new Uint8Array(buf)),
      probeVideoDimensions(rawVideoBlob),
    ]);
    await writeTemp('video_raw.webm', rawVideoBytes);

    const fallbackViewport = steps.find((s) => s.viewportSize)?.viewportSize;
    // Prefer the captured tab viewport aspect ratio so the browser frame hugs
    // the actual webpage (and we crop away any black letterbox bars baked in by tabCapture).
    const contentSize = fallbackViewport ?? probedVideoSize;

    const { pngBytes: frameBytes, layout } = await renderBrowserFramePng(
      project.frameSettings,
      project.sourceDomain,
      contentSize,
    );
    await writeTemp('frame_bg.png', frameBytes);

    const syncPlan = computeSyncPlan(
      steps,
      project.durationMs,
      project.syncMode,
      project.highlightSettings.durationSec,
      project.cutRanges,
    );
    expectedVideoDurationSec = Math.max(1, syncPlan.totalFinalSec);

    // Prepare per-step click highlight overlays (skip steps inside cut ranges)
    onProgress?.(0.2, 'Membuat overlay Click Highlight per langkah...');
    const highlightInputs: Array<{
      fileName: string;
      startSec: number;
      endSec: number;
    }> = [];

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      const planItem = syncPlan.items[i];
      if (!planItem || planItem.isCut) continue;
      const hlBytes = await renderClickHighlightPng(
        step,
        i + 1,
        project.highlightSettings,
        layout,
        contentSize,
      );
      if (hlBytes) {
        const fileName = `hl_${i + 1}.png`;
        await writeTemp(fileName, hlBytes);
        highlightInputs.push({
          fileName,
          startSec: planItem.highlightStartSec,
          endSec: planItem.highlightEndSec,
        });
      }
    }

    // Prepare per-step voiceover audio inputs with guaranteed non-overlapping sequential timing
    const audioInputs: Array<{
      fileName: string;
      delayMs: number;
      durationMs: number;
    }> = [];
    let prevAudioEndMs = 0;

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      const planItem = syncPlan.items[i];
      if (step.audioBlob && planItem && !planItem.isCut) {
        const fileName = `audio_${i + 1}.wav`;
        const bytes = new Uint8Array(await step.audioBlob.arrayBuffer());
        await writeTemp(fileName, bytes);

        const plannedDelayMs = Math.round(planItem.adjustedStartSec * 1000);
        const delayMs =
          prevAudioEndMs > 0
            ? Math.max(plannedDelayMs, prevAudioEndMs + 180)
            : plannedDelayMs;
        const durMs = Math.max(200, step.audioDurationMs ?? 2000);
        prevAudioEndMs = delayMs + durMs;

        audioInputs.push({
          fileName,
          delayMs,
          durationMs: durMs,
        });
      }
    }

    // Build combined voiceover_full.wav with smooth fade-in/out & trimmed dead edges
    // so transitions between steps flow seamlessly without clicks or abrupt cuts.
    let voiceoverFullBlob: Blob | undefined;
    let voiceoverTotalSec = 0;
    if (audioInputs.length > 0) {
      onProgress?.(0.32, 'Menggabungkan & menghaluskan transisi audio voiceover...');
      const audioArgs: string[] = [];
      audioInputs.forEach((a) => audioArgs.push('-i', a.fileName));

      const filterParts: string[] = [];
      const mixLabels: string[] = [];
      audioInputs.forEach((a, idx) => {
        const lbl = `a${idx}`;
        // Uniform stereo 44.1kHz, trim leading/trailing dead silence, add gentle
        // 20ms fade-in & 35ms fade-out, then place at exact non-overlapping delay.
        filterParts.push(
          `[${idx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,` +
            `silenceremove=start_periods=1:start_silence=0.05:start_threshold=-45dB,` +
            `areverse,silenceremove=start_periods=1:start_silence=0.10:start_threshold=-45dB,afade=t=in:d=0.035,areverse,` +
            `afade=t=in:d=0.02,adelay=${a.delayMs}|${a.delayMs}[${lbl}]`,
        );
        mixLabels.push(`[${lbl}]`);
      });

      if (audioInputs.length === 1) {
        filterParts.push(
          `${mixLabels[0]}loudnorm=I=-16:TP=-1.5:LRA=11[aout]`,
        );
      } else {
        filterParts.push(
          `${mixLabels.join('')}amix=inputs=${audioInputs.length}:duration=longest:dropout_transition=0:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[aout]`,
        );
      }

      activePass = 'audio';
      await execChecked(
        [
          ...audioArgs,
          '-filter_complex',
          filterParts.join(';'),
          '-map',
          '[aout]',
          '-ar',
          '44100',
          '-ac',
          '2',
          'voiceover_full.wav',
        ],
        'menggabungkan audio voiceover',
      );
      activePass = null;
      createdFiles.push('voiceover_full.wav');
      const voData = (await ffmpeg.readFile('voiceover_full.wav')) as Uint8Array;
      voiceoverFullBlob = new Blob([voData.slice().buffer], {
        type: 'audio/wav',
      });
      voiceoverTotalSec = (prevAudioEndMs + 350) / 1000;
      expectedVideoDurationSec = Math.max(
        expectedVideoDurationSec,
        voiceoverTotalSec,
      );
    }

    // Build main video compositing filtergraph
    onProgress?.(0.45, 'Menggabungkan Browser Frame, Highlight & Freeze-Frame...');
    const outputFps = 24;
    const args: string[] = [
      '-i',
      'video_raw.webm',
      '-framerate',
      String(outputFps),
      '-loop',
      '1',
      '-i',
      'frame_bg.png',
    ];
    let nextInputIdx = 2;

    const hlInputIndices: Array<{
      inputIdx: number;
      startSec: number;
      endSec: number;
    }> = [];
    for (const hl of highlightInputs) {
      args.push('-i', hl.fileName);
      hlInputIndices.push({
        inputIdx: nextInputIdx++,
        startSec: hl.startSec,
        endSec: hl.endSec,
      });
    }

    let voiceoverInputIdx: number | null = null;
    if (voiceoverFullBlob) {
      args.push('-i', 'voiceover_full.wav');
      voiceoverInputIdx = nextInputIdx++;
    }

    const filters: string[] = [];

    // 1. Crop away any black letterbox/pillarbox bars baked in by Chrome tabCapture
    //    when the tab viewport aspect ratio differs from the raw video stream aspect ratio,
    //    then scale cleanly to fit the browser frame viewport at 24fps.
    let cropFilter = '';
    if (
      probedVideoSize &&
      fallbackViewport &&
      probedVideoSize.width > 0 &&
      probedVideoSize.height > 0 &&
      fallbackViewport.width > 0 &&
      fallbackViewport.height > 0
    ) {
      const vidAspect = probedVideoSize.width / probedVideoSize.height;
      const vpAspect = fallbackViewport.width / fallbackViewport.height;
      if (Math.abs(vidAspect - vpAspect) / vpAspect > 0.02) {
        const fit = Math.min(
          probedVideoSize.width / fallbackViewport.width,
          probedVideoSize.height / fallbackViewport.height,
        );
        const cropW = Math.max(
          64,
          Math.min(
            probedVideoSize.width,
            Math.floor((fallbackViewport.width * fit) / 2) * 2,
          ),
        );
        const cropH = Math.max(
          64,
          Math.min(
            probedVideoSize.height,
            Math.floor((fallbackViewport.height * fit) / 2) * 2,
          ),
        );
        const cropX = Math.max(0, Math.floor((probedVideoSize.width - cropW) / 2));
        const cropY = Math.max(0, Math.floor((probedVideoSize.height - cropH) / 2));
        cropFilter = `crop=${cropW}:${cropH}:${cropX}:${cropY},`;
      }
    }

    filters.push(
      `[0:v]fps=${outputFps},${cropFilter}scale=${layout.videoW}:${layout.videoH}:force_original_aspect_ratio=decrease,pad=${layout.videoW}:${layout.videoH}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1[vscaled]`,
    );

    // 2. Apply Video Cut ranges and/or Auto Freeze-Frame in one unified trim+concat pass
    const mergedCuts = mergeCutRanges(
      project.cutRanges,
      syncPlan.totalOriginalSec,
    );
    const keptRanges = computeKeptRanges(mergedCuts, syncPlan.totalOriginalSec);
    const freezePoints =
      project.syncMode === 'auto-freeze'
        ? syncPlan.items.filter((it) => !it.isCut && it.freezeAddedSec > 0)
        : [];
    let currentVideoLabel = 'vscaled';

    if (mergedCuts.length > 0 || freezePoints.length > 0) {
      // Build timeline sub-segments from keptRanges, further split at each freeze point
      interface TimelineSegment {
        startSec: number;
        endSec?: number;
        freezeSec: number;
      }

      const freezeAtMap = freezePoints
        .map((fp) => ({
          atOrigSec: Number((fp.originalStartSec + fp.gapToNextSec).toFixed(2)),
          freezeSec: fp.freezeAddedSec,
        }))
        .sort((a, b) => a.atOrigSec - b.atOrigSec);

      const segments: TimelineSegment[] = [];
      for (let rIdx = 0; rIdx < keptRanges.length; rIdx++) {
        const range = keptRanges[rIdx];
        const isLastRange = rIdx === keptRanges.length - 1;
        let cursor = range.startSec;

        for (const fp of freezeAtMap) {
          if (fp.atOrigSec > cursor + 0.08 && fp.atOrigSec <= range.endSec + 0.05) {
            const cutAt = Math.min(range.endSec, fp.atOrigSec);
            segments.push({
              startSec: Number(cursor.toFixed(2)),
              endSec: Number(cutAt.toFixed(2)),
              freezeSec: fp.freezeSec,
            });
            cursor = cutAt;
          }
        }

        if (range.endSec - cursor >= 0.05 || segments.length === 0) {
          segments.push({
            startSec: Number(cursor.toFixed(2)),
            endSec:
              isLastRange && mergedCuts.length === 0
                ? undefined
                : Number(range.endSec.toFixed(2)),
            freezeSec: 0,
          });
        }
      }

      if (segments.length === 1) {
        const seg = segments[0];
        const trimExpr =
          seg.endSec !== undefined
            ? `trim=start=${seg.startSec}:end=${seg.endSec}`
            : `trim=start=${seg.startSec}`;
        const tpadExpr =
          seg.freezeSec > 0
            ? `,tpad=stop_mode=clone:stop_duration=${seg.freezeSec}`
            : '';
        filters.push(
          `[vscaled]${trimExpr},setpts=PTS-STARTPTS${tpadExpr}[vcut]`,
        );
        currentVideoLabel = 'vcut';
      } else if (segments.length > 1) {
        const splitOutputs = segments.map((_, i) => `[vsp${i}]`).join('');
        filters.push(`[vscaled]split=${segments.length}${splitOutputs}`);

        const segLabels: string[] = [];
        segments.forEach((seg, idx) => {
          const trimExpr =
            seg.endSec !== undefined
              ? `trim=start=${seg.startSec}:end=${seg.endSec}`
              : `trim=start=${seg.startSec}`;
          const tpadExpr =
            seg.freezeSec > 0
              ? `,tpad=stop_mode=clone:stop_duration=${seg.freezeSec}`
              : '';
          const lbl = `vseg${idx}`;
          filters.push(
            `[vsp${idx}]${trimExpr},setpts=PTS-STARTPTS${tpadExpr}[${lbl}]`,
          );
          segLabels.push(`[${lbl}]`);
        });

        filters.push(
          `${segLabels.join('')}concat=n=${segLabels.length}:v=1:a=0[vcut]`,
        );
        currentVideoLabel = 'vcut';
      }
    }

    // Ensure the final frame extends long enough so the last step's voiceover
    // is never cut off early when narration outlasts the raw recording.
    const extraTailSec = Math.max(
      0,
      Number((voiceoverTotalSec - syncPlan.totalFinalSec + 0.5).toFixed(2)),
    );
    if (voiceoverFullBlob && extraTailSec > 0.1) {
      filters.push(
        `[${currentVideoLabel}]tpad=stop_mode=clone:stop_duration=${extraTailSec}[vtail]`,
      );
      currentVideoLabel = 'vtail';
    }

    // 3. Composite video onto Browser Window Frame background
    filters.push(
      `[1:v][${currentVideoLabel}]overlay=x=${layout.videoX}:y=${layout.videoY}:shortest=1[vframed]`,
    );
    currentVideoLabel = 'vframed';

    // 4. Composite per-step Click Highlight overlays with exact time windows
    hlInputIndices.forEach((hl, idx) => {
      const outLbl = `vhl${idx}`;
      filters.push(
        `[${currentVideoLabel}][${hl.inputIdx}:v]overlay=x=${layout.videoX}:y=${layout.videoY}:eof_action=repeat:enable='between(t,${hl.startSec},${hl.endSec})'[${outLbl}]`,
      );
      currentVideoLabel = outLbl;
    });

    args.push('-filter_complex', filters.join(';'));
    args.push('-map', `[${currentVideoLabel}]`);

    if (voiceoverInputIdx !== null) {
      args.push('-map', `${voiceoverInputIdx}:a`);
      args.push('-c:a', 'aac', '-b:a', '192k');
    } else {
      args.push('-an');
    }

    args.push(
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-tune',
      'stillimage',
      '-crf',
      '24',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      'tutorial_final.mp4',
    );

    activePass = 'video';
    await execChecked(args, 'merender video final');
    activePass = null;
    createdFiles.push('tutorial_final.mp4');

    onProgress?.(0.96, 'Membaca hasil video MP4...');
    const mp4Data = (await ffmpeg.readFile('tutorial_final.mp4')) as Uint8Array;
    const finalVideoBlob = new Blob([mp4Data.slice().buffer], {
      type: 'video/mp4',
    });

    onProgress?.(1, 'Render selesai!');
    return { finalVideoBlob, voiceoverFullBlob };
  } finally {
    ffmpeg.off('log', onLog);
    // Clean up virtual filesystem to keep browser RAM usage low
    for (const file of createdFiles) {
      await ffmpeg.deleteFile(file).catch(() => {});
    }
  }
}

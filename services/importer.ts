import JSZip from 'jszip';
import { db } from './db';
import { createId, padStepNumber } from './format';
import type {
  FileSystemDirectoryHandleLike,
  FileSystemFileHandleLike,
} from './local-storage';
import { parseTutorialMarkdown } from './markdown';
import {
  createDefaultFrameSettings,
  createDefaultHighlightSettings,
  createDefaultTtsSettings,
  getSettings,
} from './settings';
import type {
  BlurRegion,
  BoundingBox,
  FrameSettings,
  HighlightSettings,
  ProjectRecord,
  RecordingMode,
  StepActionType,
  StepRecord,
  SyncMode,
  TtsSettings,
  VideoCutRange,
  ViewportSize,
} from './types';

interface ExportedMetadataShape {
  schemaVersion?: number;
  project?: {
    title?: string;
    summary?: string;
    sourceUrl?: string;
    sourceDomain?: string;
    mode?: RecordingMode;
    durationMs?: number;
    syncMode?: SyncMode;
    cutRanges?: VideoCutRange[];
    frameSettings?: Partial<FrameSettings>;
    highlightSettings?: Partial<HighlightSettings>;
    ttsSettings?: Partial<TtsSettings>;
    markdownOverride?: string | null;
    createdAt?: string;
  };
  steps?: Array<{
    order?: number;
    timestampMs?: number;
    actionType?: StepActionType;
    pageTitle?: string;
    urlPath?: string;
    elementLabel?: string;
    elementTag?: string;
    inputValue?: string;
    boundingBox?: BoundingBox;
    viewportSize?: ViewportSize;
    dpr?: number;
    blurRegions?: BlurRegion[];
    actionTitle?: string;
    narrationId?: string;
    highlightEnabled?: boolean;
    highlightText?: string;
    audioDurationMs?: number | null;
    screenshotFile?: string | null;
    audioFile?: string | null;
  }>;
}

interface VirtualFileMap {
  getText(relPath: string): Promise<string | null>;
  getBlob(relPath: string, mimeType?: string): Promise<Blob | null>;
  findFirstBySuffix(suffixes: string[]): Promise<{ path: string; blob: Blob } | null>;
}

function probeVideoDurationMs(blob: Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    const done = (ms: number) => {
      URL.revokeObjectURL(url);
      video.src = '';
      resolve(ms);
    };
    const timer = setTimeout(() => done(0), 4000);
    video.onloadedmetadata = () => {
      clearTimeout(timer);
      const ms =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.round(video.duration * 1000)
          : 0;
      done(ms);
    };
    video.onerror = () => {
      clearTimeout(timer);
      done(0);
    };
    video.src = url;
  });
}

async function importFromVirtualFiles(
  files: VirtualFileMap,
  fallbackTitle: string,
): Promise<ProjectRecord> {
  const settings = await getSettings();
  const now = Date.now();
  const newProjectId = createId('proj');

  const metaRaw = await files.getText('script/steps_metadata.json');
  const mdRaw = await files.getText('script/naskah_tutorial.md');

  let meta: ExportedMetadataShape | null = null;
  if (metaRaw) {
    try {
      meta = JSON.parse(metaRaw) as ExportedMetadataShape;
    } catch {
      meta = null;
    }
  }

  // Locate raw video (fallback to final video or any .webm/.mp4 so user can still edit!)
  let rawVideoBlob = await files.getBlob('raw/video_raw.webm', 'video/webm');
  const finalVideoBlob = await files.getBlob('final/tutorial_final.mp4', 'video/mp4');
  if (!rawVideoBlob && finalVideoBlob) {
    rawVideoBlob = finalVideoBlob;
  }
  if (!rawVideoBlob) {
    const anyVid = await files.findFirstBySuffix(['.webm', '.mp4']);
    if (anyVid) rawVideoBlob = anyVid.blob;
  }

  const micRawBlob = await files.getBlob('raw/mic_raw.webm', 'audio/webm');
  const voiceoverFullBlob = await files.getBlob(
    'audio/voiceover_full.wav',
    'audio/wav',
  );

  if (!rawVideoBlob && !meta && !mdRaw) {
    throw new Error(
      'Paket/folder tidak berisi file proyek Mitsuki (steps_metadata.json, naskah_tutorial.md, atau video).',
    );
  }

  const parsedMd = mdRaw ? parseTutorialMarkdown(mdRaw) : null;
  const probedDurationMs = rawVideoBlob
    ? await probeVideoDurationMs(rawVideoBlob)
    : 0;

  const projMeta = meta?.project;
  const sourceDomain = projMeta?.sourceDomain || 'imported.local';
  const title =
    projMeta?.title?.trim() ||
    parsedMd?.title?.trim() ||
    fallbackTitle ||
    'Proyek Impor Mitsuki';

  const project: ProjectRecord = {
    id: newProjectId,
    title,
    summary: projMeta?.summary ?? parsedMd?.summary ?? '',
    createdAt: now,
    updatedAt: now,
    status: 'completed',
    mode: projMeta?.mode ?? 'dom',
    sourceUrl: projMeta?.sourceUrl ?? '',
    sourceDomain,
    durationMs: projMeta?.durationMs || probedDurationMs || 5000,
    frameSettings: {
      ...createDefaultFrameSettings(sourceDomain),
      ...(projMeta?.frameSettings ?? {}),
    },
    highlightSettings: {
      ...createDefaultHighlightSettings(),
      ...(projMeta?.highlightSettings ?? {}),
    },
    ttsSettings: {
      ...createDefaultTtsSettings(settings),
      ...(projMeta?.ttsSettings ?? {}),
    },
    syncMode: projMeta?.syncMode ?? 'auto-freeze',
    cutRanges: Array.isArray(projMeta?.cutRanges) ? projMeta.cutRanges : [],
    markdownOverride: projMeta?.markdownOverride ?? undefined,
  };

  const importedSteps: StepRecord[] = [];
  if (meta?.steps && meta.steps.length > 0) {
    for (let i = 0; i < meta.steps.length; i++) {
      const s = meta.steps[i];
      const num = padStepNumber(i + 1);
      const shotPath = s.screenshotFile || `raw/screenshots/step_${num}.png`;
      const audioPath = s.audioFile || `audio/step_${num}.wav`;

      const [screenshotBlob, audioBlob] = await Promise.all([
        files.getBlob(shotPath, 'image/png'),
        files.getBlob(audioPath, 'audio/wav'),
      ]);

      importedSteps.push({
        id: createId('step'),
        projectId: newProjectId,
        order: i + 1,
        timestampMs: s.timestampMs ?? i * 3000,
        actionType: s.actionType ?? 'click',
        pageTitle: s.pageTitle ?? title,
        urlPath: s.urlPath ?? '/',
        elementLabel: s.elementLabel ?? s.actionTitle ?? `Langkah ${i + 1}`,
        elementTag: s.elementTag ?? 'element',
        inputValue: s.inputValue,
        boundingBox: s.boundingBox,
        viewportSize: s.viewportSize,
        dpr: s.dpr,
        screenshotBlob: screenshotBlob ?? undefined,
        blurRegions: Array.isArray(s.blurRegions) ? s.blurRegions : [],
        actionTitle: s.actionTitle ?? `Langkah ${i + 1}`,
        narrationId: s.narrationId ?? '',
        highlightEnabled: s.highlightEnabled ?? Boolean(s.boundingBox),
        highlightText: s.highlightText || undefined,
        audioBlob: audioBlob ?? undefined,
        audioDurationMs: s.audioDurationMs ?? undefined,
      });
    }
  } else if (parsedMd && parsedMd.steps.length > 0) {
    for (let i = 0; i < parsedMd.steps.length; i++) {
      const entry = parsedMd.steps[i];
      importedSteps.push({
        id: createId('step'),
        projectId: newProjectId,
        order: i + 1,
        timestampMs: entry.timestampMs ?? i * 3000,
        actionType: 'manual_bookmark',
        pageTitle: title,
        urlPath: '/',
        elementLabel: entry.actionTitle || `Langkah ${i + 1}`,
        elementTag: 'bookmark',
        blurRegions: [],
        actionTitle: entry.actionTitle || `Langkah ${i + 1}`,
        narrationId: entry.narration || entry.actionTitle || '',
        highlightEnabled: false,
      });
    }
  } else {
    importedSteps.push({
      id: createId('step'),
      projectId: newProjectId,
      order: 1,
      timestampMs: 0,
      actionType: 'navigate',
      pageTitle: title,
      urlPath: '/',
      elementLabel: title,
      elementTag: 'document',
      blurRegions: [],
      actionTitle: `Buka "${title}"`,
      narrationId: `Panduan ${title}.`,
      highlightEnabled: false,
    });
  }

  await db.transaction(
    'rw',
    [db.projects, db.steps, db.videoChunks, db.renderedOutputs],
    async () => {
      await db.projects.add(project);
      if (importedSteps.length > 0) {
        await db.steps.bulkAdd(importedSteps);
      }
      if (rawVideoBlob) {
        await db.videoChunks.add({
          projectId: newProjectId,
          kind: 'video',
          index: 0,
          blob: rawVideoBlob,
          createdAt: now,
        });
      }
      if (micRawBlob) {
        await db.videoChunks.add({
          projectId: newProjectId,
          kind: 'mic',
          index: 0,
          blob: micRawBlob,
          createdAt: now,
        });
      }
      if (finalVideoBlob || voiceoverFullBlob) {
        await db.renderedOutputs.put({
          projectId: newProjectId,
          finalVideoBlob: finalVideoBlob ?? undefined,
          voiceoverFullBlob: voiceoverFullBlob ?? undefined,
          renderedAt: now,
        });
      }
    },
  );

  return project;
}

/**
 * Import a full editable Mitsuki project from an exported `.zip` archive.
 */
export async function importProjectFromZip(file: File): Promise<ProjectRecord> {
  const zip = await JSZip.loadAsync(file);

  // Detect optional single root folder prefix (e.g. "2026-12-28_tutorial/")
  const allPaths = Object.keys(zip.files).filter((p) => !zip.files[p].dir);
  let prefix = '';
  const metaEntry = allPaths.find((p) =>
    p.endsWith('script/steps_metadata.json'),
  );
  if (metaEntry) {
    prefix = metaEntry.slice(
      0,
      metaEntry.length - 'script/steps_metadata.json'.length,
    );
  } else if (allPaths.length > 0) {
    const firstSlash = allPaths[0].indexOf('/');
    if (firstSlash > 0) {
      const candidate = allPaths[0].slice(0, firstSlash + 1);
      if (allPaths.every((p) => p.startsWith(candidate))) {
        prefix = candidate;
      }
    }
  }

  const virtualFiles: VirtualFileMap = {
    async getText(relPath) {
      const entry = zip.file(prefix + relPath) ?? zip.file(relPath);
      if (!entry) return null;
      return entry.async('string');
    },
    async getBlob(relPath, mimeType) {
      const entry = zip.file(prefix + relPath) ?? zip.file(relPath);
      if (!entry) return null;
      const raw = await entry.async('blob');
      return mimeType ? new Blob([raw], { type: mimeType }) : raw;
    },
    async findFirstBySuffix(suffixes) {
      const found = allPaths.find((p) =>
        suffixes.some((s) => p.toLowerCase().endsWith(s)),
      );
      if (!found) return null;
      const entry = zip.file(found);
      if (!entry) return null;
      const mime = found.toLowerCase().endsWith('.mp4')
        ? 'video/mp4'
        : 'video/webm';
      const raw = await entry.async('blob');
      return { path: found, blob: new Blob([raw], { type: mime }) };
    },
  };

  const fallbackTitle = file.name.replace(/\.zip$/i, '').replace(/[_-]+/g, ' ');
  return importFromVirtualFiles(virtualFiles, fallbackTitle);
}

async function resolveRelativeFileHandle(
  rootDir: FileSystemDirectoryHandleLike,
  relPath: string,
): Promise<FileSystemFileHandleLike | null> {
  const segments = relPath.split('/').filter(Boolean);
  const fileName = segments.pop();
  if (!fileName) return null;
  let dir = rootDir;
  try {
    for (const seg of segments) {
      dir = await dir.getDirectoryHandle(seg, { create: false });
    }
    return await dir.getFileHandle(fileName, { create: false });
  } catch {
    return null;
  }
}

async function findFirstFileBySuffixInDir(
  dir: FileSystemDirectoryHandleLike,
  suffixes: string[],
  depth = 0,
): Promise<{ path: string; blob: Blob } | null> {
  if (depth > 3 || !dir.values) return null;
  for await (const entry of dir.values()) {
    if (entry.kind === 'file') {
      const fh = entry as FileSystemFileHandleLike;
      if (suffixes.some((s) => fh.name.toLowerCase().endsWith(s))) {
        const f = await fh.getFile();
        return { path: fh.name, blob: f };
      }
    } else if (entry.kind === 'directory') {
      const nested = await findFirstFileBySuffixInDir(
        entry as FileSystemDirectoryHandleLike,
        suffixes,
        depth + 1,
      );
      if (nested) return nested;
    }
  }
  return null;
}

/**
 * Import a full editable Mitsuki project from a FileList selected via
 * `<input type="file" webkitdirectory multiple />` (works in all browsers).
 */
export async function importProjectFromFileList(
  fileList: FileList | File[],
): Promise<ProjectRecord> {
  const arr = Array.from(fileList);
  if (arr.length === 0) {
    throw new Error('Folder yang dipilih kosong.');
  }

  const byRelPath = new Map<string, File>();
  const allPaths: string[] = [];
  for (const f of arr) {
    const rawRel =
      (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    const norm = rawRel.replace(/\\/g, '/').replace(/^\/+/, '');
    byRelPath.set(norm, f);
    allPaths.push(norm);
  }

  // Strip common top-level folder prefix (e.g. "2026-12-28_tutorial/")
  let prefix = '';
  const metaPath = allPaths.find((p) =>
    p.endsWith('script/steps_metadata.json'),
  );
  if (metaPath) {
    prefix = metaPath.slice(
      0,
      metaPath.length - 'script/steps_metadata.json'.length,
    );
  } else {
    const firstSlash = allPaths[0].indexOf('/');
    if (firstSlash > 0) {
      const candidate = allPaths[0].slice(0, firstSlash + 1);
      if (allPaths.every((p) => p.startsWith(candidate))) {
        prefix = candidate;
      }
    }
  }

  const virtualFiles: VirtualFileMap = {
    async getText(relPath) {
      const f = byRelPath.get(prefix + relPath) ?? byRelPath.get(relPath);
      return f ? f.text() : null;
    },
    async getBlob(relPath, mimeType) {
      const f = byRelPath.get(prefix + relPath) ?? byRelPath.get(relPath);
      if (!f) return null;
      return mimeType && !f.type ? new Blob([f], { type: mimeType }) : f;
    },
    async findFirstBySuffix(suffixes) {
      const found = allPaths.find((p) =>
        suffixes.some((s) => p.toLowerCase().endsWith(s)),
      );
      if (!found) return null;
      const f = byRelPath.get(found);
      return f ? { path: found, blob: f } : null;
    },
  };

  const rootName = prefix.replace(/\/+$/, '').split('/').pop() || 'Proyek Impor';
  return importFromVirtualFiles(virtualFiles, rootName.replace(/[_-]+/g, ' '));
}

/**
 * Import a full editable Mitsuki project from a local folder via showDirectoryPicker.
 */
export async function importProjectFromLocalFolder(): Promise<ProjectRecord> {
  const picker = (
    window as unknown as {
      showDirectoryPicker?: (opts?: {
        mode?: 'read' | 'readwrite';
      }) => Promise<FileSystemDirectoryHandleLike>;
    }
  ).showDirectoryPicker;

  if (!picker) {
    throw new Error(
      'Browser ini tidak mendukung File System Access API. Gunakan Import (.zip).',
    );
  }

  const rootDir = await picker({ mode: 'read' });

  const virtualFiles: VirtualFileMap = {
    async getText(relPath) {
      const fh = await resolveRelativeFileHandle(rootDir, relPath);
      if (!fh) return null;
      const f = await fh.getFile();
      return f.text();
    },
    async getBlob(relPath, mimeType) {
      const fh = await resolveRelativeFileHandle(rootDir, relPath);
      if (!fh) return null;
      const f = await fh.getFile();
      return mimeType && !f.type ? new Blob([f], { type: mimeType }) : f;
    },
    async findFirstBySuffix(suffixes) {
      return findFirstFileBySuffixInDir(rootDir, suffixes);
    },
  };

  const fallbackTitle = (rootDir.name || 'Proyek Impor').replace(/[_-]+/g, ' ');
  return importFromVirtualFiles(virtualFiles, fallbackTitle);
}

/**
 * Import a standalone video file (.webm / .mp4) + optional Markdown script (.md)
 * as a new editable project in Mitsuki Studio.
 */
export async function importStandaloneVideoAndMarkdown(params: {
  videoFile: File;
  markdownFile?: File | null;
  title?: string;
}): Promise<ProjectRecord> {
  const { videoFile, markdownFile, title: customTitle } = params;
  const settings = await getSettings();
  const now = Date.now();
  const newProjectId = createId('proj');

  const mdText = markdownFile ? await markdownFile.text() : null;
  const parsedMd = mdText ? parseTutorialMarkdown(mdText) : null;
  const durationMs = (await probeVideoDurationMs(videoFile)) || 5000;

  const baseName = videoFile.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  const title =
    customTitle?.trim() || parsedMd?.title?.trim() || baseName || 'Video Impor';

  const project: ProjectRecord = {
    id: newProjectId,
    title,
    summary: parsedMd?.summary ?? '',
    createdAt: now,
    updatedAt: now,
    status: 'completed',
    mode: 'dom',
    sourceUrl: '',
    sourceDomain: 'imported.local',
    durationMs,
    frameSettings: createDefaultFrameSettings('imported.local'),
    highlightSettings: createDefaultHighlightSettings(),
    ttsSettings: createDefaultTtsSettings(settings),
    syncMode: 'auto-freeze',
    cutRanges: [],
  };

  const importedSteps: StepRecord[] = [];
  if (parsedMd && parsedMd.steps.length > 0) {
    const stepSpacingMs = Math.max(
      1500,
      Math.floor(durationMs / Math.max(1, parsedMd.steps.length)),
    );
    for (let i = 0; i < parsedMd.steps.length; i++) {
      const entry = parsedMd.steps[i];
      importedSteps.push({
        id: createId('step'),
        projectId: newProjectId,
        order: i + 1,
        timestampMs: entry.timestampMs ?? i * stepSpacingMs,
        actionType: 'manual_bookmark',
        pageTitle: title,
        urlPath: '/',
        elementLabel: entry.actionTitle || `Langkah ${i + 1}`,
        elementTag: 'bookmark',
        blurRegions: [],
        actionTitle: entry.actionTitle || `Langkah ${i + 1}`,
        narrationId: entry.narration || entry.actionTitle || '',
        highlightEnabled: false,
      });
    }
  } else {
    importedSteps.push({
      id: createId('step'),
      projectId: newProjectId,
      order: 1,
      timestampMs: 0,
      actionType: 'navigate',
      pageTitle: title,
      urlPath: '/',
      elementLabel: title,
      elementTag: 'document',
      blurRegions: [],
      actionTitle: `Buka "${title}"`,
      narrationId: `Panduan ${title}.`,
      highlightEnabled: false,
    });
  }

  await db.transaction('rw', [db.projects, db.steps, db.videoChunks], async () => {
    await db.projects.add(project);
    await db.steps.bulkAdd(importedSteps);
    await db.videoChunks.add({
      projectId: newProjectId,
      kind: 'video',
      index: 0,
      blob: videoFile,
      createdAt: now,
    });
  });

  return project;
}

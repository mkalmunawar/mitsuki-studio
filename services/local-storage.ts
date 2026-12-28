import { db } from './db';
import { formatDateSlug, padStepNumber, slugify } from './format';
import { generateTutorialMarkdown } from './markdown';
import { saveSettings } from './settings';
import type { ProjectRecord, StepRecord, StorageSlot } from './types';

export interface FileSystemWritableLike {
  write(data: Blob | string): Promise<void>;
  close(): Promise<void>;
}

export interface FileSystemFileHandleLike {
  kind?: 'file';
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<FileSystemWritableLike>;
}

export interface FileSystemDirectoryHandleLike {
  kind?: 'directory';
  name: string;
  getDirectoryHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FileSystemDirectoryHandleLike>;
  getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FileSystemFileHandleLike>;
  queryPermission?(opts?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>;
  requestPermission?(opts?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>;
  values?(): AsyncIterable<FileSystemDirectoryHandleLike | FileSystemFileHandleLike>;
}

export type StoragePermissionStatus =
  | 'unset'
  | 'granted'
  | 'prompt'
  | 'denied'
  | 'unsupported';

export interface StorageSlotInfo {
  slot: StorageSlot;
  name: string;
  permission: StoragePermissionStatus;
}

export function isDirectoryPickerSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown })
      .showDirectoryPicker === 'function'
  );
}

export function getProjectSubfolderName(project: ProjectRecord): string {
  return `${formatDateSlug(project.createdAt)}_${slugify(project.title)}`;
}

async function writeRelativeFile(
  rootDir: FileSystemDirectoryHandleLike,
  relativePath: string,
  content: Blob | string,
): Promise<void> {
  const segments = relativePath.split('/').filter(Boolean);
  const fileName = segments.pop();
  if (!fileName) return;

  let currentDir = rootDir;
  for (const dirName of segments) {
    currentDir = await currentDir.getDirectoryHandle(dirName, { create: true });
  }
  const fileHandle = await currentDir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
}

export async function getStorageHandle(
  slot: StorageSlot,
): Promise<FileSystemDirectoryHandleLike | null> {
  const rec = await db.storageHandles.get(slot);
  if (!rec?.handle) return null;
  return rec.handle as FileSystemDirectoryHandleLike;
}

export async function getStorageSlotInfo(
  slot: StorageSlot,
): Promise<StorageSlotInfo> {
  if (!isDirectoryPickerSupported()) {
    return { slot, name: '', permission: 'unsupported' };
  }
  const rec = await db.storageHandles.get(slot);
  if (!rec?.handle) {
    return { slot, name: '', permission: 'unset' };
  }
  const handle = rec.handle as FileSystemDirectoryHandleLike;
  let permission: StoragePermissionStatus = 'granted';
  try {
    if (handle.queryPermission) {
      const state = await handle.queryPermission({ mode: 'readwrite' });
      permission = state;
    }
  } catch {
    permission = 'prompt';
  }
  return {
    slot,
    name: rec.name || handle.name || 'Folder Lokal',
    permission,
  };
}

export async function ensureStoragePermission(
  slot: StorageSlot,
  requestIfNeeded: boolean,
): Promise<FileSystemDirectoryHandleLike | null> {
  const handle = await getStorageHandle(slot);
  if (!handle) return null;

  try {
    if (handle.queryPermission) {
      const state = await handle.queryPermission({ mode: 'readwrite' });
      if (state === 'granted') return handle;
      if (!requestIfNeeded) return null;
      if (handle.requestPermission) {
        const next = await handle.requestPermission({ mode: 'readwrite' });
        return next === 'granted' ? handle : null;
      }
      return null;
    }
    return handle;
  } catch {
    return null;
  }
}

export async function pickStorageDirectory(
  target: StorageSlot | 'both',
): Promise<{ name: string }> {
  const picker = (
    window as unknown as {
      showDirectoryPicker?: (opts?: {
        id?: string;
        mode?: 'read' | 'readwrite';
      }) => Promise<FileSystemDirectoryHandleLike>;
    }
  ).showDirectoryPicker;

  if (!picker) {
    throw new Error(
      'Browser ini tidak mendukung File System Access API (showDirectoryPicker).',
    );
  }

  const handle = await picker({
    id: target === 'both' ? 'mitsuki-storage' : `mitsuki-storage-${target}`,
    mode: 'readwrite',
  });

  const now = Date.now();
  const folderName = handle.name || 'Folder Lokal';

  if (target === 'raw' || target === 'both') {
    await db.storageHandles.put({
      id: 'raw',
      name: folderName,
      handle,
      updatedAt: now,
    });
  }
  if (target === 'final' || target === 'both') {
    await db.storageHandles.put({
      id: 'final',
      name: folderName,
      handle,
      updatedAt: now,
    });
  }

  await saveSettings({
    ...(target === 'raw' || target === 'both'
      ? { localRawFolderName: folderName }
      : {}),
    ...(target === 'final' || target === 'both'
      ? { localFinalFolderName: folderName }
      : {}),
  });

  return { name: folderName };
}

export async function clearStorageDirectory(
  target: StorageSlot | 'both',
): Promise<void> {
  if (target === 'raw' || target === 'both') {
    await db.storageHandles.delete('raw');
  }
  if (target === 'final' || target === 'both') {
    await db.storageHandles.delete('final');
  }
  await saveSettings({
    ...(target === 'raw' || target === 'both' ? { localRawFolderName: '' } : {}),
    ...(target === 'final' || target === 'both'
      ? { localFinalFolderName: '' }
      : {}),
  });
}

export function sanitizeDownloadSubpath(input: string, fallback: string): string {
  const cleaned = input
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.\.+/g, '')
    .replace(/[<>:"|?*]/g, '_');
  return cleaned || fallback;
}

export async function downloadBlobToSubpath(
  content: Blob | string,
  filename: string,
): Promise<void> {
  const blob =
    typeof content === 'string'
      ? new Blob([content], { type: 'text/plain;charset=utf-8' })
      : content;
  const url = URL.createObjectURL(blob);
  try {
    if (chrome.downloads?.download) {
      await new Promise<void>((resolve, reject) => {
        chrome.downloads.download(
          {
            url,
            filename,
            conflictAction: 'overwrite',
            saveAs: false,
          },
          (downloadId) => {
            if (chrome.runtime.lastError || downloadId === undefined) {
              reject(
                new Error(
                  chrome.runtime.lastError?.message ||
                    'Gagal menyimpan file via chrome.downloads.',
                ),
              );
            } else {
              resolve();
            }
          },
        );
      });
    } else {
      const a = document.createElement('a');
      a.href = url;
      a.download = filename.split('/').pop() || 'download';
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

export async function saveRawAssetsToDefaultFolder(params: {
  project: ProjectRecord;
  steps: StepRecord[];
  rawVideoBlob: Blob;
  micBlob?: Blob | null;
  metadataJson: string;
  fallbackSubfolder?: string;
  requestPermission?: boolean;
}): Promise<{ saved: boolean; pathLabel?: string; needsPermission?: boolean }> {
  const {
    project,
    steps,
    rawVideoBlob,
    micBlob,
    metadataJson,
    fallbackSubfolder,
    requestPermission = false,
  } = params;
  const folderName = getProjectSubfolderName(project);
  const mdContent =
    project.markdownOverride ?? generateTutorialMarkdown(project, steps);

  // 1. Prefer File System Access API directory handle when supported & configured
  if (isDirectoryPickerSupported()) {
    const existing = await getStorageHandle('raw');
    if (existing) {
      const dir = await ensureStoragePermission('raw', requestPermission);
      if (!dir) return { saved: false, needsPermission: true };

      const projectDir = await dir.getDirectoryHandle(folderName, {
        create: true,
      });

      await writeRelativeFile(projectDir, 'raw/video_raw.webm', rawVideoBlob);
      if (micBlob && micBlob.size > 0) {
        await writeRelativeFile(projectDir, 'raw/mic_raw.webm', micBlob);
      }

      for (let i = 0; i < steps.length; i++) {
        const step = steps[i];
        const num = padStepNumber(i + 1);
        const shot = step.blurredScreenshotBlob ?? step.screenshotBlob;
        if (shot) {
          await writeRelativeFile(
            projectDir,
            `raw/screenshots/step_${num}.png`,
            shot,
          );
        }
      }

      await writeRelativeFile(projectDir, 'script/naskah_tutorial.md', mdContent);
      await writeRelativeFile(
        projectDir,
        'script/steps_metadata.json',
        metadataJson,
      );

      return { saved: true, pathLabel: `${dir.name}/${folderName}/raw/` };
    }
  }

  // 2. Universal fallback via chrome.downloads subfolder (works in Brave, Chrome, Edge, etc.)
  if (fallbackSubfolder?.trim()) {
    const base = sanitizeDownloadSubpath(fallbackSubfolder, 'Mitsuki/raw');
    const prefix = `${base}/${folderName}`;
    await downloadBlobToSubpath(rawVideoBlob, `${prefix}/raw/video_raw.webm`);
    if (micBlob && micBlob.size > 0) {
      await downloadBlobToSubpath(micBlob, `${prefix}/raw/mic_raw.webm`);
    }
    await downloadBlobToSubpath(mdContent, `${prefix}/script/naskah_tutorial.md`);
    await downloadBlobToSubpath(
      metadataJson,
      `${prefix}/script/steps_metadata.json`,
    );
    return { saved: true, pathLabel: `Downloads/${prefix}/` };
  }

  return { saved: false };
}

export async function saveFinalAssetsToDefaultFolder(params: {
  project: ProjectRecord;
  finalVideoBlob: Blob;
  voiceoverFullBlob?: Blob;
  fallbackSubfolder?: string;
  requestPermission?: boolean;
}): Promise<{ saved: boolean; pathLabel?: string; needsPermission?: boolean }> {
  const {
    project,
    finalVideoBlob,
    voiceoverFullBlob,
    fallbackSubfolder,
    requestPermission = false,
  } = params;
  const folderName = getProjectSubfolderName(project);

  // 1. Prefer File System Access API directory handle when supported & configured
  if (isDirectoryPickerSupported()) {
    const existing = await getStorageHandle('final');
    if (existing) {
      const dir = await ensureStoragePermission('final', requestPermission);
      if (!dir) return { saved: false, needsPermission: true };

      const projectDir = await dir.getDirectoryHandle(folderName, {
        create: true,
      });

      await writeRelativeFile(
        projectDir,
        'final/tutorial_final.mp4',
        finalVideoBlob,
      );
      if (voiceoverFullBlob && voiceoverFullBlob.size > 0) {
        await writeRelativeFile(
          projectDir,
          'audio/voiceover_full.wav',
          voiceoverFullBlob,
        );
      }

      return { saved: true, pathLabel: `${dir.name}/${folderName}/final/` };
    }
  }

  // 2. Universal fallback via chrome.downloads subfolder
  if (fallbackSubfolder?.trim()) {
    const base = sanitizeDownloadSubpath(fallbackSubfolder, 'Mitsuki/final');
    const prefix = `${base}/${folderName}`;
    await downloadBlobToSubpath(
      finalVideoBlob,
      `${prefix}/final/tutorial_final.mp4`,
    );
    if (voiceoverFullBlob && voiceoverFullBlob.size > 0) {
      await downloadBlobToSubpath(
        voiceoverFullBlob,
        `${prefix}/audio/voiceover_full.wav`,
      );
    }
    return { saved: true, pathLabel: `Downloads/${prefix}/` };
  }

  return { saved: false };
}

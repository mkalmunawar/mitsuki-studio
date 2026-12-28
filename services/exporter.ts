import JSZip from 'jszip';
import { assembleMediaBlob, db } from './db';
import { formatDateSlug, padStepNumber, slugify } from './format';
import {
  downloadBlobToSubpath,
  ensureStoragePermission,
  isDirectoryPickerSupported,
  sanitizeDownloadSubpath,
  type FileSystemDirectoryHandleLike,
} from './local-storage';
import { generateTutorialMarkdown } from './markdown';
import type { ProjectRecord, StepRecord } from './types';

export function getProjectFolderName(project: ProjectRecord): string {
  return `${formatDateSlug(project.createdAt)}_${slugify(project.title)}`;
}

export function buildStepsMetadataJson(
  project: ProjectRecord,
  steps: StepRecord[],
): string {
  const payload = {
    schemaVersion: 2,
    project: {
      id: project.id,
      title: project.title,
      summary: project.summary,
      sourceUrl: project.sourceUrl,
      sourceDomain: project.sourceDomain,
      mode: project.mode,
      durationMs: project.durationMs,
      syncMode: project.syncMode,
      cutRanges: project.cutRanges ?? [],
      frameSettings: project.frameSettings,
      highlightSettings: project.highlightSettings,
      ttsSettings: project.ttsSettings,
      markdownOverride: project.markdownOverride ?? null,
      createdAt: new Date(project.createdAt).toISOString(),
    },
    steps: steps.map((s, idx) => ({
      id: s.id,
      order: idx + 1,
      timestampMs: s.timestampMs,
      actionType: s.actionType,
      pageTitle: s.pageTitle,
      urlPath: s.urlPath,
      elementLabel: s.elementLabel,
      elementTag: s.elementTag,
      inputValue: s.inputValue,
      boundingBox: s.boundingBox,
      viewportSize: s.viewportSize,
      dpr: s.dpr,
      blurRegions: s.blurRegions ?? [],
      actionTitle: s.actionTitle,
      narrationId: s.narrationId,
      highlightEnabled: s.highlightEnabled,
      highlightText: s.highlightText ?? '',
      audioDurationMs: s.audioDurationMs ?? null,
      screenshotFile:
        s.blurredScreenshotBlob || s.screenshotBlob
          ? `raw/screenshots/step_${padStepNumber(idx + 1)}.png`
          : null,
      audioFile: s.audioBlob
        ? `audio/step_${padStepNumber(idx + 1)}.wav`
        : null,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export interface ExportFileEntry {
  path: string;
  content: Blob | string;
}

export async function collectExportFiles(
  project: ProjectRecord,
  steps: StepRecord[],
): Promise<ExportFileEntry[]> {
  const entries: ExportFileEntry[] = [];

  const videoRaw = await assembleMediaBlob(project.id, 'video');
  if (videoRaw) {
    entries.push({ path: 'raw/video_raw.webm', content: videoRaw });
  }

  const micRaw = await assembleMediaBlob(project.id, 'mic');
  if (micRaw) {
    entries.push({ path: 'raw/mic_raw.webm', content: micRaw });
  }

  steps.forEach((step, idx) => {
    const num = padStepNumber(idx + 1);
    const shot = step.blurredScreenshotBlob ?? step.screenshotBlob;
    if (shot) {
      entries.push({ path: `raw/screenshots/step_${num}.png`, content: shot });
    }
    if (step.audioBlob) {
      entries.push({ path: `audio/step_${num}.wav`, content: step.audioBlob });
    }
  });

  const mdContent =
    project.markdownOverride ?? generateTutorialMarkdown(project, steps);
  entries.push({ path: 'script/naskah_tutorial.md', content: mdContent });
  entries.push({
    path: 'script/steps_metadata.json',
    content: buildStepsMetadataJson(project, steps),
  });

  const rendered = await db.renderedOutputs.get(project.id);
  if (rendered?.voiceoverFullBlob) {
    entries.push({
      path: 'audio/voiceover_full.wav',
      content: rendered.voiceoverFullBlob,
    });
  }
  if (rendered?.finalVideoBlob) {
    entries.push({
      path: 'final/tutorial_final.mp4',
      content: rendered.finalVideoBlob,
    });
  }

  return entries;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function exportProjectAsZip(
  project: ProjectRecord,
  steps: StepRecord[],
): Promise<void> {
  const folderName = getProjectFolderName(project);
  const files = await collectExportFiles(project, steps);
  const zip = new JSZip();
  const root = zip.folder(folderName)!;

  for (const file of files) {
    root.file(file.path, file.content);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  triggerBlobDownload(zipBlob, `${folderName}.zip`);
}

export async function exportProjectToLocalFolder(
  project: ProjectRecord,
  steps: StepRecord[],
  options?: { useDefaultIfAvailable?: boolean; fallbackSubfolder?: string },
): Promise<string> {
  const folderName = getProjectFolderName(project);
  const files = await collectExportFiles(project, steps);

  let baseDir: FileSystemDirectoryHandleLike | null = null;
  if (isDirectoryPickerSupported()) {
    if (options?.useDefaultIfAvailable) {
      baseDir = await ensureStoragePermission('final', true);
    }
    if (!baseDir) {
      const picker = (
        window as unknown as {
          showDirectoryPicker?: (opts?: {
            mode?: string;
          }) => Promise<FileSystemDirectoryHandleLike>;
        }
      ).showDirectoryPicker!;
      baseDir = await picker({ mode: 'readwrite' });
    }

    const projectDir = await baseDir.getDirectoryHandle(folderName, {
      create: true,
    });
    for (const file of files) {
      const segments = file.path.split('/');
      const fileName = segments.pop()!;
      let currentDir = projectDir;
      for (const dirName of segments) {
        currentDir = await currentDir.getDirectoryHandle(dirName, {
          create: true,
        });
      }
      const handle = await currentDir.getFileHandle(fileName, { create: true });
      const writable = await handle.createWritable();
      await writable.write(file.content);
      await writable.close();
    }
    return `${baseDir.name}/${folderName}`;
  }

  // Fallback for browsers without showDirectoryPicker (e.g. Brave):
  // save directly into subfolder inside Chrome Downloads via chrome.downloads API.
  const base = sanitizeDownloadSubpath(
    options?.fallbackSubfolder || 'Mitsuki',
    'Mitsuki',
  );
  for (const file of files) {
    await downloadBlobToSubpath(file.content, `${base}/${folderName}/${file.path}`);
  }
  return `Downloads/${base}/${folderName}`;
}

export function downloadMarkdownOnly(
  project: ProjectRecord,
  steps: StepRecord[],
): void {
  const md =
    project.markdownOverride ?? generateTutorialMarkdown(project, steps);
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  triggerBlobDownload(blob, `${slugify(project.title)}_naskah_tutorial.md`);
}

export async function copyMarkdownToClipboard(
  project: ProjectRecord,
  steps: StepRecord[],
): Promise<void> {
  const md =
    project.markdownOverride ?? generateTutorialMarkdown(project, steps);
  await navigator.clipboard.writeText(md);
}

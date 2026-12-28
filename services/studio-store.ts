import { create } from 'zustand';
import {
  assembleMediaBlob,
  db,
  deleteProjectCompletely,
  getProjectWithSteps,
  reorderProjectSteps,
} from './db';
import { createId } from './format';
import type { ParsedMarkdownPatch } from './markdown';
import { getSettings, saveSettings } from './settings';
import type {
  BlurRegion,
  ExtensionSettings,
  FrameSettings,
  HighlightSettings,
  ProjectRecord,
  StepRecord,
  SyncMode,
  TtsSettings,
} from './types';

interface StudioState {
  projects: ProjectRecord[];
  activeProject: ProjectRecord | null;
  steps: StepRecord[];
  rawVideoUrl: string | null;
  rawVideoBlob: Blob | null;
  micAudioBlob: Blob | null;
  finalVideoUrl: string | null;
  settings: ExtensionSettings | null;
  currentTimeSec: number;
  selectedStepId: string | null;
  isLoading: boolean;
  isRendering: boolean;
  renderProgress: number;
  renderStage: string;
  toastMessage: string | null;

  loadInitial: (preferredProjectId?: string | null) => Promise<void>;
  selectProject: (projectId: string) => Promise<void>;
  refreshProjects: () => Promise<void>;
  deleteProject: (projectId: string) => Promise<void>;
  updateProject: (patch: Partial<ProjectRecord>) => Promise<void>;
  updateFrameSettings: (patch: Partial<FrameSettings>) => Promise<void>;
  updateHighlightSettings: (patch: Partial<HighlightSettings>) => Promise<void>;
  updateTtsSettings: (patch: Partial<TtsSettings>) => Promise<void>;
  setSyncMode: (mode: SyncMode) => Promise<void>;
  updateStep: (stepId: string, patch: Partial<StepRecord>) => Promise<void>;
  applyParsedMarkdown: (parsed: ParsedMarkdownPatch) => Promise<number>;
  deleteStep: (stepId: string) => Promise<void>;
  mergeStepWithNext: (stepId: string) => Promise<void>;
  saveStepBlur: (
    stepId: string,
    regions: BlurRegion[],
    blurredBlob: Blob,
  ) => Promise<void>;
  updateExtensionSettings: (patch: Partial<ExtensionSettings>) => Promise<void>;
  setCurrentTimeSec: (sec: number) => void;
  setSelectedStepId: (id: string | null) => void;
  setRenderState: (isRendering: boolean, progress?: number, stage?: string) => void;
  setRenderedOutput: (finalVideoBlob: Blob, voiceoverFullBlob?: Blob) => Promise<void>;
  showToast: (msg: string | null) => void;
}

export const useStudioStore = create<StudioState>((set, get) => ({
  projects: [],
  activeProject: null,
  steps: [],
  rawVideoUrl: null,
  rawVideoBlob: null,
  micAudioBlob: null,
  finalVideoUrl: null,
  settings: null,
  currentTimeSec: 0,
  selectedStepId: null,
  isLoading: true,
  isRendering: false,
  renderProgress: 0,
  renderStage: '',
  toastMessage: null,

  loadInitial: async (preferredProjectId) => {
    set({ isLoading: true });
    const [settings, allProjects] = await Promise.all([
      getSettings(),
      db.projects.orderBy('createdAt').reverse().toArray(),
    ]);
    set({ settings, projects: allProjects });

    const targetId =
      preferredProjectId && allProjects.some((p) => p.id === preferredProjectId)
        ? preferredProjectId
        : allProjects[0]?.id;

    if (targetId) {
      await get().selectProject(targetId);
    } else {
      set({ activeProject: null, steps: [], isLoading: false });
    }
  },

  refreshProjects: async () => {
    const allProjects = await db.projects.orderBy('createdAt').reverse().toArray();
    set({ projects: allProjects });
  },

  selectProject: async (projectId) => {
    const prevRaw = get().rawVideoUrl;
    const prevFinal = get().finalVideoUrl;
    if (prevRaw) URL.revokeObjectURL(prevRaw);
    if (prevFinal) URL.revokeObjectURL(prevFinal);

    set({ isLoading: true, rawVideoUrl: null, finalVideoUrl: null });
    const [{ project, steps }, rawVideoBlob, micAudioBlob, rendered] =
      await Promise.all([
        getProjectWithSteps(projectId),
        assembleMediaBlob(projectId, 'video'),
        assembleMediaBlob(projectId, 'mic'),
        db.renderedOutputs.get(projectId),
      ]);

    const rawVideoUrl = rawVideoBlob ? URL.createObjectURL(rawVideoBlob) : null;
    const finalVideoUrl = rendered?.finalVideoBlob
      ? URL.createObjectURL(rendered.finalVideoBlob)
      : null;

    set({
      activeProject: project ?? null,
      steps,
      rawVideoBlob,
      rawVideoUrl,
      micAudioBlob,
      finalVideoUrl,
      currentTimeSec: 0,
      selectedStepId: steps[0]?.id ?? null,
      isLoading: false,
    });
  },

  deleteProject: async (projectId) => {
    await deleteProjectCompletely(projectId);
    await get().refreshProjects();
    const remaining = get().projects;
    if (get().activeProject?.id === projectId) {
      if (remaining[0]) {
        await get().selectProject(remaining[0].id);
      } else {
        set({
          activeProject: null,
          steps: [],
          rawVideoBlob: null,
          rawVideoUrl: null,
          finalVideoUrl: null,
        });
      }
    }
  },

  updateProject: async (patch) => {
    const proj = get().activeProject;
    if (!proj) return;
    const updated: ProjectRecord = {
      ...proj,
      ...patch,
      updatedAt: Date.now(),
    };
    // Update Zustand synchronously so controlled inputs keep cursor position
    set((s) => ({
      activeProject: updated,
      projects: s.projects.map((p) => (p.id === updated.id ? updated : p)),
    }));
    await db.projects.put(updated);
  },

  updateFrameSettings: async (patch) => {
    const proj = get().activeProject;
    if (!proj) return;
    await get().updateProject({
      frameSettings: { ...proj.frameSettings, ...patch },
    });
  },

  updateHighlightSettings: async (patch) => {
    const proj = get().activeProject;
    if (!proj) return;
    await get().updateProject({
      highlightSettings: { ...proj.highlightSettings, ...patch },
    });
  },

  updateTtsSettings: async (patch) => {
    const proj = get().activeProject;
    if (!proj) return;
    await get().updateProject({
      ttsSettings: { ...proj.ttsSettings, ...patch },
    });
  },

  setSyncMode: async (mode) => {
    await get().updateProject({ syncMode: mode });
  },

  updateStep: async (stepId, patch) => {
    // Update Zustand synchronously so controlled inputs/textareas keep cursor position
    set((s) => ({
      steps: s.steps.map((st) => (st.id === stepId ? { ...st, ...patch } : st)),
    }));
    await db.steps.update(stepId, patch);
  },

  applyParsedMarkdown: async (parsed) => {
    const proj = get().activeProject;
    if (!proj) return 0;

    const currentSteps = [...get().steps];
    let appliedCount = 0;

    for (const entry of parsed.steps) {
      const idx = entry.order - 1;
      if (idx >= 0 && idx < currentSteps.length) {
        const existing = currentSteps[idx];
        const patch: Partial<StepRecord> = {
          ...(entry.narration ? { narrationId: entry.narration } : {}),
          ...(entry.actionTitle ? { actionTitle: entry.actionTitle } : {}),
        };
        if (Object.keys(patch).length > 0) {
          currentSteps[idx] = { ...existing, ...patch };
          await db.steps.update(existing.id, patch);
          appliedCount++;
        }
      } else if (entry.narration || entry.actionTitle) {
        const lastTs =
          currentSteps.length > 0
            ? currentSteps[currentSteps.length - 1].timestampMs
            : 0;
        const newOrder = currentSteps.length + 1;
        const newStep: StepRecord = {
          id: createId('step'),
          projectId: proj.id,
          order: newOrder,
          timestampMs: entry.timestampMs ?? lastTs + 3000,
          actionType: 'manual_bookmark',
          pageTitle: proj.title,
          urlPath: '/',
          elementLabel: entry.actionTitle || `Langkah ${newOrder}`,
          elementTag: 'bookmark',
          blurRegions: [],
          actionTitle: entry.actionTitle || `Langkah ${newOrder}`,
          narrationId: entry.narration || entry.actionTitle || '',
          highlightEnabled: false,
        };
        await db.steps.add(newStep);
        currentSteps.push(newStep);
        appliedCount++;
      }
    }

    const updatedProj: ProjectRecord = {
      ...proj,
      ...(parsed.title ? { title: parsed.title } : {}),
      ...(parsed.summary ? { summary: parsed.summary } : {}),
      markdownOverride: undefined,
      updatedAt: Date.now(),
    };
    await db.projects.put(updatedProj);

    set((s) => ({
      activeProject: updatedProj,
      projects: s.projects.map((p) => (p.id === updatedProj.id ? updatedProj : p)),
      steps: currentSteps,
    }));

    return appliedCount;
  },

  deleteStep: async (stepId) => {
    const proj = get().activeProject;
    if (!proj) return;
    await db.steps.delete(stepId);
    const remaining = get().steps.filter((s) => s.id !== stepId);
    await reorderProjectSteps(
      proj.id,
      remaining.map((s) => s.id),
    );
    const reordered = remaining.map((s, idx) => ({ ...s, order: idx + 1 }));
    set({ steps: reordered });
  },

  mergeStepWithNext: async (stepId) => {
    const proj = get().activeProject;
    const steps = get().steps;
    if (!proj) return;
    const idx = steps.findIndex((s) => s.id === stepId);
    if (idx < 0 || idx >= steps.length - 1) return;

    const current = steps[idx];
    const next = steps[idx + 1];
    const mergedNarration = [current.narrationId, next.narrationId]
      .filter(Boolean)
      .join(' ');
    const mergedTitle = `${current.actionTitle} & ${next.actionTitle}`;

    await db.steps.update(current.id, {
      actionTitle: mergedTitle,
      narrationId: mergedNarration,
      audioBlob: undefined,
      audioDurationMs: undefined,
    });
    await db.steps.delete(next.id);

    const remaining = steps
      .filter((s) => s.id !== next.id)
      .map((s, i) =>
        s.id === current.id
          ? {
              ...s,
              order: i + 1,
              actionTitle: mergedTitle,
              narrationId: mergedNarration,
              audioBlob: undefined,
              audioDurationMs: undefined,
            }
          : { ...s, order: i + 1 },
      );

    await reorderProjectSteps(
      proj.id,
      remaining.map((s) => s.id),
    );
    set({ steps: remaining });
  },

  saveStepBlur: async (stepId, regions, blurredBlob) => {
    await db.steps.update(stepId, {
      blurRegions: regions,
      blurredScreenshotBlob: blurredBlob,
    });
    set((s) => ({
      steps: s.steps.map((st) =>
        st.id === stepId
          ? { ...st, blurRegions: regions, blurredScreenshotBlob: blurredBlob }
          : st,
      ),
    }));
  },

  updateExtensionSettings: async (patch) => {
    const updated = await saveSettings(patch);
    set({ settings: updated });
  },

  setCurrentTimeSec: (sec) => set({ currentTimeSec: sec }),
  setSelectedStepId: (id) => set({ selectedStepId: id }),

  setRenderState: (isRendering, progress = 0, stage = '') =>
    set({ isRendering, renderProgress: progress, renderStage: stage }),

  setRenderedOutput: async (finalVideoBlob, voiceoverFullBlob) => {
    const proj = get().activeProject;
    if (!proj) return;
    const prevFinal = get().finalVideoUrl;
    if (prevFinal) URL.revokeObjectURL(prevFinal);

    await db.renderedOutputs.put({
      projectId: proj.id,
      finalVideoBlob,
      voiceoverFullBlob,
      renderedAt: Date.now(),
    });
    set({ finalVideoUrl: URL.createObjectURL(finalVideoBlob) });
  },

  showToast: (msg) => {
    set({ toastMessage: msg });
    if (msg) {
      setTimeout(() => {
        if (get().toastMessage === msg) {
          set({ toastMessage: null });
        }
      }, 3600);
    }
  },
}));

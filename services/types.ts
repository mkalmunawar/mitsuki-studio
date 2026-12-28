export type RecordingMode = 'dom' | 'mic' | 'combined';

export type TtsProvider = 'local-f5' | 'gemini';

export type ProjectStatus = 'recording' | 'paused' | 'interrupted' | 'completed';

export type StepActionType =
  | 'navigate'
  | 'click'
  | 'input'
  | 'select'
  | 'manual_bookmark';

export type FrameTheme = 'light' | 'dark';
export type CanvasBgStyle = 'soft-gradient' | 'solid-neutral' | 'brand-color';
export type HighlightStyle = 'border-ring' | 'spotlight';
export type CalloutStyle = 'light' | 'dark' | 'accent' | 'custom';
export type SyncMode = 'auto-freeze' | 'overlay';

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface BlurRegion {
  id: string;
  /** Relative coordinates (0..1) relative to screenshot dimensions */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface VideoCutRange {
  id: string;
  /** Start time in seconds (inclusive) to remove from raw video */
  startSec: number;
  /** End time in seconds (exclusive) to remove from raw video */
  endSec: number;
}

export interface FrameSettings {
  enabled: boolean;
  theme: FrameTheme;
  backgroundStyle: CanvasBgStyle;
  brandColor: string;
  padding: number;
  showAddressBar: boolean;
  addressBarText: string;
}

export interface HighlightSettings {
  enabled: boolean;
  color: string;
  style: HighlightStyle;
  durationSec: number;
  showStepBadge: boolean;
  showCalloutLabel?: boolean;
  calloutStyle?: CalloutStyle;
  calloutFontSize?: number;
  calloutBgColor?: string;
  calloutTextColor?: string;
  arrowColor?: string;
}

export interface TtsSettings {
  voiceId: string;
  speakingRate: number;
  stylePrompt: string;
  language: 'id-ID' | 'en-US';
}

export interface ProjectRecord {
  id: string;
  title: string;
  summary: string;
  createdAt: number;
  updatedAt: number;
  status: ProjectStatus;
  mode: RecordingMode;
  sourceUrl: string;
  sourceDomain: string;
  durationMs: number;
  activeTabId?: number;
  frameSettings: FrameSettings;
  highlightSettings: HighlightSettings;
  ttsSettings: TtsSettings;
  syncMode: SyncMode;
  cutRanges?: VideoCutRange[];
  markdownOverride?: string;
}

export interface StepRecord {
  id: string;
  projectId: string;
  order: number;
  timestampMs: number;
  actionType: StepActionType;
  pageTitle: string;
  urlPath: string;
  elementLabel: string;
  elementTag: string;
  inputValue?: string;
  boundingBox?: BoundingBox;
  viewportSize?: ViewportSize;
  dpr?: number;
  screenshotBlob?: Blob;
  blurredScreenshotBlob?: Blob;
  blurRegions: BlurRegion[];
  actionTitle: string;
  narrationId: string;
  highlightEnabled: boolean;
  highlightText?: string;
  audioBlob?: Blob;
  audioDurationMs?: number;
}

export interface VideoChunkRecord {
  id?: number;
  projectId: string;
  kind: 'video' | 'mic';
  index: number;
  blob: Blob;
  createdAt: number;
}

export interface RenderedOutputRecord {
  projectId: string;
  finalVideoBlob?: Blob;
  voiceoverFullBlob?: Blob;
  renderedAt: number;
}

export type StorageSlot = 'raw' | 'final';

export interface StorageHandleRecord {
  id: StorageSlot;
  name: string;
  handle: unknown;
  updatedAt: number;
}

export interface ExtensionSettings {
  geminiApiKey: string;
  geminiModel: string;
  geminiTtsModel: string;
  ttsProvider: TtsProvider;
  localTtsUrl: string;
  defaultVoiceId: string;
  defaultSpeakingRate: number;
  defaultStylePrompt: string;
  preferredMicId: string;
  autoHighlight: boolean;
  autoSaveToLocalFolder: boolean;
  localRawFolderName: string;
  localFinalFolderName: string;
}

export interface SessionStateSnapshot {
  status: 'idle' | 'recording' | 'paused';
  projectId: string | null;
  tabId: number | null;
  projectTitle: string;
  mode: RecordingMode;
  stepCount: number;
  startedAt: number | null;
  pausedAt: number | null;
  totalPausedMs: number;
  autoHighlight: boolean;
}

export interface VoicePreset {
  id: string;
  label: string;
  geminiVoice: 'Aoede' | 'Kore' | 'Charon' | 'Puck' | 'Fenrir' | 'Zephyr';
  gender: 'Wanita' | 'Pria';
  style: string;
  bestFor: string;
  isDefault?: boolean;
}

export type RuntimeMessage =
  | {
      type: 'START_SESSION';
      payload: {
        tabId: number;
        title: string;
        mode: RecordingMode;
        micDeviceId?: string;
        autoHighlight: boolean;
        sourceUrl: string;
        sourceDomain: string;
        streamId?: string;
      };
    }
  | { type: 'PAUSE_SESSION' }
  | { type: 'RESUME_SESSION' }
  | { type: 'STOP_SESSION' }
  | { type: 'CANCEL_SESSION' }
  | { type: 'ADD_BOOKMARK' }
  | { type: 'GET_SESSION_STATE' }
  | { type: 'OPEN_STUDIO'; payload?: { projectId?: string } }
  | {
      type: 'DOM_STEP_CAPTURED';
      payload: {
        actionType: StepActionType;
        pageTitle: string;
        urlPath: string;
        elementLabel: string;
        elementTag: string;
        inputValue?: string;
        boundingBox?: BoundingBox;
        viewportSize?: ViewportSize;
        dpr?: number;
      };
    }
  | {
      type: 'SESSION_STATE_CHANGED';
      payload: SessionStateSnapshot;
    }
  | {
      type: 'STEP_COUNT_UPDATED';
      payload: { projectId: string; stepCount: number };
    }
  | {
      type: 'CONTENT_SET_TRACKING';
      payload: { active: boolean; paused: boolean; autoHighlight: boolean };
    }
  | {
      type: 'CONTENT_GET_PAGE_INFO';
    }
  | {
      type: 'OFFSCREEN_START';
      payload: {
        projectId: string;
        streamId: string;
        recordMic: boolean;
        micDeviceId?: string;
      };
    }
  | { type: 'OFFSCREEN_PAUSE' }
  | { type: 'OFFSCREEN_RESUME' }
  | { type: 'OFFSCREEN_STOP' }
  | { type: 'OFFSCREEN_CANCEL' }
  | {
      type: 'OFFSCREEN_STOPPED';
      payload: { projectId: string; durationMs: number };
    }
  | {
      type: 'OFFSCREEN_ERROR';
      payload: { message: string };
    };

import type {
  ExtensionSettings,
  FrameSettings,
  HighlightSettings,
  TtsSettings,
} from './types';

const SETTINGS_KEY = 'mitsuki_settings_v1';

export const DEFAULT_SETTINGS: ExtensionSettings = {
  geminiApiKey: '',
  geminiModel: 'gemini-2.5-flash',
  geminiTtsModel: 'gemini-2.5-flash-preview-tts',
  ttsProvider: 'local-f5',
  localTtsUrl: 'http://127.0.0.1:8765',
  defaultVoiceId: 'reporter',
  defaultSpeakingRate: 1.0,
  defaultStylePrompt:
    'Nada ramah, artikulasi jelas, tempo stabil seperti instruktur tutorial.',
  preferredMicId: '',
  autoHighlight: true,
  autoSaveToLocalFolder: true,
  localRawFolderName: '',
  localFinalFolderName: '',
};

export function createDefaultFrameSettings(domain = ''): FrameSettings {
  return {
    enabled: true,
    theme: 'light',
    backgroundStyle: 'soft-gradient',
    brandColor: '#4f46e5',
    padding: 64,
    showAddressBar: true,
    addressBarText: domain || 'app.example.com',
  };
}

export function createDefaultHighlightSettings(): HighlightSettings {
  return {
    enabled: true,
    color: '#ef4444',
    style: 'border-ring',
    durationSec: 1.4,
    showStepBadge: true,
    showCalloutLabel: true,
    calloutStyle: 'light',
    calloutFontSize: 19,
    calloutBgColor: '#f1f5f9',
    calloutTextColor: '#0f172a',
    arrowColor: '#e2e8f0',
  };
}

export function createDefaultTtsSettings(
  settings?: Partial<ExtensionSettings>,
): TtsSettings {
  return {
    voiceId: settings?.defaultVoiceId ?? DEFAULT_SETTINGS.defaultVoiceId,
    speakingRate:
      settings?.defaultSpeakingRate ?? DEFAULT_SETTINGS.defaultSpeakingRate,
    stylePrompt:
      settings?.defaultStylePrompt ?? DEFAULT_SETTINGS.defaultStylePrompt,
    language: 'id-ID',
  };
}

export async function getSettings(): Promise<ExtensionSettings> {
  try {
    const result = await chrome.storage.local.get(SETTINGS_KEY);
    const stored = result[SETTINGS_KEY] as Partial<ExtensionSettings> | undefined;
    return { ...DEFAULT_SETTINGS, ...(stored ?? {}) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(
  patch: Partial<ExtensionSettings>,
): Promise<ExtensionSettings> {
  const current = await getSettings();
  const next: ExtensionSettings = { ...current, ...patch };
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

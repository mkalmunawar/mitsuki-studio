import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Film,
  FolderDown,
  FolderOpen,
  HardDrive,
  History,
  KeyRound,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Scissors,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { BrowserFramePreview } from '../../components/BrowserFramePreview';
import { MarkdownPreview } from '../../components/MarkdownPreview';
import { QuickBlurCanvas } from '../../components/QuickBlurCanvas';
import { StepTimelineCard } from '../../components/StepTimelineCard';
import { VoiceoverSelector } from '../../components/VoiceoverSelector';
import {
  buildStepsMetadataJson,
  copyMarkdownToClipboard,
  downloadMarkdownOnly,
  exportProjectAsZip,
  exportProjectToLocalFolder,
} from '../../services/exporter';
import {
  importProjectFromFileList,
  importProjectFromLocalFolder,
  importProjectFromZip,
  importStandaloneVideoAndMarkdown,
} from '../../services/importer';
import {
  clearStorageDirectory,
  ensureStoragePermission,
  getStorageSlotInfo,
  isDirectoryPickerSupported,
  pickStorageDirectory,
  saveFinalAssetsToDefaultFolder,
  saveRawAssetsToDefaultFolder,
  type StorageSlotInfo,
} from '../../services/local-storage';
import {
  computeSyncPlan,
  renderTutorialVideo,
} from '../../services/ffmpeg-renderer';
import { createId, formatDurationSec, formatTimestamp } from '../../services/format';
import {
  generateStepVoiceover,
  generateTutorialDraft,
  polishNarration,
  testGeminiConnection,
} from '../../services/gemini';
import {
  generateLocalStepVoiceover,
  testLocalTtsConnection,
} from '../../services/local-tts';
import {
  generateTutorialMarkdown,
  parseTutorialMarkdown,
} from '../../services/markdown';
import { useStudioStore } from '../../services/studio-store';
import type { StepRecord, SyncMode, TtsProvider } from '../../services/types';

export const StudioApp: React.FC = () => {
  const {
    projects,
    activeProject,
    steps,
    rawVideoUrl,
    rawVideoBlob,
    micAudioBlob,
    finalVideoUrl,
    settings,
    currentTimeSec,
    selectedStepId,
    isLoading,
    isRendering,
    renderProgress,
    renderStage,
    toastMessage,
    loadInitial,
    selectProject,
    refreshProjects,
    deleteProject,
    updateProject,
    updateFrameSettings,
    updateHighlightSettings,
    updateTtsSettings,
    setSyncMode,
    updateStep,
    applyParsedMarkdown,
    deleteStep,
    mergeStepWithNext,
    saveStepBlur,
    updateExtensionSettings,
    setCurrentTimeSec,
    setSelectedStepId,
    setRenderState,
    setRenderedOutput,
    showToast,
  } = useStudioStore();

  const [rightTab, setRightTab] = useState<'steps' | 'markdown'>('steps');
  const [seekTargetSec, setSeekTargetSec] = useState<number | null>(null);
  const [blurModalStep, setBlurModalStep] = useState<StepRecord | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showHistoryDrawer, setShowHistoryDrawer] = useState(false);
  const [showStylePanel, setShowStylePanel] = useState(false);
  const [showCutPanel, setShowCutPanel] = useState(false);
  const [cutStartInput, setCutStartInput] = useState('0');
  const [cutEndInput, setCutEndInput] = useState('5');
  const [previewMode, setPreviewMode] = useState<'live' | 'final'>('live');

  // Settings form local state
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [modelInput, setModelInput] = useState('gemini-2.5-flash');
  const [ttsModelInput, setTtsModelInput] = useState('gemini-2.5-flash-preview-tts');
  const [ttsProviderInput, setTtsProviderInput] = useState<TtsProvider>('local-f5');
  const [localTtsUrlInput, setLocalTtsUrlInput] = useState('http://127.0.0.1:8765');
  const [autoSaveLocalInput, setAutoSaveLocalInput] = useState(true);
  const [rawFolderSubpathInput, setRawFolderSubpathInput] = useState('Mitsuki/raw');
  const [finalFolderSubpathInput, setFinalFolderSubpathInput] = useState('Mitsuki/final');
  const [rawSlotInfo, setRawSlotInfo] = useState<StorageSlotInfo>({
    slot: 'raw',
    name: '',
    permission: 'unset',
  });
  const [finalSlotInfo, setFinalSlotInfo] = useState<StorageSlotInfo>({
    slot: 'final',
    name: '',
    permission: 'unset',
  });
  const [importing, setImporting] = useState(false);
  const [importVideoFile, setImportVideoFile] = useState<File | null>(null);
  const [importMdFile, setImportMdFile] = useState<File | null>(null);
  const [importTitleInput, setImportTitleInput] = useState('');
  const dirPickerSupported = isDirectoryPickerSupported();
  const [testingApi, setTestingApi] = useState(false);
  const [apiTestResult, setApiTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [testingLocalTts, setTestingLocalTts] = useState(false);
  const [localTtsTestResult, setLocalTtsTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // AI & TTS busy states
  const [draftingAi, setDraftingAi] = useState(false);
  const [polishingStepId, setPolishingStepId] = useState<string | null>(null);
  const [generatingTtsStepId, setGeneratingTtsStepId] = useState<string | null>(
    null,
  );
  const [generatingAllTts, setGeneratingAllTts] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const projectId = params.get('projectId');
    const tab = params.get('tab');
    if (tab === 'settings') {
      setShowSettingsModal(true);
    }
    void loadInitial(projectId);
  }, [loadInitial]);

  useEffect(() => {
    if (settings) {
      setApiKeyInput(settings.geminiApiKey);
      setModelInput(settings.geminiModel);
      setTtsModelInput(settings.geminiTtsModel);
      setTtsProviderInput(settings.ttsProvider ?? 'local-f5');
      setLocalTtsUrlInput(settings.localTtsUrl || 'http://127.0.0.1:8765');
      setAutoSaveLocalInput(settings.autoSaveToLocalFolder !== false);
      setRawFolderSubpathInput(settings.localRawFolderName || 'Mitsuki/raw');
      setFinalFolderSubpathInput(settings.localFinalFolderName || 'Mitsuki/final');
    }
  }, [settings]);

  const refreshStorageSlotInfos = async () => {
    const [rawInfo, finalInfo] = await Promise.all([
      getStorageSlotInfo('raw'),
      getStorageSlotInfo('final'),
    ]);
    setRawSlotInfo(rawInfo);
    setFinalSlotInfo(finalInfo);
  };

  useEffect(() => {
    void refreshStorageSlotInfos();
  }, [showSettingsModal]);

  const syncPlan = useMemo(() => {
    if (!activeProject) return null;
    return computeSyncPlan(
      steps,
      activeProject.durationMs,
      activeProject.syncMode,
      activeProject.highlightSettings.durationSec,
      activeProject.cutRanges,
    );
  }, [activeProject, steps]);

  const markdownContent = useMemo(() => {
    if (!activeProject) return '';
    return (
      activeProject.markdownOverride ??
      generateTutorialMarkdown(activeProject, steps)
    );
  }, [activeProject, steps]);

  const exceedsTenMinutes = (activeProject?.durationMs ?? 0) > 10 * 60 * 1000;

  const handleAddCutRange = async () => {
    if (!activeProject) return;
    const startSec = Number(cutStartInput);
    const endSec = Number(cutEndInput);
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec)) {
      showToast('Masukkan angka detik yang valid untuk mulai & selesai potong.');
      return;
    }
    if (startSec < 0 || endSec <= startSec + 0.1) {
      showToast('Waktu selesai potong harus lebih besar dari waktu mulai (min. 0.1 detik).');
      return;
    }
    const existing = activeProject.cutRanges ?? [];
    const next = [
      ...existing,
      {
        id: createId('cut'),
        startSec: Number(startSec.toFixed(2)),
        endSec: Number(endSec.toFixed(2)),
      },
    ].sort((a, b) => a.startSec - b.startSec);
    await updateProject({ cutRanges: next });
    showToast(
      `Potongan ${formatTimestamp(startSec * 1000)} – ${formatTimestamp(endSec * 1000)} ditambahkan.`,
    );
  };

  const handleRemoveCutRange = async (cutId: string) => {
    if (!activeProject) return;
    const next = (activeProject.cutRanges ?? []).filter((c) => c.id !== cutId);
    await updateProject({ cutRanges: next });
  };

  const handleSelectStep = (step: StepRecord) => {
    setSelectedStepId(step.id);
    setPreviewMode('live');
    setSeekTargetSec(step.timestampMs / 1000);
    setTimeout(() => setSeekTargetSec(null), 100);
  };

  const handleRawMarkdownChange = async (nextMd: string) => {
    if (!activeProject) return;
    await updateProject({ markdownOverride: nextMd });
  };

  const handleConvertMarkdownToSteps = async (md: string) => {
    if (!activeProject) return;
    const parsed = parseTutorialMarkdown(md);
    if (parsed.steps.length === 0) {
      showToast(
        'Tidak ditemukan langkah di naskah .md. Gunakan heading "### Langkah 1" atau daftar bernomor "1. ...".',
      );
      return;
    }
    const count = await applyParsedMarkdown(parsed);
    setRightTab('steps');
    showToast(
      `Berhasil mengonversi ${count} langkah dari naskah .md ke Editor Langkah.`,
    );
  };

  const handleSaveSettings = async () => {
    await updateExtensionSettings({
      geminiApiKey: apiKeyInput.trim(),
      geminiModel: modelInput.trim() || 'gemini-2.5-flash',
      geminiTtsModel: ttsModelInput.trim() || 'gemini-2.5-flash-preview-tts',
      ttsProvider: ttsProviderInput,
      localTtsUrl: localTtsUrlInput.trim() || 'http://127.0.0.1:8765',
      autoSaveToLocalFolder: autoSaveLocalInput,
      ...(!dirPickerSupported
        ? {
            localRawFolderName: rawFolderSubpathInput.trim(),
            localFinalFolderName: finalFolderSubpathInput.trim(),
          }
        : {}),
    });
    showToast('Pengaturan disimpan lokal.');
    setShowSettingsModal(false);
  };

  const handlePickStorageSlot = async (target: 'raw' | 'final' | 'both') => {
    try {
      const { name } = await pickStorageDirectory(target);
      await updateExtensionSettings({
        ...(target === 'raw' || target === 'both'
          ? { localRawFolderName: name }
          : {}),
        ...(target === 'final' || target === 'both'
          ? { localFinalFolderName: name }
          : {}),
      });
      await refreshStorageSlotInfos();
      showToast(
        target === 'both'
          ? `Folder default Raw & Final diatur ke: ${name}`
          : `Folder default ${target === 'raw' ? 'Video Raw' : 'Video Final'} diatur ke: ${name}`,
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      showToast(
        err instanceof Error ? err.message : 'Gagal memilih folder penyimpanan.',
      );
    }
  };

  const handleClearStorageSlot = async (target: 'raw' | 'final' | 'both') => {
    await clearStorageDirectory(target);
    await updateExtensionSettings({
      ...(target === 'raw' || target === 'both' ? { localRawFolderName: '' } : {}),
      ...(target === 'final' || target === 'both'
        ? { localFinalFolderName: '' }
        : {}),
    });
    await refreshStorageSlotInfos();
    showToast('Lokasi penyimpanan dikembalikan ke default browser (IndexedDB).');
  };

  const handleGrantStoragePermission = async (slot: 'raw' | 'final') => {
    const dir = await ensureStoragePermission(slot, true);
    await refreshStorageSlotInfos();
    if (dir) {
      showToast(`Izin akses folder "${dir.name}" aktif.`);
    } else {
      showToast('Izin akses folder ditolak atau belum dipilih.');
    }
  };

  const handleSaveRawToDefault = async () => {
    if (!activeProject || !rawVideoBlob) {
      showToast('Video raw tidak ditemukan untuk proyek ini.');
      return;
    }
    try {
      const res = await saveRawAssetsToDefaultFolder({
        project: activeProject,
        steps,
        rawVideoBlob,
        micBlob: micAudioBlob,
        metadataJson: buildStepsMetadataJson(activeProject, steps),
        fallbackSubfolder: settings?.localRawFolderName || 'Mitsuki/raw',
        requestPermission: true,
      });
      if (res.saved) {
        showToast(`Video raw & naskah tersimpan ke ${res.pathLabel}`);
      } else if (res.needsPermission) {
        showToast('Izin folder Video Raw ditolak. Aktifkan di Pengaturan.');
      } else {
        setShowSettingsModal(true);
        showToast('Pilih Folder Default Video Raw di Pengaturan terlebih dahulu.');
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menyimpan video raw.',
      );
    }
  };

  const handleImportZipFile = async (file: File) => {
    setImporting(true);
    try {
      const imported = await importProjectFromZip(file);
      await refreshProjects();
      await selectProject(imported.id);
      setPreviewMode('live');
      setShowImportModal(false);
      showToast(`Proyek "${imported.title}" berhasil diimpor dan siap diedit.`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal mengimpor paket ZIP.',
      );
    } finally {
      setImporting(false);
    }
  };

  const handleImportFolderFileList = async (files: FileList) => {
    setImporting(true);
    try {
      const imported = await importProjectFromFileList(files);
      await refreshProjects();
      await selectProject(imported.id);
      setPreviewMode('live');
      setShowImportModal(false);
      showToast(`Folder "${imported.title}" berhasil diimpor dan siap diedit.`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal mengimpor folder proyek.',
      );
    } finally {
      setImporting(false);
    }
  };

  const handleImportLocalFolder = async () => {
    setImporting(true);
    try {
      const imported = await importProjectFromLocalFolder();
      await refreshProjects();
      await selectProject(imported.id);
      setPreviewMode('live');
      setShowImportModal(false);
      showToast(`Folder "${imported.title}" berhasil diimpor dan siap diedit.`);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      showToast(
        err instanceof Error ? err.message : 'Gagal mengimpor folder proyek.',
      );
    } finally {
      setImporting(false);
    }
  };

  const handleImportStandalone = async () => {
    if (!importVideoFile) {
      showToast('Pilih file video (.webm atau .mp4) terlebih dahulu.');
      return;
    }
    setImporting(true);
    try {
      const imported = await importStandaloneVideoAndMarkdown({
        videoFile: importVideoFile,
        markdownFile: importMdFile,
        title: importTitleInput,
      });
      await refreshProjects();
      await selectProject(imported.id);
      setPreviewMode('live');
      setShowImportModal(false);
      setImportVideoFile(null);
      setImportMdFile(null);
      setImportTitleInput('');
      showToast(`Video "${imported.title}" berhasil diimpor dan siap diedit.`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal mengimpor video & naskah.',
      );
    } finally {
      setImporting(false);
    }
  };

  const handleTestConnection = async () => {
    setTestingApi(true);
    setApiTestResult(null);
    const result = await testGeminiConnection(apiKeyInput, modelInput);
    setApiTestResult(result);
    setTestingApi(false);
  };

  const handleTestLocalTts = async () => {
    setTestingLocalTts(true);
    setLocalTtsTestResult(null);
    const result = await testLocalTtsConnection(localTtsUrlInput);
    setLocalTtsTestResult(result);
    setTestingLocalTts(false);
  };

  const handleGenerateDraft = async () => {
    if (!activeProject || !settings?.geminiApiKey) {
      setShowSettingsModal(true);
      showToast('Masukkan GEMINI_API_KEY terlebih dahulu.');
      return;
    }
    setDraftingAi(true);
    try {
      const draft = await generateTutorialDraft({
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel,
        project: activeProject,
        steps,
        micBlob: micAudioBlob,
      });

      await updateProject({
        title: draft.title || activeProject.title,
        summary: draft.summary || activeProject.summary,
        markdownOverride: undefined,
      });

      const stepMap = new Map(draft.steps.map((s) => [s.id, s]));
      for (const st of steps) {
        const matched = stepMap.get(st.id);
        if (matched) {
          await updateStep(st.id, {
            actionTitle: matched.action_title,
            narrationId: matched.narration_id,
          });
        }
      }
      showToast('Draf naskah Bahasa Indonesia berhasil dibuat oleh Gemini AI!');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal membuat draf naskah AI.',
      );
    } finally {
      setDraftingAi(false);
    }
  };

  const handlePolishStep = async (
    step: StepRecord,
    style: 'formal' | 'santai' | 'singkat',
  ) => {
    if (!settings?.geminiApiKey) {
      setShowSettingsModal(true);
      return;
    }
    setPolishingStepId(step.id);
    try {
      const polished = await polishNarration({
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel,
        text: step.narrationId,
        style,
      });
      await updateStep(step.id, { narrationId: polished });
      await updateProject({ markdownOverride: undefined });
      showToast(`Langkah #${step.order} dipoles (${style}).`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memoles kalimat.');
    } finally {
      setPolishingStepId(null);
    }
  };

  const handleGenerateStepTts = async (step: StepRecord) => {
    if (!activeProject) return;
    const provider: TtsProvider = settings?.ttsProvider ?? 'local-f5';
    if (provider === 'gemini' && !settings?.geminiApiKey) {
      setShowSettingsModal(true);
      return;
    }
    if (!step.narrationId.trim()) {
      showToast('Teks narasi langkah masih kosong.');
      return;
    }
    setGeneratingTtsStepId(step.id);
    try {
      const { blob, durationMs } =
        provider === 'local-f5'
          ? await generateLocalStepVoiceover({
              baseUrl: settings?.localTtsUrl || 'http://127.0.0.1:8765',
              text: step.narrationId,
              voiceId: activeProject.ttsSettings.voiceId,
              speakingRate: activeProject.ttsSettings.speakingRate,
            })
          : await generateStepVoiceover({
              apiKey: settings!.geminiApiKey,
              ttsModel: settings!.geminiTtsModel,
              text: step.narrationId,
              ttsSettings: activeProject.ttsSettings,
            });
      await updateStep(step.id, {
        audioBlob: blob,
        audioDurationMs: durationMs,
      });
      showToast(`Voiceover Langkah #${step.order} selesai (${formatDurationSec(durationMs)}).`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal membuat voiceover langkah.',
      );
    } finally {
      setGeneratingTtsStepId(null);
    }
  };

  const handleLowercaseAllNarrations = async () => {
    if (!activeProject || steps.length === 0) return;
    let changed = 0;
    for (const st of steps) {
      const lowered = st.narrationId.toLowerCase();
      if (lowered !== st.narrationId) {
        await updateStep(st.id, { narrationId: lowered });
        changed++;
      }
    }
    if (changed > 0) {
      await updateProject({ markdownOverride: undefined });
      showToast(`${changed} naskah narasi diubah ke huruf kecil (lowercase).`);
    } else {
      showToast('Semua naskah narasi sudah dalam huruf kecil.');
    }
  };

  const handleGenerateAllTts = async () => {
    if (!activeProject) return;
    const provider: TtsProvider = settings?.ttsProvider ?? 'local-f5';
    if (provider === 'gemini' && !settings?.geminiApiKey) {
      setShowSettingsModal(true);
      return;
    }
    setGeneratingAllTts(true);
    let successCount = 0;
    try {
      for (const st of steps) {
        if (!st.narrationId.trim()) continue;
        setGeneratingTtsStepId(st.id);
        const { blob, durationMs } =
          provider === 'local-f5'
            ? await generateLocalStepVoiceover({
                baseUrl: settings?.localTtsUrl || 'http://127.0.0.1:8765',
                text: st.narrationId,
                voiceId: activeProject.ttsSettings.voiceId,
                speakingRate: activeProject.ttsSettings.speakingRate,
              })
            : await generateStepVoiceover({
                apiKey: settings!.geminiApiKey,
                ttsModel: settings!.geminiTtsModel,
                text: st.narrationId,
                ttsSettings: activeProject.ttsSettings,
              });
        await updateStep(st.id, {
          audioBlob: blob,
          audioDurationMs: durationMs,
        });
        successCount++;
      }
      showToast(`Berhasil generate ${successCount} voiceover langkah.`);
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Terhenti saat generate voiceover.',
      );
    } finally {
      setGeneratingTtsStepId(null);
      setGeneratingAllTts(false);
    }
  };

  const playStepAudio = (step: StepRecord) => {
    if (!step.audioBlob) return;
    const url = URL.createObjectURL(step.audioBlob);
    const audio = new Audio(url);
    audio.onended = () => URL.revokeObjectURL(url);
    void audio.play();
  };

  const handleRenderFinalVideo = async () => {
    if (!activeProject || !rawVideoBlob) {
      showToast('Video mentah tidak ditemukan untuk proyek ini.');
      return;
    }
    setRenderState(true, 0.02, 'Memulai render...');
    try {
      const { finalVideoBlob, voiceoverFullBlob } = await renderTutorialVideo({
        project: activeProject,
        steps,
        rawVideoBlob,
        onProgress: (ratio, stage) => setRenderState(true, ratio, stage),
      });
      await setRenderedOutput(finalVideoBlob, voiceoverFullBlob);
      setPreviewMode('final');

      let savedNote = '';
      if (settings?.autoSaveToLocalFolder !== false) {
        try {
          const finalSave = await saveFinalAssetsToDefaultFolder({
            project: activeProject,
            finalVideoBlob,
            voiceoverFullBlob,
            fallbackSubfolder: settings?.localFinalFolderName || 'Mitsuki/final',
            requestPermission: true,
          });
          if (finalSave.saved && finalSave.pathLabel) {
            savedNote = ` & otomatis tersimpan ke ${finalSave.pathLabel}`;
          }
          // Also sync raw video to default raw folder if configured & already granted
          if (rawVideoBlob) {
            await saveRawAssetsToDefaultFolder({
              project: activeProject,
              steps,
              rawVideoBlob,
              micBlob: micAudioBlob,
              metadataJson: buildStepsMetadataJson(activeProject, steps),
              fallbackSubfolder: settings?.localRawFolderName || 'Mitsuki/raw',
              requestPermission: false,
            }).catch(() => {});
          }
        } catch {
          // Ignore folder auto-save error so rendered MP4 in Studio stays unaffected
        }
      }

      showToast(`Video tutorial final (.mp4) berhasil dirender${savedNote}!`);
    } catch (err) {
      console.error('[mitsuki] Render error:', err);
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === 'string' && err.trim()
            ? err
            : 'Gagal merender video final.';
      showToast(msg);
    } finally {
      setRenderState(false, 0, '');
    }
  };

  const handleExportZip = async () => {
    if (!activeProject) return;
    setExporting(true);
    try {
      await exportProjectAsZip(activeProject, steps);
      showToast('Paket proyek (.zip) berhasil diunduh.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengekspor ZIP.');
    } finally {
      setExporting(false);
    }
  };

  const handleExportFolder = async () => {
    if (!activeProject) return;
    setExporting(true);
    try {
      const folderName = await exportProjectToLocalFolder(activeProject, steps, {
        useDefaultIfAvailable: true,
        fallbackSubfolder: settings?.localFinalFolderName || 'Mitsuki',
      });
      showToast(`Tersimpan ke folder lokal: ${folderName}/`);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      showToast(
        err instanceof Error ? err.message : 'Gagal menyimpan ke folder lokal.',
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-50">
      {/* Top Navbar */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-5">
        <div className="flex items-center gap-3">
          <img
            src="/icon/icon-32.png"
            alt="Mitsuki"
            className="h-8 w-8 rounded-lg shadow-xs"
          />
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-slate-900">
                Mitsuki Studio
              </span>
              {activeProject?.status === 'interrupted' && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                  Auto-Recovered
                </span>
              )}
            </div>
            {activeProject && (
              <input
                type="text"
                value={activeProject.title}
                onChange={(e) =>
                  void updateProject({
                    title: e.target.value,
                    markdownOverride: undefined,
                  })
                }
                className="w-72 truncate bg-transparent text-xs text-slate-600 focus:text-slate-900 focus:outline-none"
              />
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowImportModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            <Upload className="h-3.5 w-3.5" />
            Import
          </button>

          <button
            type="button"
            onClick={() => setShowHistoryDrawer(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <History className="h-3.5 w-3.5" />
            Riwayat ({projects.length})
          </button>

          <button
            type="button"
            onClick={() => setShowSettingsModal(true)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${
              settings?.geminiApiKey
                ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
            {settings?.geminiApiKey ? 'Pengaturan' : 'Atur API & Folder'}
          </button>
        </div>
      </header>

      {/* Main Split Content */}
      {isLoading ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
          Memuat proyek Mitsuki...
        </div>
      ) : !activeProject ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <img
            src="/icon/icon-128.png"
            alt="Mitsuki"
            className="h-16 w-16 rounded-2xl shadow-md"
          />
          <h2 className="text-lg font-bold text-slate-900">
            Belum Ada Proyek Rekaman
          </h2>
          <p className="max-w-md text-xs text-slate-500">
            Klik ikon ekstensi <strong>Mitsuki</strong> di toolbar browser pada tab Web App yang ingin direkam, atau tekan{' '}
            <kbd className="rounded bg-slate-200 px-1.5 py-0.5 font-mono">
              Alt+Shift+R
            </kbd>{' '}
            untuk memulai rekaman pertama Anda.
          </p>
          <button
            type="button"
            onClick={() => setShowImportModal(true)}
            className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
          >
            <Upload className="h-4 w-4" />
            Import Proyek (.zip / Folder) atau Video + Naskah
          </button>
        </div>
      ) : (
        <>
          {exceedsTenMinutes && (
            <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-5 py-2 text-xs text-amber-800">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Durasi rekaman melebihi 10 menit ({formatTimestamp(activeProject.durationMs)}). Pemrosesan{' '}
              <code className="font-mono">ffmpeg.wasm</code> di browser membutuhkan RAM lebih besar; pastikan tab lain yang berat ditutup sebelum merender.
            </div>
          )}

          <div className="grid flex-1 grid-cols-1 overflow-hidden lg:grid-cols-12">
            {/* LEFT PANEL: Live Preview, Frame Style, Step Timeline */}
            <section className="flex flex-col overflow-hidden border-r border-slate-200 bg-slate-50/70 lg:col-span-6">
              <div className="space-y-3 border-b border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
                    <button
                      type="button"
                      onClick={() => setPreviewMode('live')}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                        previewMode === 'live'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      Live Frame Preview
                    </button>
                    <button
                      type="button"
                      disabled={!finalVideoUrl}
                      onClick={() => setPreviewMode('final')}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold disabled:opacity-40 ${
                        previewMode === 'final'
                          ? 'bg-white text-indigo-700 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      Video Final (.mp4)
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowCutPanel((v) => !v)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                        showCutPanel || (activeProject.cutRanges?.length ?? 0) > 0
                          ? 'border-rose-300 bg-rose-50 text-rose-700'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Scissors className="h-3.5 w-3.5" />
                      Cut Video
                      {(activeProject.cutRanges?.length ?? 0) > 0 && (
                        <span className="rounded-full bg-rose-600 px-1.5 text-[10px] font-bold text-white">
                          {activeProject.cutRanges!.length}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowStylePanel((v) => !v)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                        showStylePanel
                          ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      Tampilan Frame & Highlight
                    </button>
                  </div>
                </div>

                {previewMode === 'final' && finalVideoUrl ? (
                  <div className="aspect-video overflow-hidden rounded-xl border border-slate-200 bg-black">
                    <video
                      src={finalVideoUrl}
                      controls
                      className="h-full w-full object-contain"
                    />
                  </div>
                ) : (
                  <BrowserFramePreview
                    videoUrl={rawVideoUrl}
                    frameSettings={activeProject.frameSettings}
                    highlightSettings={activeProject.highlightSettings}
                    domain={activeProject.sourceDomain}
                    steps={steps}
                    cutRanges={activeProject.cutRanges}
                    currentTimeSec={currentTimeSec}
                    seekTargetSec={seekTargetSec}
                    onTimeUpdate={setCurrentTimeSec}
                  />
                )}

                {/* Collapsible Video Cut Panel */}
                {showCutPanel && (
                  <div className="space-y-2.5 rounded-xl border border-rose-200 bg-rose-50/40 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-semibold text-rose-900">
                        <Scissors className="h-3.5 w-3.5 text-rose-600" />
                        Potong Bagian Video (Cut)
                      </div>
                      <span className="font-mono text-[11px] text-slate-500">
                        Playhead: {formatTimestamp(currentTimeSec * 1000)} (
                        {currentTimeSec.toFixed(1)}s)
                      </span>
                    </div>

                    <div className="flex flex-wrap items-end gap-2">
                      <div>
                        <label className="mb-0.5 block text-[10px] font-medium text-slate-600">
                          Mulai Potong (detik)
                        </label>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={0}
                            step={0.1}
                            value={cutStartInput}
                            onChange={(e) => setCutStartInput(e.target.value)}
                            className="w-20 rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setCutStartInput(currentTimeSec.toFixed(1))
                            }
                            title="Ambil dari posisi playhead saat ini"
                            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Set In
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="mb-0.5 block text-[10px] font-medium text-slate-600">
                          Selesai Potong (detik)
                        </label>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={0}
                            step={0.1}
                            value={cutEndInput}
                            onChange={(e) => setCutEndInput(e.target.value)}
                            className="w-20 rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setCutEndInput(currentTimeSec.toFixed(1))
                            }
                            title="Ambil dari posisi playhead saat ini"
                            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Set Out
                          </button>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleAddCutRange()}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Tambah Potongan
                      </button>
                    </div>

                    {(activeProject.cutRanges?.length ?? 0) > 0 ? (
                      <div className="space-y-1">
                        {activeProject.cutRanges!.map((c, idx) => (
                          <div
                            key={c.id}
                            className="flex items-center justify-between rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-[11px]"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setPreviewMode('live');
                                setSeekTargetSec(c.startSec);
                                setTimeout(() => setSeekTargetSec(null), 100);
                              }}
                              className="flex items-center gap-2 text-left text-slate-700 hover:text-indigo-700"
                            >
                              <span className="rounded bg-rose-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-700">
                                Cut #{idx + 1}
                              </span>
                              <span className="font-mono font-medium">
                                {formatTimestamp(c.startSec * 1000)} →{' '}
                                {formatTimestamp(c.endSec * 1000)}
                              </span>
                              <span className="text-slate-400">
                                (-{(c.endSec - c.startSec).toFixed(1)}s)
                              </span>
                            </button>
                            <button
                              type="button"
                              title="Hapus potongan"
                              onClick={() => void handleRemoveCutRange(c.id)}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        Belum ada bagian yang dipotong. Geser playhead lalu klik <strong>Set In</strong> &amp; <strong>Set Out</strong> untuk membuang bagian yang tidak diinginkan (akan otomatis dilewati di preview &amp; dipotong saat render MP4).
                      </p>
                    )}
                  </div>
                )}

                {/* Collapsible Frame & Click Highlight Style Panel */}
                {showStylePanel && (
                  <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-2">
                    {/* Browser Window Frame settings */}
                    <div className="space-y-2">
                      <label className="flex items-center justify-between font-semibold text-slate-800">
                        <span>Browser Window Frame</span>
                        <input
                          type="checkbox"
                          checked={activeProject.frameSettings.enabled}
                          onChange={(e) =>
                            void updateFrameSettings({ enabled: e.target.checked })
                          }
                          className="accent-indigo-600"
                        />
                      </label>

                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={activeProject.frameSettings.theme}
                          onChange={(e) =>
                            void updateFrameSettings({
                              theme: e.target.value as 'light' | 'dark',
                            })
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                        >
                          <option value="light">Tema Light</option>
                          <option value="dark">Tema Dark</option>
                        </select>

                        <select
                          value={activeProject.frameSettings.backgroundStyle}
                          onChange={(e) =>
                            void updateFrameSettings({
                              backgroundStyle: e.target.value as
                                | 'soft-gradient'
                                | 'solid-neutral'
                                | 'brand-color',
                            })
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                        >
                          <option value="soft-gradient">Soft Gradient</option>
                          <option value="solid-neutral">Solid Neutral</option>
                          <option value="brand-color">Brand Color</option>
                        </select>
                      </div>

                      <div className="flex items-center gap-2">
                        <label className="flex items-center gap-1.5 text-[11px] text-slate-600">
                          <input
                            type="checkbox"
                            checked={activeProject.frameSettings.showAddressBar}
                            onChange={(e) =>
                              void updateFrameSettings({
                                showAddressBar: e.target.checked,
                              })
                            }
                            className="accent-indigo-600"
                          />
                          Address Bar
                        </label>
                        {activeProject.frameSettings.showAddressBar && (
                          <input
                            type="text"
                            value={activeProject.frameSettings.addressBarText}
                            onChange={(e) =>
                              void updateFrameSettings({
                                addressBarText: e.target.value,
                              })
                            }
                            placeholder="domain.anda.com"
                            className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px]"
                          />
                        )}
                      </div>
                    </div>

                    {/* Video Click Highlight settings */}
                    <div className="space-y-2 border-t border-slate-200 pt-2 sm:border-l sm:border-t-0 sm:pl-3 sm:pt-0">
                      <label className="flex items-center justify-between font-semibold text-slate-800">
                        <span>Video Click Highlight</span>
                        <input
                          type="checkbox"
                          checked={activeProject.highlightSettings.enabled}
                          onChange={(e) =>
                            void updateHighlightSettings({
                              enabled: e.target.checked,
                            })
                          }
                          className="accent-indigo-600"
                        />
                      </label>

                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={activeProject.highlightSettings.style}
                          onChange={(e) =>
                            void updateHighlightSettings({
                              style: e.target.value as 'border-ring' | 'spotlight',
                            })
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                        >
                          <option value="border-ring">Kotak Border + Ring</option>
                          <option value="spotlight">Spotlight Fokus</option>
                        </select>

                        <div
                          className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1"
                          title="Warna Kotak & Badge Highlight"
                        >
                          <input
                            type="color"
                            value={activeProject.highlightSettings.color}
                            onChange={(e) =>
                              void updateHighlightSettings({ color: e.target.value })
                            }
                            className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                          />
                          <span className="font-mono text-[10px] text-slate-600">
                            {activeProject.highlightSettings.color}
                          </span>
                        </div>
                      </div>

                      {/* Callout text + arrow customization */}
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={
                            activeProject.highlightSettings.calloutStyle ?? 'light'
                          }
                          onChange={(e) => {
                            const nextStyle = e.target.value as
                              | 'light'
                              | 'dark'
                              | 'accent'
                              | 'custom';
                            const accent =
                              activeProject.highlightSettings.color || '#ef4444';
                            const presetPatch =
                              nextStyle === 'dark'
                                ? {
                                    calloutBgColor: '#0f172a',
                                    calloutTextColor: '#f8fafc',
                                    arrowColor: '#e2e8f0',
                                  }
                                : nextStyle === 'accent'
                                  ? {
                                      calloutBgColor: accent,
                                      calloutTextColor: '#ffffff',
                                      arrowColor: accent,
                                    }
                                  : nextStyle === 'light'
                                    ? {
                                        calloutBgColor: '#f1f5f9',
                                        calloutTextColor: '#0f172a',
                                        arrowColor: '#e2e8f0',
                                      }
                                    : {};
                            void updateHighlightSettings({
                              calloutStyle: nextStyle,
                              ...presetPatch,
                            });
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                        >
                          <option value="light">Label: Terang</option>
                          <option value="dark">Label: Gelap</option>
                          <option value="accent">Label: Warna Aksen</option>
                          <option value="custom">Label: Warna Kustom</option>
                        </select>

                        <div className="flex items-center justify-between gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] text-slate-600">
                          <span className="shrink-0">
                            Font {activeProject.highlightSettings.calloutFontSize ?? 19}px
                          </span>
                          <input
                            type="range"
                            min={12}
                            max={32}
                            step={1}
                            value={
                              activeProject.highlightSettings.calloutFontSize ?? 19
                            }
                            onChange={(e) =>
                              void updateHighlightSettings({
                                calloutFontSize: Number(e.target.value),
                              })
                            }
                            className="w-16 accent-indigo-600"
                          />
                        </div>
                      </div>

                      {(activeProject.highlightSettings.calloutStyle ?? 'light') ===
                        'custom' && (
                        <div className="grid grid-cols-3 gap-1.5 text-[10px] text-slate-600">
                          <label className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-1">
                            <input
                              type="color"
                              value={
                                activeProject.highlightSettings.calloutBgColor ||
                                '#f1f5f9'
                              }
                              onChange={(e) =>
                                void updateHighlightSettings({
                                  calloutBgColor: e.target.value,
                                })
                              }
                              className="h-3.5 w-4 cursor-pointer border-0 bg-transparent p-0"
                            />
                            <span>Latar</span>
                          </label>
                          <label className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-1">
                            <input
                              type="color"
                              value={
                                activeProject.highlightSettings.calloutTextColor ||
                                '#0f172a'
                              }
                              onChange={(e) =>
                                void updateHighlightSettings({
                                  calloutTextColor: e.target.value,
                                })
                              }
                              className="h-3.5 w-4 cursor-pointer border-0 bg-transparent p-0"
                            />
                            <span>Teks</span>
                          </label>
                          <label className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-1">
                            <input
                              type="color"
                              value={
                                activeProject.highlightSettings.arrowColor ||
                                '#e2e8f0'
                              }
                              onChange={(e) =>
                                void updateHighlightSettings({
                                  arrowColor: e.target.value,
                                })
                              }
                              className="h-3.5 w-4 cursor-pointer border-0 bg-transparent p-0"
                            />
                            <span>Panah</span>
                          </label>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                        <div className="flex items-center gap-2.5">
                          <label className="flex items-center gap-1">
                            <input
                              type="checkbox"
                              checked={
                                activeProject.highlightSettings.showCalloutLabel !==
                                false
                              }
                              onChange={(e) =>
                                void updateHighlightSettings({
                                  showCalloutLabel: e.target.checked,
                                })
                              }
                              className="accent-indigo-600"
                            />
                            Label Teks
                          </label>
                          <label className="flex items-center gap-1">
                            <input
                              type="checkbox"
                              checked={activeProject.highlightSettings.showStepBadge}
                              onChange={(e) =>
                                void updateHighlightSettings({
                                  showStepBadge: e.target.checked,
                                })
                              }
                              className="accent-indigo-600"
                            />
                            Badge
                          </label>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span>
                            {activeProject.highlightSettings.durationSec.toFixed(1)}s
                          </span>
                          <input
                            type="range"
                            min={0.6}
                            max={3.0}
                            step={0.2}
                            value={activeProject.highlightSettings.durationSec}
                            onChange={(e) =>
                              void updateHighlightSettings({
                                durationSec: Number(e.target.value),
                              })
                            }
                            className="w-20 accent-indigo-600"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Step Cards Timeline */}
              <div className="flex-1 space-y-2 overflow-y-auto p-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Daftar Langkah ({steps.length})
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    Klik kartu untuk melompat ke timestamp video
                  </span>
                </div>

                {steps.map((step, idx) => (
                  <StepTimelineCard
                    key={step.id}
                    step={step}
                    index={idx}
                    isSelected={selectedStepId === step.id}
                    isLast={idx === steps.length - 1}
                    onSelect={() => handleSelectStep(step)}
                    onOpenBlur={() => setBlurModalStep(step)}
                    onToggleHighlight={() =>
                      void updateStep(step.id, {
                        highlightEnabled: !step.highlightEnabled,
                      })
                    }
                    onDelete={() => void deleteStep(step.id)}
                    onMergeNext={() => void mergeStepWithNext(step.id)}
                  />
                ))}
              </div>
            </section>

            {/* RIGHT PANEL: Editor .md & Gemini Voiceover */}
            <section className="flex flex-col overflow-hidden bg-slate-50 lg:col-span-6">
              {/* Right Panel Action Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3">
                <div className="flex rounded-lg bg-slate-100 p-0.5">
                  <button
                    type="button"
                    onClick={() => setRightTab('steps')}
                    className={`rounded-md px-3 py-1 text-xs font-semibold ${
                      rightTab === 'steps'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Editor Per Langkah
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightTab('markdown')}
                    className={`rounded-md px-3 py-1 text-xs font-semibold ${
                      rightTab === 'markdown'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Raw Markdown (.md)
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleGenerateDraft()}
                    disabled={draftingAi}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                  >
                    {draftingAi ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    Generate Draf Naskah (AI)
                  </button>
                </div>
              </div>

              {/* Right Panel Scroll Body */}
              <div className="flex-1 space-y-4 overflow-y-auto p-4">
                {rightTab === 'markdown' ? (
                  <MarkdownPreview
                    markdown={markdownContent}
                    onChangeMarkdown={(md) => void handleRawMarkdownChange(md)}
                    onConvertToSteps={(md) =>
                      void handleConvertMarkdownToSteps(md)
                    }
                  />
                ) : (
                  <>
                    {/* Voiceover Selector */}
                    <VoiceoverSelector
                      ttsProvider={settings?.ttsProvider ?? 'local-f5'}
                      localTtsUrl={
                        settings?.localTtsUrl || 'http://127.0.0.1:8765'
                      }
                      apiKey={settings?.geminiApiKey ?? ''}
                      ttsModel={
                        settings?.geminiTtsModel ??
                        'gemini-2.5-flash-preview-tts'
                      }
                      ttsSettings={activeProject.ttsSettings}
                      onChange={(patch) => void updateTtsSettings(patch)}
                      onSwitchProvider={(provider) =>
                        void updateExtensionSettings({ ttsProvider: provider })
                      }
                      onSaveAsTeamDefault={() => {
                        void updateExtensionSettings({
                          defaultVoiceId: activeProject.ttsSettings.voiceId,
                          defaultSpeakingRate:
                            activeProject.ttsSettings.speakingRate,
                          defaultStylePrompt:
                            activeProject.ttsSettings.stylePrompt,
                        });
                        showToast('Preferensi suara disimpan sebagai default tim.');
                      }}
                      onError={(msg) => showToast(msg)}
                    />

                    {/* Summary & Generate All TTS bar */}
                    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-semibold text-slate-700">
                          Ringkasan Tutorial
                        </label>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleLowercaseAllNarrations()}
                            disabled={steps.length === 0}
                            title="Ubah semua naskah narasi langkah menjadi huruf kecil (lowercase)"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50"
                          >
                            <span className="font-mono text-[11px] font-bold">aa</span>
                            Lowercase Semua
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleGenerateAllTts()}
                            disabled={generatingAllTts || steps.length === 0}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                          >
                            {generatingAllTts ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Volume2 className="h-3.5 w-3.5" />
                            )}
                            Generate Semua Voiceover
                          </button>
                        </div>
                      </div>
                      <textarea
                        rows={2}
                        value={activeProject.summary}
                        onChange={(e) =>
                          void updateProject({
                            summary: e.target.value,
                            markdownOverride: undefined,
                          })
                        }
                        placeholder="Ringkasan singkat tujuan panduan ini..."
                        className="w-full resize-none rounded-lg border border-slate-200 p-2 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>

                    {/* Per-Step Narration & TTS Cards */}
                    <div className="space-y-2.5">
                      {steps.map((step, idx) => {
                        const planItem = syncPlan?.items[idx];
                        const isTtsBusy = generatingTtsStepId === step.id;
                        const isPolishing = polishingStepId === step.id;

                        return (
                          <div
                            key={step.id}
                            className={`rounded-xl border bg-white p-3.5 transition ${
                              selectedStepId === step.id
                                ? 'border-indigo-400 ring-1 ring-indigo-400/30'
                                : 'border-slate-200'
                            }`}
                          >
                            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="rounded bg-indigo-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-indigo-700">
                                  Langkah {idx + 1}
                                </span>
                                <span className="font-mono text-[11px] text-slate-500">
                                  [{formatTimestamp(step.timestampMs)}]
                                </span>
                              </div>

                              {/* Poles AI quick buttons */}
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  title="Ubah naskah langkah ini ke huruf kecil"
                                  onClick={() => {
                                    void updateStep(step.id, {
                                      narrationId:
                                        step.narrationId.toLowerCase(),
                                    });
                                    void updateProject({
                                      markdownOverride: undefined,
                                    });
                                  }}
                                  className="rounded-md border border-slate-200 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                                >
                                  lowercase
                                </button>
                                <Wand2 className="ml-0.5 mr-0.5 h-3 w-3 text-indigo-500" />
                                {(['formal', 'santai', 'singkat'] as const).map(
                                  (style) => (
                                    <button
                                      key={style}
                                      type="button"
                                      disabled={isPolishing}
                                      onClick={() =>
                                        void handlePolishStep(step, style)
                                      }
                                      className="rounded-md border border-slate-200 px-2 py-0.5 text-[10px] font-medium capitalize text-slate-600 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50"
                                    >
                                      {style}
                                    </button>
                                  ),
                                )}
                              </div>
                            </div>

                            <input
                              type="text"
                              value={step.actionTitle}
                              onChange={(e) => {
                                void updateStep(step.id, {
                                  actionTitle: e.target.value,
                                });
                                void updateProject({
                                  markdownOverride: undefined,
                                });
                              }}
                              className="mb-1.5 w-full rounded-md border border-transparent bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-900 focus:border-indigo-400 focus:bg-white focus:outline-none"
                            />

                            {step.boundingBox && (
                              <div className="mb-1.5 flex items-center gap-1.5">
                                <span className="shrink-0 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-600">
                                  Teks Highlight
                                </span>
                                <input
                                  type="text"
                                  value={step.highlightText ?? ''}
                                  onChange={(e) =>
                                    void updateStep(step.id, {
                                      highlightText: e.target.value,
                                    })
                                  }
                                  placeholder={
                                    (step.actionTitle || step.elementLabel || '')
                                      .replace(/["""'']/g, '')
                                      .trim() || 'Teks callout highlight...'
                                  }
                                  className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-800 placeholder:text-slate-400 focus:border-rose-400 focus:outline-none"
                                />
                              </div>
                            )}

                            <textarea
                              rows={2}
                              value={step.narrationId}
                              onChange={(e) => {
                                void updateStep(step.id, {
                                  narrationId: e.target.value,
                                });
                                void updateProject({
                                  markdownOverride: undefined,
                                });
                              }}
                              className="w-full resize-none rounded-lg border border-slate-200 p-2 text-xs leading-relaxed text-slate-800 focus:border-indigo-500 focus:outline-none"
                            />

                            {/* Audio controls & Sync indicator */}
                            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isTtsBusy}
                                  onClick={() => void handleGenerateStepTts(step)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50"
                                >
                                  {isTtsBusy ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <RefreshCw className="h-3 w-3" />
                                  )}
                                  {step.audioBlob ? 'Re-generate' : 'Generate Suara'}
                                </button>

                                {step.audioBlob && (
                                  <button
                                    type="button"
                                    onClick={() => playStepAudio(step)}
                                    className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                                  >
                                    <Play className="h-3 w-3 fill-current" />
                                    Putar ({formatDurationSec(step.audioDurationMs ?? 0)})
                                  </button>
                                )}
                              </div>

                              {planItem && step.audioDurationMs && (
                                <span
                                  className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${
                                    planItem.hasCollision
                                      ? 'bg-rose-50 text-rose-700'
                                      : planItem.freezeAddedSec > 0
                                        ? 'bg-amber-50 text-amber-800'
                                        : 'bg-emerald-50 text-emerald-700'
                                  }`}
                                >
                                  Audio {planItem.audioDurationSec}s vs Jeda{' '}
                                  {planItem.gapToNextSec}s
                                  {planItem.freezeAddedSec > 0
                                    ? ` → Auto Freeze +${planItem.freezeAddedSec}s`
                                    : planItem.hasCollision
                                      ? ' → Potensi Tabrakan!'
                                      : ' → Sinkron'}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </section>
          </div>

          {/* FOOTER RENDER & EXPORT BAR */}
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-5 py-3">
            <div className="flex items-center gap-3">
              <label className="text-xs font-semibold text-slate-700">
                Sinkronisasi:
              </label>
              <select
                value={activeProject.syncMode}
                onChange={(e) => void setSyncMode(e.target.value as SyncMode)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800"
              >
                <option value="auto-freeze">Auto Freeze-Frame (Rekomendasi)</option>
                <option value="overlay">Overlay Langsung</option>
              </select>

              <button
                type="button"
                disabled={isRendering || !rawVideoBlob}
                onClick={() => void handleRenderFinalVideo()}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
              >
                {isRendering ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Film className="h-4 w-4" />
                )}
                {isRendering
                  ? `${renderStage} (${Math.round(renderProgress * 100)}%)`
                  : 'Render Video Final (.mp4)'}
              </button>

              {isRendering && (
                <div className="h-2 w-32 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full bg-indigo-600 transition-all duration-200"
                    style={{ width: `${Math.round(renderProgress * 100)}%` }}
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  void copyMarkdownToClipboard(activeProject, steps);
                  showToast('Naskah Markdown disalin ke clipboard.');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Copy className="h-3.5 w-3.5" /> Salin .md
              </button>

              <button
                type="button"
                onClick={() => downloadMarkdownOnly(activeProject, steps)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> Unduh .md
              </button>

              <button
                type="button"
                disabled={exporting || !rawVideoBlob}
                onClick={() => void handleSaveRawToDefault()}
                title="Simpan video raw, screenshot & naskah ke Folder Default Raw"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <HardDrive className="h-3.5 w-3.5" /> Simpan Raw
              </button>

              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExportFolder()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
              >
                <FolderDown className="h-3.5 w-3.5" /> Simpan ke Folder Lokal
              </button>

              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExportZip()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" /> Unduh Semua (.zip)
              </button>
            </div>
          </footer>
        </>
      )}

      {/* Quick Blur Modal */}
      {blurModalStep && (
        <QuickBlurCanvas
          step={blurModalStep}
          onClose={() => setBlurModalStep(null)}
          onSave={async (regions, blurredBlob) => {
            await saveStepBlur(blurModalStep.id, regions, blurredBlob);
            showToast('Kotak blur diterapkan pada screenshot.');
          }}
        />
      )}

      {/* Settings Modal */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-indigo-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  Pengaturan Mitsuki (AI, TTS &amp; Penyimpanan)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  GEMINI_API_KEY
                </label>
                <input
                  type="password"
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder="AIza..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Disimpan lokal di <code>chrome.storage.local</code> — tidak pernah dikirim ke server pihak ketiga.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Model Multimodal
                  </label>
                  <input
                    type="text"
                    value={modelInput}
                    onChange={(e) => setModelInput(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Model Gemini TTS
                  </label>
                  <input
                    type="text"
                    value={ttsModelInput}
                    onChange={(e) => setTtsModelInput(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-emerald-900">
                    Provider Voiceover (TTS)
                  </label>
                  <select
                    value={ttsProviderInput}
                    onChange={(e) =>
                      setTtsProviderInput(e.target.value as TtsProvider)
                    }
                    className="rounded-md border border-emerald-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-800"
                  >
                    <option value="local-f5">Lokal F5-TTS Indo V2</option>
                    <option value="gemini">Gemini TTS (Cloud)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-700">
                    URL Server F5-TTS Lokal
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={localTtsUrlInput}
                      onChange={(e) => setLocalTtsUrlInput(e.target.value)}
                      placeholder="http://127.0.0.1:8765"
                      className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                    <button
                      type="button"
                      disabled={testingLocalTts}
                      onClick={() => void handleTestLocalTts()}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
                    >
                      {testingLocalTts ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Check className="h-3 w-3" />
                      )}
                      Cek Lokal
                    </button>
                  </div>
                </div>

                {localTtsTestResult && (
                  <div
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
                      localTtsTestResult.ok
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-rose-200 bg-rose-50 text-rose-700'
                    }`}
                  >
                    {localTtsTestResult.message}
                  </div>
                )}
              </div>

              {/* Default Local Storage Location (Raw & Final) */}
              <div className="space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/40 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-indigo-950">
                    <HardDrive className="h-3.5 w-3.5 text-indigo-600" />
                    Lokasi Default Penyimpanan Video
                  </div>
                  {dirPickerSupported && (
                    <button
                      type="button"
                      onClick={() => void handlePickStorageSlot('both')}
                      className="rounded-md border border-indigo-300 bg-white px-2 py-1 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-50"
                    >
                      Pilih 1 Folder (Raw &amp; Final)
                    </button>
                  )}
                </div>

                {dirPickerSupported ? (
                  <>
                    {/* Raw Video Folder */}
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-slate-800">
                          Folder Video Raw
                        </p>
                        <p className="truncate font-mono text-[10px] text-slate-500">
                          {rawSlotInfo.permission === 'unset'
                            ? 'Default browser (IndexedDB)'
                            : `${rawSlotInfo.name}/ (${
                                rawSlotInfo.permission === 'granted'
                                  ? 'Aktif'
                                  : rawSlotInfo.permission === 'prompt'
                                    ? 'Perlu izin ulang'
                                    : rawSlotInfo.permission
                              })`}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {rawSlotInfo.permission === 'prompt' && (
                          <button
                            type="button"
                            onClick={() => void handleGrantStoragePermission('raw')}
                            className="rounded-md bg-amber-500 px-2 py-1 text-[10px] font-semibold text-white hover:bg-amber-600"
                          >
                            Aktifkan Izin
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handlePickStorageSlot('raw')}
                          className="rounded-md border border-slate-200 px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Pilih
                        </button>
                        {rawSlotInfo.permission !== 'unset' && (
                          <button
                            type="button"
                            onClick={() => void handleClearStorageSlot('raw')}
                            className="rounded-md px-1.5 py-1 text-[10px] text-rose-600 hover:bg-rose-50"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Final Video Folder */}
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-slate-800">
                          Folder Video Final (.mp4)
                        </p>
                        <p className="truncate font-mono text-[10px] text-slate-500">
                          {finalSlotInfo.permission === 'unset'
                            ? 'Default browser (IndexedDB)'
                            : `${finalSlotInfo.name}/ (${
                                finalSlotInfo.permission === 'granted'
                                  ? 'Aktif'
                                  : finalSlotInfo.permission === 'prompt'
                                    ? 'Perlu izin ulang'
                                    : finalSlotInfo.permission
                              })`}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {finalSlotInfo.permission === 'prompt' && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleGrantStoragePermission('final')
                            }
                            className="rounded-md bg-amber-500 px-2 py-1 text-[10px] font-semibold text-white hover:bg-amber-600"
                          >
                            Aktifkan Izin
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handlePickStorageSlot('final')}
                          className="rounded-md border border-slate-200 px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Pilih
                        </button>
                        {finalSlotInfo.permission !== 'unset' && (
                          <button
                            type="button"
                            onClick={() => void handleClearStorageSlot('final')}
                            className="rounded-md px-1.5 py-1 text-[10px] text-rose-600 hover:bg-rose-50"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="space-y-2">
                    <p className="text-[10px] leading-relaxed text-slate-600">
                      Browser ini memakai <strong>Chrome Downloads API</strong>. Tentukan subfolder tujuan di dalam folder <code>Downloads</code> browser Anda:
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                          Subfolder Video Raw
                        </label>
                        <input
                          type="text"
                          value={rawFolderSubpathInput}
                          onChange={(e) => setRawFolderSubpathInput(e.target.value)}
                          placeholder="Mitsuki/raw"
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                          Subfolder Video Final
                        </label>
                        <input
                          type="text"
                          value={finalFolderSubpathInput}
                          onChange={(e) => setFinalFolderSubpathInput(e.target.value)}
                          placeholder="Mitsuki/final"
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <label className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-700">
                  <input
                    type="checkbox"
                    checked={autoSaveLocalInput}
                    onChange={(e) => setAutoSaveLocalInput(e.target.checked)}
                    className="accent-indigo-600"
                  />
                  Simpan otomatis video final &amp; raw ke folder default saat render selesai
                </label>
              </div>

              {apiTestResult && (
                <div
                  className={`rounded-lg border px-3 py-2 text-[11px] ${
                    apiTestResult.ok
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-rose-200 bg-rose-50 text-rose-700'
                  }`}
                >
                  {apiTestResult.message}
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  disabled={testingApi}
                  onClick={() => void handleTestConnection()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {testingApi ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                  Test Connection
                </button>

                <button
                  type="button"
                  onClick={() => void handleSaveSettings()}
                  className="rounded-lg bg-indigo-600 px-4 py-1.5 font-semibold text-white hover:bg-indigo-700"
                >
                  Simpan
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Import Project Modal */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Upload className="h-4 w-4 text-indigo-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  Import Proyek / Video &amp; Naskah
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              {/* Mode 1 & 2: Mitsuki Export Package (.zip or Folder) */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/40 p-4 text-center transition hover:bg-indigo-50">
                  <Upload className="h-5 w-5 text-indigo-600" />
                  <div>
                    <p className="font-semibold text-slate-900">
                      Import Paket (.zip)
                    </p>
                    <p className="mt-0.5 text-[10px] text-slate-500">
                      Video, naskah, langkah, highlight &amp; audio lengkap
                    </p>
                  </div>
                  <input
                    type="file"
                    accept=".zip,application/zip"
                    disabled={importing}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleImportZipFile(f);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>

                {dirPickerSupported ? (
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => void handleImportLocalFolder()}
                    className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center transition hover:border-indigo-300 hover:bg-indigo-50/40 disabled:opacity-50"
                  >
                    <FolderOpen className="h-5 w-5 text-slate-700" />
                    <div>
                      <p className="font-semibold text-slate-900">
                        Import Folder Proyek
                      </p>
                      <p className="mt-0.5 text-[10px] text-slate-500">
                        Buka folder hasil export Mitsuki dari komputer
                      </p>
                    </div>
                  </button>
                ) : (
                  <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center transition hover:border-indigo-300 hover:bg-indigo-50/40">
                    <FolderOpen className="h-5 w-5 text-slate-700" />
                    <div>
                      <p className="font-semibold text-slate-900">
                        Import Folder Proyek
                      </p>
                      <p className="mt-0.5 text-[10px] text-slate-500">
                        Buka folder hasil export Mitsuki dari komputer
                      </p>
                    </div>
                    <input
                      type="file"
                      multiple
                      disabled={importing}
                      {...({ webkitdirectory: '', directory: '' } as Record<
                        string,
                        string
                      >)}
                      onChange={(e) => {
                        if (e.target.files && e.target.files.length > 0) {
                          void handleImportFolderFileList(e.target.files);
                        }
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              {/* Mode 3: Standalone Video + Optional Markdown */}
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="font-semibold text-slate-900">
                  Import Video + Naskah Mandiri (.mp4 / .webm + .md)
                </p>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    Judul Proyek (opsional)
                  </label>
                  <input
                    type="text"
                    value={importTitleInput}
                    onChange={(e) => setImportTitleInput(e.target.value)}
                    placeholder="Otomatis dari nama file / naskah .md"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      File Video (.webm / .mp4) *
                    </label>
                    <input
                      type="file"
                      accept="video/webm,video/mp4,.webm,.mp4"
                      onChange={(e) =>
                        setImportVideoFile(e.target.files?.[0] ?? null)
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      File Naskah (.md — opsional)
                    </label>
                    <input
                      type="file"
                      accept=".md,.markdown,.txt,text/markdown,text/plain"
                      onChange={(e) =>
                        setImportMdFile(e.target.files?.[0] ?? null)
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  disabled={importing || !importVideoFile}
                  onClick={() => void handleImportStandalone()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {importing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  {importing ? 'Mengimpor...' : 'Buat Proyek & Mulai Edit'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Project History Drawer */}
      {showHistoryDrawer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-xs">
          <div className="flex h-full w-full max-w-sm flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5">
              <h2 className="text-sm font-bold text-slate-900">
                Riwayat Proyek Mitsuki
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowHistoryDrawer(false);
                    setShowImportModal(true);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                >
                  <Upload className="h-3 w-3" /> Import
                </button>
                <button
                  type="button"
                  onClick={() => setShowHistoryDrawer(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-2 overflow-y-auto p-3">
              {projects.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  Belum ada proyek tersimpan.
                </p>
              ) : (
                projects.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => {
                      void selectProject(p.id);
                      setShowHistoryDrawer(false);
                    }}
                    className={`flex cursor-pointer items-center justify-between rounded-xl border p-3 transition ${
                      activeProject?.id === p.id
                        ? 'border-indigo-500 bg-indigo-50/60'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-slate-900">
                          {p.title}
                        </span>
                        {p.status === 'interrupted' && (
                          <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                            Pulihkan
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-slate-500">
                        {new Date(p.createdAt).toLocaleString('id-ID')} •{' '}
                        {formatTimestamp(p.durationMs)}
                      </p>
                    </div>
                    <button
                      type="button"
                      title="Hapus proyek"
                      onClick={(e) => {
                        e.stopPropagation();
                        void deleteProject(p.id);
                      }}
                      className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-16 right-5 z-50 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-xl">
          {toastMessage}
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { Check, RotateCcw, Undo2, X } from 'lucide-react';
import { createId } from '../services/format';
import type { BlurRegion, StepRecord } from '../services/types';
import { applyBlurRegionsToScreenshot } from '../services/video-compositor';

interface QuickBlurCanvasProps {
  step: StepRecord;
  onClose: () => void;
  onSave: (regions: BlurRegion[], blurredBlob: Blob) => Promise<void>;
}

export const QuickBlurCanvas: React.FC<QuickBlurCanvasProps> = ({
  step,
  onClose,
  onSave,
}) => {
  const [regions, setRegions] = useState<BlurRegion[]>(step.blurRegions || []);
  const [draftRect, setDraftRect] = useState<{
    startX: number;
    startY: number;
    endX: number;
    endY: number;
  } | null>(null);
  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!step.screenshotBlob) return;
    const url = URL.createObjectURL(step.screenshotBlob);
    setImgUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [step.screenshotBlob]);

  const toRelativePoint = (clientX: number, clientY: number) => {
    const el = containerRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (clientY - rect.top) / rect.height)),
    };
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    const pt = toRelativePoint(e.clientX, e.clientY);
    setDraftRect({ startX: pt.x, startY: pt.y, endX: pt.x, endY: pt.y });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!draftRect) return;
    const pt = toRelativePoint(e.clientX, e.clientY);
    setDraftRect((prev) => (prev ? { ...prev, endX: pt.x, endY: pt.y } : null));
  };

  const handleMouseUp = () => {
    if (!draftRect) return;
    const x = Math.min(draftRect.startX, draftRect.endX);
    const y = Math.min(draftRect.startY, draftRect.endY);
    const width = Math.abs(draftRect.endX - draftRect.startX);
    const height = Math.abs(draftRect.endY - draftRect.startY);
    setDraftRect(null);
    if (width > 0.01 && height > 0.01) {
      setRegions((prev) => [
        ...prev,
        { id: createId('blur'), x, y, width, height },
      ]);
    }
  };

  const handleSave = async () => {
    if (!step.screenshotBlob) return;
    setSaving(true);
    try {
      const blurred = await applyBlurRegionsToScreenshot(
        step.screenshotBlob,
        regions,
      );
      await onSave(regions, blurred);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Quick Blur — Sensor Data Sensitif
            </h2>
            <p className="text-xs text-slate-500">
              Klik dan tarik pada gambar untuk membuat kotak blur sebelum dikirim ke Gemini AI atau diekspor.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-1 items-center justify-center overflow-auto bg-slate-100 p-4">
          {imgUrl && (
            <div
              ref={containerRef}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
              className="relative inline-block cursor-crosshair select-none overflow-hidden rounded-lg border border-slate-300 shadow-md"
            >
              <img
                src={imgUrl}
                alt="Screenshot"
                draggable={false}
                className="block max-h-[60vh] w-auto"
              />

              {regions.map((r) => (
                <div
                  key={r.id}
                  style={{
                    left: `${r.x * 100}%`,
                    top: `${r.y * 100}%`,
                    width: `${r.width * 100}%`,
                    height: `${r.height * 100}%`,
                  }}
                  className="absolute border-2 border-amber-400 bg-slate-900/35 backdrop-blur-md"
                />
              ))}

              {draftRect && (
                <div
                  style={{
                    left: `${Math.min(draftRect.startX, draftRect.endX) * 100}%`,
                    top: `${Math.min(draftRect.startY, draftRect.endY) * 100}%`,
                    width: `${Math.abs(draftRect.endX - draftRect.startX) * 100}%`,
                    height: `${Math.abs(draftRect.endY - draftRect.startY) * 100}%`,
                  }}
                  className="absolute border-2 border-dashed border-indigo-500 bg-indigo-500/20"
                />
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setRegions((prev) => prev.slice(0, -1))}
              disabled={regions.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <Undo2 className="h-3.5 w-3.5" /> Undo
            </button>
            <button
              type="button"
              onClick={() => setRegions([])}
              disabled={regions.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset ({regions.length})
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              <Check className="h-3.5 w-3.5" />
              {saving ? 'Menyimpan...' : 'Terapkan Blur'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

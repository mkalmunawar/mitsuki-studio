import React, { useEffect, useState } from 'react';
import {
  EyeOff,
  GitMerge,
  Highlighter,
  Trash2,
} from 'lucide-react';
import { formatTimestamp } from '../services/format';
import type { StepRecord } from '../services/types';

interface StepTimelineCardProps {
  step: StepRecord;
  index: number;
  isSelected: boolean;
  isLast: boolean;
  onSelect: () => void;
  onOpenBlur: () => void;
  onToggleHighlight: () => void;
  onDelete: () => void;
  onMergeNext: () => void;
}

export const StepTimelineCard: React.FC<StepTimelineCardProps> = ({
  step,
  index,
  isSelected,
  isLast,
  onSelect,
  onOpenBlur,
  onToggleHighlight,
  onDelete,
  onMergeNext,
}) => {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const blob = step.blurredScreenshotBlob ?? step.screenshotBlob;

  useEffect(() => {
    if (!blob) {
      setThumbUrl(null);
      return;
    }
    const url = URL.createObjectURL(blob);
    setThumbUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);

  return (
    <div
      onClick={onSelect}
      className={`group flex cursor-pointer gap-3 rounded-xl border p-2.5 transition ${
        isSelected
          ? 'border-indigo-500 bg-indigo-50/50 ring-1 ring-indigo-500/30'
          : 'border-slate-200 bg-white hover:border-slate-300'
      }`}
    >
      {/* Thumbnail */}
      <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={`Langkah ${index + 1}`}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-[10px] text-slate-400">
            No Img
          </div>
        )}
        <span className="absolute left-1 top-1 rounded bg-slate-900/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
          #{index + 1}
        </span>
        {step.blurRegions.length > 0 && (
          <span className="absolute bottom-1 right-1 rounded bg-amber-500/90 px-1 py-0.5 text-[9px] font-semibold text-white">
            Blur {step.blurRegions.length}
          </span>
        )}
      </div>

      {/* Metadata & quick actions */}
      <div className="flex min-w-0 flex-1 flex-col justify-between">
        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-semibold text-slate-900">
              {step.actionTitle || step.elementLabel}
            </span>
            <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
              {formatTimestamp(step.timestampMs)}
            </span>
          </div>
          <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500">
            {step.narrationId}
          </p>
        </div>

        <div className="mt-1.5 flex items-center gap-1">
          <button
            type="button"
            title="Blur Sensitif pada Screenshot"
            onClick={(e) => {
              e.stopPropagation();
              onOpenBlur();
            }}
            disabled={!step.screenshotBlob}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40"
          >
            <EyeOff className="h-3 w-3" />
            Blur
          </button>

          {step.boundingBox && (
            <button
              type="button"
              title="Aktifkan/Matikan Click Highlight"
              onClick={(e) => {
                e.stopPropagation();
                onToggleHighlight();
              }}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium ${
                step.highlightEnabled
                  ? 'border-rose-200 bg-rose-50 text-rose-700'
                  : 'border-slate-200 bg-white text-slate-500'
              }`}
            >
              <Highlighter className="h-3 w-3" />
              Highlight
            </button>
          )}

          {!isLast && (
            <button
              type="button"
              title="Gabung dengan langkah berikutnya"
              onClick={(e) => {
                e.stopPropagation();
                onMergeNext();
              }}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] text-slate-600 hover:bg-slate-50"
            >
              <GitMerge className="h-3 w-3" />
            </button>
          )}

          <button
            type="button"
            title="Hapus langkah"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            className="ml-auto inline-flex items-center rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};

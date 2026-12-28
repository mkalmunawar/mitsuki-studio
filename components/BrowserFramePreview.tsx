import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MonitorPlay, Pause, Play } from 'lucide-react';
import { formatTimestamp } from '../services/format';
import { resolveCalloutAppearance } from '../services/video-compositor';
import type {
  FrameSettings,
  HighlightSettings,
  StepRecord,
  VideoCutRange,
} from '../services/types';

interface BrowserFramePreviewProps {
  videoUrl: string | null;
  frameSettings: FrameSettings;
  highlightSettings: HighlightSettings;
  domain: string;
  steps: StepRecord[];
  cutRanges?: VideoCutRange[];
  currentTimeSec: number;
  seekTargetSec: number | null;
  onTimeUpdate: (sec: number) => void;
}

export const BrowserFramePreview: React.FC<BrowserFramePreviewProps> = ({
  videoUrl,
  frameSettings,
  highlightSettings,
  domain,
  steps,
  cutRanges = [],
  currentTimeSec,
  seekTargetSec,
  onTimeUpdate,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoDims, setVideoDims] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [durationSec, setDurationSec] = useState(0);

  useEffect(() => {
    setVideoDims(null);
    setIsPlaying(false);
    setDurationSec(0);
  }, [videoUrl]);

  useEffect(() => {
    if (seekTargetSec !== null && videoRef.current) {
      videoRef.current.currentTime = seekTargetSec;
    }
  }, [seekTargetSec]);

  const activeHighlightStep = useMemo(() => {
    if (!highlightSettings.enabled) return null;
    const dur = highlightSettings.durationSec || 1.4;
    for (let i = steps.length - 1; i >= 0; i--) {
      const s = steps[i];
      if (!s.highlightEnabled || !s.boundingBox) continue;
      const start = Math.max(0, s.timestampMs / 1000 - 0.15);
      const end = s.timestampMs / 1000 + dur;
      if (currentTimeSec >= start && currentTimeSec <= end) {
        return { step: s, index: i + 1 };
      }
    }
    return null;
  }, [steps, currentTimeSec, highlightSettings]);

  const bgClass = useMemo(() => {
    if (!frameSettings.enabled) return 'bg-slate-950';
    if (frameSettings.backgroundStyle === 'soft-gradient') {
      return frameSettings.theme === 'dark'
        ? 'bg-gradient-to-br from-slate-900 via-indigo-950 to-indigo-900'
        : 'bg-gradient-to-br from-indigo-50 via-indigo-100 to-fuchsia-100';
    }
    if (frameSettings.backgroundStyle === 'solid-neutral') {
      return frameSettings.theme === 'dark' ? 'bg-slate-900' : 'bg-slate-200';
    }
    return '';
  }, [frameSettings]);

  const customBgStyle =
    frameSettings.enabled && frameSettings.backgroundStyle === 'brand-color'
      ? {
          background: `linear-gradient(135deg, ${frameSettings.brandColor || '#4f46e5'}, #1e1b4b)`,
        }
      : undefined;

  const isDark = frameSettings.theme === 'dark';

  // Use captured tab viewport aspect ratio so the browser frame hugs the webpage
  // and crops away any black letterbox bars baked into the WebM by Chrome tabCapture.
  const capturedViewport = useMemo(() => {
    const vp = steps.find((s) => s.viewportSize)?.viewportSize;
    if (vp && vp.width > 0 && vp.height > 0) return vp;
    return null;
  }, [steps]);

  const contentDims = capturedViewport ?? videoDims ?? { width: 16, height: 9 };
  const contentAspect = contentDims.width / contentDims.height;

  // Scale <video> inside overflow-hidden content box to crop out tabCapture's black bars
  const videoCropStyle = useMemo<React.CSSProperties>(() => {
    if (!videoDims || !capturedViewport) {
      return { width: '100%', height: '100%', objectFit: 'contain' };
    }
    const vidAspect = videoDims.width / videoDims.height;
    const vpAspect = capturedViewport.width / capturedViewport.height;
    if (Math.abs(vidAspect - vpAspect) / vpAspect <= 0.02) {
      return { width: '100%', height: '100%', objectFit: 'fill' };
    }
    if (vidAspect < vpAspect) {
      // Raw video has black bars at top & bottom
      return {
        width: '100%',
        height: `${(vpAspect / vidAspect) * 100}%`,
        maxWidth: 'none',
        maxHeight: 'none',
        objectFit: 'fill',
      };
    }
    // Raw video has black bars at left & right
    return {
      width: `${(vidAspect / vpAspect) * 100}%`,
      height: '100%',
      maxWidth: 'none',
      maxHeight: 'none',
      objectFit: 'fill',
    };
  }, [videoDims, capturedViewport]);

  const calloutAppearance = useMemo(
    () => resolveCalloutAppearance(highlightSettings),
    [highlightSettings],
  );

  const highlightGeometry = useMemo(() => {
    if (!activeHighlightStep?.step.boundingBox) return null;
    const step = activeHighlightStep.step;
    const box = step.boundingBox!;
    const vw = step.viewportSize?.width || contentDims.width;
    const vh = step.viewportSize?.height || contentDims.height;

    const leftPct = (box.x / vw) * 100;
    const topPct = (box.y / vh) * 100;
    const widthPct = (box.width / vw) * 100;
    const heightPct = (box.height / vh) * 100;

    const rawLabel = (
      step.highlightText?.trim() ||
      step.actionTitle ||
      step.elementLabel ||
      ''
    )
      .replace(/["""'']/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const label =
      rawLabel.length > 42 ? `${rawLabel.slice(0, 41).trim()}…` : rawLabel;

    // Normalized 1000x(1000/aspect) coordinate space for SVG arrow & callout pill
    const svgW = 1000;
    const svgH = Math.round(1000 / Math.max(0.5, contentAspect));
    const bx = (box.x / vw) * svgW;
    const by = (box.y / vh) * svgH;
    const bw = (box.width / vw) * svgW;
    const bh = (box.height / vh) * svgH;

    // Scale fontSize proportionally from 1280px render canvas to 1000px SVG viewBox
    const svgFontSize = Math.round((calloutAppearance.fontSize * svgW) / 1280);
    const pillW = Math.min(
      460,
      Math.max(100, label.length * (svgFontSize * 0.58) + svgFontSize * 1.7),
    );
    const pillH = Math.round(svgFontSize * 1.95);
    const margin = 14;
    const gapX = 56;
    const gapY = 44;

    const placeRight = bx + bw + gapX + pillW <= svgW - margin;
    const placeAbove = by - gapY - pillH >= margin;

    let pillX = placeRight
      ? bx + bw + gapX - pillW * 0.25
      : bx - gapX - pillW * 0.75;
    let pillY = placeAbove ? by - gapY - pillH : by + bh + gapY;

    pillX = Math.max(margin, Math.min(svgW - pillW - margin, pillX));
    pillY = Math.max(margin, Math.min(svgH - pillH - margin, pillY));

    const startX = placeRight ? pillX + pillW * 0.38 : pillX + pillW * 0.62;
    const startY = placeAbove ? pillY + pillH + 2 : pillY - 2;
    const endX = placeRight ? bx + bw + 10 : bx - 10;
    const endY = by + bh / 2;
    const ctrlX = placeRight
      ? Math.max(endX + 22, startX - 8)
      : Math.min(endX - 22, startX + 8);
    const ctrlY = endY;

    const angle = Math.atan2(endY - ctrlY, endX - ctrlX);
    const headLen = 16;
    const spread = 0.68;
    const head1X = endX - headLen * Math.cos(angle - spread);
    const head1Y = endY - headLen * Math.sin(angle - spread);
    const head2X = endX - headLen * Math.cos(angle + spread);
    const head2Y = endY - headLen * Math.sin(angle + spread);

    return {
      boxStyle: {
        left: `${leftPct}%`,
        top: `${topPct}%`,
        width: `${widthPct}%`,
        height: `${heightPct}%`,
      },
      label,
      svgW,
      svgH,
      svgFontSize,
      pillX,
      pillY,
      pillW,
      pillH,
      curveD: `M ${startX} ${startY} Q ${ctrlX} ${ctrlY} ${endX} ${endY}`,
      headD: `M ${head1X} ${head1Y} L ${endX} ${endY} L ${head2X} ${head2Y}`,
    };
  }, [activeHighlightStep, contentDims, contentAspect, calloutAppearance.fontSize]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play();
    } else {
      v.pause();
    }
  };

  return (
    <div className="space-y-2">
      <div
        className={`relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-xl border border-slate-200 ${bgClass}`}
        style={{
          ...customBgStyle,
          padding: frameSettings.enabled
            ? `${Math.max(10, Math.round((frameSettings.padding || 48) / 3.6))}px`
            : 0,
        }}
      >
        <div
          className={`flex max-h-full max-w-full flex-col overflow-hidden ${
            frameSettings.enabled
              ? `rounded-xl shadow-2xl ring-1 ${
                  isDark
                    ? 'bg-slate-900 ring-slate-700/60'
                    : 'bg-white ring-slate-900/10'
                }`
              : 'h-full w-full items-center justify-center'
          }`}
          style={
            frameSettings.enabled
              ? {
                  width: contentAspect >= 16 / 9 ? '100%' : 'auto',
                  height: contentAspect < 16 / 9 ? '100%' : 'auto',
                }
              : undefined
          }
        >
          {frameSettings.enabled && (
            <div
              className={`flex h-7 shrink-0 items-center justify-between border-b px-3 ${
                isDark
                  ? 'border-slate-700 bg-slate-800 text-slate-300'
                  : 'border-slate-200 bg-slate-50 text-slate-500'
              }`}
            >
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
              </div>

              {frameSettings.showAddressBar && (
                <div
                  className={`mx-4 flex h-4 max-w-[60%] flex-1 items-center justify-center truncate rounded-md px-3 text-[10px] font-medium ${
                    isDark
                      ? 'bg-slate-900 text-slate-300'
                      : 'bg-slate-200/80 text-slate-600'
                  }`}
                >
                  {frameSettings.addressBarText || domain || 'app.example.com'}
                </div>
              )}

              <div className="w-8" />
            </div>
          )}

          {/* Content viewport sized strictly to the webpage's true aspect ratio */}
          <div
            onClick={togglePlay}
            className="relative flex min-h-0 flex-1 cursor-pointer items-center justify-center overflow-hidden bg-black"
            style={{
              aspectRatio: `${contentDims.width} / ${contentDims.height}`,
            }}
          >
            {videoUrl ? (
              <video
                ref={videoRef}
                src={videoUrl}
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  if (v.videoWidth > 0 && v.videoHeight > 0) {
                    setVideoDims({ width: v.videoWidth, height: v.videoHeight });
                  }
                  if (Number.isFinite(v.duration) && v.duration > 0) {
                    setDurationSec(v.duration);
                  }
                }}
                onDurationChange={(e) => {
                  const d = e.currentTarget.duration;
                  if (Number.isFinite(d) && d > 0) setDurationSec(d);
                }}
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onEnded={() => setIsPlaying(false)}
                onTimeUpdate={(e) => {
                  const v = e.currentTarget;
                  const t = v.currentTime;
                  // Auto-skip cut ranges during live preview playback
                  if (!v.paused && cutRanges.length > 0) {
                    const hit = cutRanges.find(
                      (c) => t >= c.startSec && t < c.endSec - 0.05,
                    );
                    if (hit) {
                      v.currentTime = hit.endSec;
                      onTimeUpdate(hit.endSec);
                      return;
                    }
                  }
                  onTimeUpdate(t);
                }}
                style={videoCropStyle}
              />
            ) : (
              <div className="flex flex-col items-center gap-2 text-slate-400">
                <MonitorPlay className="h-8 w-8 opacity-60" />
                <span className="text-xs">Belum ada rekaman video mentah</span>
              </div>
            )}

            {/* Live Click Highlight Simulation Overlay */}
            {activeHighlightStep && highlightGeometry && (
              <div className="pointer-events-none absolute inset-0">
                {highlightSettings.style === 'spotlight' && (
                  <div className="absolute inset-0 bg-slate-950/45" />
                )}
                <div
                  className="absolute rounded-md transition-all duration-150"
                  style={{
                    ...highlightGeometry.boxStyle,
                    border: `3px solid ${highlightSettings.color}`,
                    boxShadow: `0 0 0 4px ${highlightSettings.color}33, 0 0 18px ${highlightSettings.color}`,
                  }}
                >
                  {highlightSettings.showStepBadge && (
                    <span
                      className="absolute -left-2.5 -top-2.5 flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-white ring-2 ring-white"
                      style={{ backgroundColor: highlightSettings.color }}
                    >
                      {activeHighlightStep.index}
                    </span>
                  )}
                </div>

                {/* Curved arrow + callout text label */}
                {calloutAppearance.showCallout && highlightGeometry.label && (
                  <svg
                    viewBox={`0 0 ${highlightGeometry.svgW} ${highlightGeometry.svgH}`}
                    className="absolute inset-0 h-full w-full overflow-visible"
                  >
                    <g style={{ filter: 'drop-shadow(0 2px 6px rgba(15,23,42,0.45))' }}>
                      <path
                        d={highlightGeometry.curveD}
                        fill="none"
                        stroke={calloutAppearance.arrowColor}
                        strokeWidth={4.5}
                        strokeLinecap="round"
                      />
                      <path
                        d={highlightGeometry.headD}
                        fill="none"
                        stroke={calloutAppearance.arrowColor}
                        strokeWidth={4.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <rect
                        x={highlightGeometry.pillX}
                        y={highlightGeometry.pillY}
                        width={highlightGeometry.pillW}
                        height={highlightGeometry.pillH}
                        rx={8}
                        fill={calloutAppearance.bgColor}
                        stroke={calloutAppearance.borderColor}
                        strokeWidth={1.25}
                      />
                      <text
                        x={highlightGeometry.pillX + highlightGeometry.pillW / 2}
                        y={highlightGeometry.pillY + highlightGeometry.pillH / 2 + 1}
                        fill={calloutAppearance.textColor}
                        fontSize={highlightGeometry.svgFontSize}
                        fontWeight={600}
                        fontFamily="Inter, system-ui, -apple-system, sans-serif"
                        textAnchor="middle"
                        dominantBaseline="middle"
                      >
                        {highlightGeometry.label}
                      </text>
                    </g>
                  </svg>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Clean playback controls outside cropped frame so controls never clip */}
      {videoUrl && (
        <div className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs">
          <button
            type="button"
            onClick={togglePlay}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-indigo-600 text-white hover:bg-indigo-700"
            title={isPlaying ? 'Jeda' : 'Putar'}
          >
            {isPlaying ? (
              <Pause className="h-3.5 w-3.5" />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current" />
            )}
          </button>
          <span className="w-11 shrink-0 font-mono text-[11px] text-slate-600 tabular-nums">
            {formatTimestamp(currentTimeSec * 1000)}
          </span>
          <div className="relative flex flex-1 items-center">
            {durationSec > 0 && cutRanges.length > 0 && (
              <div className="pointer-events-none absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 overflow-hidden rounded-full">
                {cutRanges.map((c) => {
                  const left = Math.max(0, Math.min(100, (c.startSec / durationSec) * 100));
                  const width = Math.max(
                    0.5,
                    Math.min(100 - left, ((c.endSec - c.startSec) / durationSec) * 100),
                  );
                  return (
                    <span
                      key={c.id}
                      style={{ left: `${left}%`, width: `${width}%` }}
                      className="absolute top-0 h-full bg-rose-500/75"
                    />
                  );
                })}
              </div>
            )}
            <input
              type="range"
              min={0}
              max={Math.max(durationSec, currentTimeSec, 1)}
              step={0.05}
              value={currentTimeSec}
              onChange={(e) => {
                const next = Number(e.target.value);
                if (videoRef.current) videoRef.current.currentTime = next;
                onTimeUpdate(next);
              }}
              className="relative z-10 w-full accent-indigo-600"
            />
          </div>
          {durationSec > 0 && (
            <span className="w-11 shrink-0 text-right font-mono text-[11px] text-slate-400 tabular-nums">
              {formatTimestamp(durationSec * 1000)}
            </span>
          )}
        </div>
      )}
    </div>
  );
};

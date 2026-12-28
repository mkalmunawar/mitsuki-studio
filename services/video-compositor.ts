import type {
  BlurRegion,
  FrameSettings,
  HighlightSettings,
  StepRecord,
} from './types';

export const OUTPUT_WIDTH = 1280;
export const OUTPUT_HEIGHT = 720;

export interface FrameLayout {
  canvasW: number;
  canvasH: number;
  frameX: number;
  frameY: number;
  frameW: number;
  frameH: number;
  chromeH: number;
  videoX: number;
  videoY: number;
  videoW: number;
  videoH: number;
}

function makeEven(n: number): number {
  return Math.max(2, Math.floor(n / 2) * 2);
}

export function computeFrameLayout(
  settings: FrameSettings,
  sourceSize?: { width: number; height: number },
): FrameLayout {
  if (!settings.enabled) {
    return {
      canvasW: OUTPUT_WIDTH,
      canvasH: OUTPUT_HEIGHT,
      frameX: 0,
      frameY: 0,
      frameW: OUTPUT_WIDTH,
      frameH: OUTPUT_HEIGHT,
      chromeH: 0,
      videoX: 0,
      videoY: 0,
      videoW: OUTPUT_WIDTH,
      videoH: OUTPUT_HEIGHT,
    };
  }

  const rawPad = Math.min(160, Math.max(16, settings.padding || 48));
  const pad = Math.round((rawPad * OUTPUT_WIDTH) / 1920);
  const chromeH = 36;
  const maxFrameW = OUTPUT_WIDTH - pad * 2;
  const maxFrameH = OUTPUT_HEIGHT - pad * 2;

  const aspect =
    sourceSize && sourceSize.width > 0 && sourceSize.height > 0
      ? sourceSize.width / sourceSize.height
      : 16 / 9;

  // Fit inner video area to the recorded video's exact aspect ratio (no black bars)
  let videoW = makeEven(maxFrameW);
  let videoH = makeEven(Math.round(videoW / aspect));
  if (videoH + chromeH > maxFrameH) {
    videoH = makeEven(maxFrameH - chromeH);
    videoW = makeEven(Math.round(videoH * aspect));
  }

  const frameW = videoW;
  const frameH = videoH + chromeH;
  const frameX = Math.round((OUTPUT_WIDTH - frameW) / 2);
  const frameY = Math.round((OUTPUT_HEIGHT - frameH) / 2);

  return {
    canvasW: OUTPUT_WIDTH,
    canvasH: OUTPUT_HEIGHT,
    frameX,
    frameY,
    frameW,
    frameH,
    chromeH,
    videoX: frameX,
    videoY: frameY + chromeH,
    videoW,
    videoH,
  };
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

async function canvasToUint8Array(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Gagal merender PNG Canvas.'))),
      'image/png',
    );
  });
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Generates the 1920x1080 Browser Window Frame background PNG (`frame_bg.png`).
 */
export async function renderBrowserFramePng(
  settings: FrameSettings,
  fallbackDomain: string,
  sourceSize?: { width: number; height: number },
): Promise<{ pngBytes: Uint8Array; layout: FrameLayout }> {
  const layout = computeFrameLayout(settings, sourceSize);
  const canvas = document.createElement('canvas');
  canvas.width = layout.canvasW;
  canvas.height = layout.canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context tidak tersedia.');

  // 1. Canvas background
  if (settings.backgroundStyle === 'soft-gradient') {
    const grad = ctx.createLinearGradient(0, 0, layout.canvasW, layout.canvasH);
    if (settings.theme === 'dark') {
      grad.addColorStop(0, '#0f172a');
      grad.addColorStop(0.5, '#1e1b4b');
      grad.addColorStop(1, '#312e81');
    } else {
      grad.addColorStop(0, '#eef2ff');
      grad.addColorStop(0.5, '#e0e7ff');
      grad.addColorStop(1, '#fae8ff');
    }
    ctx.fillStyle = grad;
  } else if (settings.backgroundStyle === 'brand-color') {
    const grad = ctx.createLinearGradient(0, 0, layout.canvasW, layout.canvasH);
    grad.addColorStop(0, settings.brandColor || '#4f46e5');
    grad.addColorStop(1, '#1e1b4b');
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = settings.theme === 'dark' ? '#111827' : '#f1f5f9';
  }
  ctx.fillRect(0, 0, layout.canvasW, layout.canvasH);

  if (settings.enabled) {
    const { frameX, frameY, frameW, frameH, chromeH } = layout;
    const isDark = settings.theme === 'dark';

    // 2. Drop shadow + outer browser window card
    ctx.save();
    ctx.shadowColor = isDark
      ? 'rgba(0, 0, 0, 0.55)'
      : 'rgba(15, 23, 42, 0.22)';
    ctx.shadowBlur = 48;
    ctx.shadowOffsetY = 20;
    roundRectPath(ctx, frameX, frameY, frameW, frameH, 16);
    ctx.fillStyle = isDark ? '#1e293b' : '#ffffff';
    ctx.fill();
    ctx.restore();

    // 3. Browser title / address chrome bar
    ctx.save();
    roundRectPath(ctx, frameX, frameY, frameW, frameH, 16);
    ctx.clip();

    ctx.fillStyle = isDark ? '#1e293b' : '#f8fafc';
    ctx.fillRect(frameX, frameY, frameW, chromeH);

    // Subtle divider line below chrome
    ctx.fillStyle = isDark ? '#334155' : '#e2e8f0';
    ctx.fillRect(frameX, frameY + chromeH - 1, frameW, 1);

    // Window controls (3 dots)
    const dotY = frameY + chromeH / 2;
    const dotColors = ['#ef4444', '#f59e0b', '#22c55e'];
    dotColors.forEach((color, idx) => {
      ctx.beginPath();
      ctx.arc(frameX + 18 + idx * 16, dotY, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    });

    // Optional clean address bar pill
    if (settings.showAddressBar) {
      const barW = Math.min(420, Math.round(frameW * 0.45));
      const barH = 22;
      const barX = frameX + Math.round((frameW - barW) / 2);
      const barY = frameY + Math.round((chromeH - barH) / 2);

      roundRectPath(ctx, barX, barY, barW, barH, 6);
      ctx.fillStyle = isDark ? '#0f172a' : '#e2e8f0';
      ctx.fill();

      const addrText = (settings.addressBarText || fallbackDomain || '').trim();
      ctx.fillStyle = isDark ? '#cbd5e1' : '#475569';
      ctx.font = '500 11px Inter, system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(addrText.slice(0, 68), barX + barW / 2, barY + barH / 2 + 0.5);
    }

    // Subtle border around browser window
    roundRectPath(ctx, frameX + 0.5, frameY + 0.5, frameW - 1, frameH - 1, 16);
    ctx.strokeStyle = isDark
      ? 'rgba(148, 163, 184, 0.25)'
      : 'rgba(15, 23, 42, 0.1)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.restore();
  }

  return {
    pngBytes: await canvasToUint8Array(canvas),
    layout,
  };
}

export interface ResolvedCalloutAppearance {
  showCallout: boolean;
  fontSize: number;
  bgColor: string;
  textColor: string;
  arrowColor: string;
  borderColor: string;
}

export function resolveCalloutAppearance(
  settings: HighlightSettings,
): ResolvedCalloutAppearance {
  const accent = settings.color || '#ef4444';
  const style = settings.calloutStyle ?? 'light';
  const fontSize = Math.min(32, Math.max(12, settings.calloutFontSize ?? 19));
  const showCallout = settings.showCalloutLabel !== false;

  if (style === 'dark') {
    return {
      showCallout,
      fontSize,
      bgColor: '#0f172a',
      textColor: '#f8fafc',
      arrowColor: '#e2e8f0',
      borderColor: 'rgba(248, 250, 252, 0.2)',
    };
  }
  if (style === 'accent') {
    return {
      showCallout,
      fontSize,
      bgColor: accent,
      textColor: '#ffffff',
      arrowColor: accent,
      borderColor: 'rgba(255, 255, 255, 0.28)',
    };
  }
  if (style === 'custom') {
    return {
      showCallout,
      fontSize,
      bgColor: settings.calloutBgColor || '#f1f5f9',
      textColor: settings.calloutTextColor || '#0f172a',
      arrowColor: settings.arrowColor || '#e2e8f0',
      borderColor: 'rgba(15, 23, 42, 0.16)',
    };
  }
  // 'light' default
  return {
    showCallout,
    fontSize,
    bgColor: '#f1f5f9',
    textColor: '#0f172a',
    arrowColor: '#e2e8f0',
    borderColor: 'rgba(15, 23, 42, 0.14)',
  };
}

/**
 * Generates a transparent per-step Click Highlight PNG (`highlight_step_XX.png`)
 * sized to `layout.videoW x layout.videoH`.
 */
export async function renderClickHighlightPng(
  step: StepRecord,
  stepNumber: number,
  settings: HighlightSettings,
  layout: FrameLayout,
  sourceSize?: { width: number; height: number },
): Promise<Uint8Array | null> {
  if (!settings.enabled || !step.highlightEnabled || !step.boundingBox) {
    return null;
  }

  const vw = step.viewportSize?.width || sourceSize?.width || 1280;
  const vh = step.viewportSize?.height || sourceSize?.height || 720;

  // Map viewport (vw x vh) into layout.videoW x layout.videoH with centered
  // aspect-preserving fit (exact both when video matches viewport and when
  // tabCapture/FFmpeg letterboxes viewport inside the frame).
  const fitScale = Math.min(layout.videoW / vw, layout.videoH / vh);
  const drawnW = vw * fitScale;
  const drawnH = vh * fitScale;
  const offsetX = (layout.videoW - drawnW) / 2;
  const offsetY = (layout.videoH - drawnH) / 2;

  const scaleX = drawnW / vw;
  const scaleY = drawnH / vh;

  const pad = 5;
  const x = Math.max(0, Math.round(offsetX + step.boundingBox.x * scaleX) - pad);
  const y = Math.max(0, Math.round(offsetY + step.boundingBox.y * scaleY) - pad);
  const w = Math.min(
    layout.videoW - x,
    Math.max(20, Math.round(step.boundingBox.width * scaleX) + pad * 2),
  );
  const h = Math.min(
    layout.videoH - y,
    Math.max(20, Math.round(step.boundingBox.height * scaleY) + pad * 2),
  );

  const canvas = document.createElement('canvas');
  canvas.width = layout.videoW;
  canvas.height = layout.videoH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const color = settings.color || '#ef4444';

  if (settings.style === 'spotlight') {
    // Darkened translucent backdrop with clear cutout around clicked element
    ctx.fillStyle = 'rgba(15, 23, 42, 0.52)';
    ctx.fillRect(0, 0, layout.videoW, layout.videoH);

    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    roundRectPath(ctx, x, y, w, h, 10);
    ctx.fill();
    ctx.restore();
  }

  // Outer glow ring
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 18;
  roundRectPath(ctx, x, y, w, h, 10);
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();

  // Secondary soft outer ring for border-ring style
  if (settings.style === 'border-ring') {
    ctx.save();
    roundRectPath(ctx, x - 5, y - 5, w + 10, h + 10, 14);
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }

  // Optional step number badge
  if (settings.showStepBadge) {
    const badgeR = 13;
    const badgeX = Math.max(badgeR + 4, Math.min(layout.videoW - badgeR - 4, x));
    const badgeY = Math.max(badgeR + 4, y - 4);

    ctx.save();
    ctx.beginPath();
    ctx.arc(badgeX, badgeY, badgeR, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 13px Inter, system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(stepNumber), badgeX, badgeY + 0.5);
    ctx.restore();
  }

  // Callout label pill + curved arrow pointing to the highlighted element
  const callout = resolveCalloutAppearance(settings);
  const rawLabel = (
    step.highlightText?.trim() ||
    step.actionTitle ||
    step.elementLabel ||
    ''
  )
    .replace(/["""'']/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (callout.showCallout && rawLabel) {
    const label =
      rawLabel.length > 42 ? `${rawLabel.slice(0, 41).trim()}…` : rawLabel;

    ctx.save();
    ctx.font = `600 ${callout.fontSize}px Inter, system-ui, -apple-system, sans-serif`;
    const textW = ctx.measureText(label).width;
    const padX = Math.round(callout.fontSize * 0.85);
    const pillW = Math.round(textW + padX * 2);
    const pillH = Math.round(callout.fontSize * 1.95);
    const margin = 16;
    const gapX = 64;
    const gapY = 48;

    // Choose quadrant: prefer above-right (like tutorial callout), flip if near edges
    const placeRight = x + w + gapX + pillW <= layout.videoW - margin;
    const placeAbove = y - gapY - pillH >= margin;

    let pillX = placeRight ? x + w + gapX - Math.round(pillW * 0.25) : x - gapX - Math.round(pillW * 0.75);
    let pillY = placeAbove ? y - gapY - pillH : y + h + gapY;

    pillX = Math.max(margin, Math.min(layout.videoW - pillW - margin, pillX));
    pillY = Math.max(margin, Math.min(layout.videoH - pillH - margin, pillY));

    // Curved arrow from pill edge -> highlight box edge
    const startX = placeRight
      ? pillX + Math.round(pillW * 0.38)
      : pillX + Math.round(pillW * 0.62);
    const startY = placeAbove ? pillY + pillH + 2 : pillY - 2;

    const endX = placeRight ? x + w + 12 : x - 12;
    const endY = y + Math.round(h / 2);

    // Control point creates a smooth sweeping curve into the target
    const ctrlX = placeRight
      ? Math.max(endX + 24, startX - 10)
      : Math.min(endX - 24, startX + 10);
    const ctrlY = endY;

    ctx.shadowColor = 'rgba(15, 23, 42, 0.55)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 2;
    ctx.strokeStyle = callout.arrowColor;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(ctrlX, ctrlY, endX, endY);
    ctx.stroke();

    // Arrowhead aligned with curve end tangent (ctrl -> end)
    const angle = Math.atan2(endY - ctrlY, endX - ctrlX);
    const headLen = 18;
    const spread = 0.68;
    ctx.beginPath();
    ctx.moveTo(
      endX - headLen * Math.cos(angle - spread),
      endY - headLen * Math.sin(angle - spread),
    );
    ctx.lineTo(endX, endY);
    ctx.lineTo(
      endX - headLen * Math.cos(angle + spread),
      endY - headLen * Math.sin(angle + spread),
    );
    ctx.stroke();

    // Callout pill background
    ctx.shadowColor = 'rgba(15, 23, 42, 0.35)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    roundRectPath(ctx, pillX, pillY, pillW, pillH, 8);
    ctx.fillStyle = callout.bgColor;
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = callout.borderColor;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Callout text
    ctx.fillStyle = callout.textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, pillX + pillW / 2, pillY + pillH / 2 + 0.5);
    ctx.restore();
  }

  return canvasToUint8Array(canvas);
}

/**
 * Applies pixelation/blur boxes onto a screenshot Blob and returns a new PNG Blob.
 */
export async function applyBlurRegionsToScreenshot(
  screenshotBlob: Blob,
  regions: BlurRegion[],
): Promise<Blob> {
  if (regions.length === 0) return screenshotBlob;

  const bitmap = await createImageBitmap(screenshotBlob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    return screenshotBlob;
  }

  ctx.drawImage(bitmap, 0, 0);

  for (const r of regions) {
    const rx = Math.round(r.x * bitmap.width);
    const ry = Math.round(r.y * bitmap.height);
    const rw = Math.max(4, Math.round(r.width * bitmap.width));
    const rh = Math.max(4, Math.round(r.height * bitmap.height));

    ctx.save();
    ctx.beginPath();
    ctx.rect(rx, ry, rw, rh);
    ctx.clip();
    ctx.filter = 'blur(16px)';
    ctx.drawImage(bitmap, 0, 0);
    ctx.restore();

    // Subtle translucent cover to guarantee unreadable sensitive text
    ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
    ctx.fillRect(rx, ry, rw, rh);
  }

  bitmap.close();

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Gagal menyimpan blur.'))),
      'image/png',
    );
  });
}

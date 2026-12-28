import { formatTimestamp, padStepNumber } from './format';
import type { ProjectRecord, StepRecord } from './types';

export function generateTutorialMarkdown(
  project: ProjectRecord,
  steps: StepRecord[],
): string {
  const lines: string[] = [];
  const heading = project.title.startsWith('Panduan:')
    ? project.title
    : `Panduan: ${project.title}`;

  lines.push(`# ${heading}`);
  lines.push('');
  lines.push('## Ringkasan');
  lines.push(
    project.summary.trim() ||
      `Panduan langkah demi langkah untuk ${project.title}.`,
  );
  lines.push('');
  lines.push('## Langkah-langkah');

  steps.forEach((step, idx) => {
    const num = idx + 1;
    const ts = formatTimestamp(step.timestampMs);
    const imgPath = `../raw/screenshots/step_${padStepNumber(num)}.png`;

    lines.push('');
    lines.push(`### Langkah ${num} \`[${ts}]\``);
    if (step.actionTitle && step.actionTitle.trim()) {
      lines.push(`**${step.actionTitle.trim()}**`);
    }
    lines.push(`![Langkah ${num}](${imgPath})`);
    lines.push(step.narrationId.trim() || step.actionTitle.trim());
  });

  lines.push('');
  return lines.join('\n');
}

export interface ParsedStepEntry {
  order: number;
  actionTitle?: string;
  narration: string;
  timestampMs?: number;
}

export interface ParsedMarkdownPatch {
  title?: string;
  summary?: string;
  stepNarrations: Map<number, string>;
  steps: ParsedStepEntry[];
}

function parseTimestampMs(raw?: string): number | undefined {
  if (!raw) return undefined;
  const m = raw.match(/(\d{1,2}):(\d{2})/);
  if (!m) return undefined;
  return (Number(m[1]) * 60 + Number(m[2])) * 1000;
}

/**
 * Parses edited or imported Markdown back into title, summary, and per-step
 * actionTitle + narration (1-indexed). Supports standard Mitsuki format
 * (`### Langkah N [MM:SS]`), `### Step N`, `### N. Judul`, and numbered lists.
 */
export function parseTutorialMarkdown(md: string): ParsedMarkdownPatch {
  const normalized = md.replace(/\r\n/g, '\n');
  const patch: ParsedMarkdownPatch = {
    stepNarrations: new Map<number, string>(),
    steps: [],
  };

  const titleMatch = normalized.match(/^#\s+(?:Panduan:\s*)?(.+)$/m);
  if (titleMatch) {
    patch.title = titleMatch[1].trim();
  }

  const summaryMatch = normalized.match(
    /##\s+Ringkasan\s*\n+([\s\S]*?)(?=\n##\s+|$)/i,
  );
  if (summaryMatch) {
    patch.summary = summaryMatch[1].trim();
  }

  // Match headings like:
  //   ### Langkah 1 `[00:05]`
  //   ### Langkah 1: Klik Simpan
  //   ## Step 2 [00:12]
  //   ### 1. Buka halaman login
  const headingRegex =
    /^#{2,4}\s+(?:(?:Langkah|Step)\s+(\d+)|(\d+)\.)([^\n]*)$/gim;
  const matches = Array.from(normalized.matchAll(headingRegex));

  if (matches.length > 0) {
    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      const stepNum = Number(m[1] || m[2]);
      if (Number.isNaN(stepNum) || stepNum < 1) continue;

      const restOfHeading = (m[3] || '').trim();
      const tsMatch = restOfHeading.match(/`?\[(\d{1,2}:\d{2})\]`?/);
      const timestampMs = parseTimestampMs(tsMatch?.[1]);

      // Extract optional inline title from heading (e.g. "### Langkah 1: Klik Simpan")
      let headingTitle = restOfHeading
        .replace(/`?\[\d{1,2}:\d{2}\]`?/g, '')
        .replace(/^[:\-—–.\s]+/, '')
        .trim();

      const bodyStart = (m.index ?? 0) + m[0].length;
      const bodyEnd =
        i + 1 < matches.length ? (matches[i + 1].index ?? normalized.length) : normalized.length;
      const rawBody = normalized.slice(bodyStart, bodyEnd);

      let boldTitle: string | undefined;
      const narrationLines: string[] = [];

      for (const rawLine of rawBody.split('\n')) {
        const t = rawLine.trim();
        if (!t) continue;
        if (t.startsWith('![')) continue;
        if (t.startsWith('---')) continue;
        if (!boldTitle && t.startsWith('**') && t.endsWith('**') && t.length > 4) {
          boldTitle = t.slice(2, -2).trim();
          continue;
        }
        narrationLines.push(t);
      }

      const actionTitle = boldTitle || headingTitle || undefined;
      const narration = narrationLines.join(' ').trim();

      patch.stepNarrations.set(stepNum, narration);
      patch.steps.push({
        order: stepNum,
        actionTitle,
        narration,
        timestampMs,
      });
    }
    return patch;
  }

  // Fallback: numbered list items ("1. ...", "2. ...") under ## Langkah-langkah or whole doc
  const stepsSectionMatch = normalized.match(
    /##\s+(?:Langkah-langkah|Steps?)\s*\n+([\s\S]*)$/i,
  );
  const sectionText = stepsSectionMatch ? stepsSectionMatch[1] : normalized;
  const listRegex = /^(\d+)\.\s+(.+)$/gm;
  let lm: RegExpExecArray | null;
  while ((lm = listRegex.exec(sectionText)) !== null) {
    const stepNum = Number(lm[1]);
    const text = lm[2].trim();
    if (!Number.isNaN(stepNum) && text) {
      patch.stepNarrations.set(stepNum, text);
      patch.steps.push({
        order: stepNum,
        narration: text,
      });
    }
  }

  return patch;
}

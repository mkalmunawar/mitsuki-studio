export function formatTimestamp(ms: number): string {
  const safeMs = Math.max(0, Math.floor(ms));
  const totalSec = Math.floor(safeMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationSec(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
}

export function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'tutorial-mitsuki'
  );
}

export function formatDateSlug(ts = Date.now()): string {
  const d = new Date(ts);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function extractCleanDomain(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    return u.host + (u.pathname !== '/' ? u.pathname : '');
  } catch {
    return rawUrl || 'app.example.com';
  }
}

export function sanitizeUrlPath(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    return u.pathname + (u.hash || '');
  } catch {
    return rawUrl;
  }
}

export function padStepNumber(n: number): string {
  return String(n).padStart(3, '0');
}

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

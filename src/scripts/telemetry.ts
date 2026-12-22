export type TelemetryEventKind =
  | 'page_view'
  | 'component_view'
  | 'copy_script'
  | 'download'
  | 'open_agy'
  | 'collection_copy';

export interface TelemetryPayload {
  event: TelemetryEventKind;
  id?: string;
  type?: string;
}

export interface LiveStatsResponse {
  live: boolean;
  updatedAt: string;
  totals: {
    pageViews: number;
    componentViews: number;
    scriptCopies: number;
    downloads: number;
    openAgy: number;
    collectionCopies: number;
  };
  daily: Array<{
    date: string;
    views: number;
    installs: number;
  }>;
  byType: Record<string, { views: number; installs: number }>;
  topViewed: Array<{ id: string; count: number }>;
  topInstalled: Array<{ id: string; count: number }>;
  collections: Record<string, number>;
}

function getEndpointUrl(): string {
  const base = (document.documentElement.dataset.base || '').replace(/\/+$/, '');
  return `${base}/api/stats.php`;
}

export function trackTelemetry(payload: TelemetryPayload): void {
  if (typeof window === 'undefined') return;
  const host = window.location.hostname.toLowerCase();
  // Skip local static dev/preview servers without PHP runtime
  if (host === 'localhost' || host === '127.0.0.1' || host === '') return;

  const body = JSON.stringify({
    event: payload.event,
    ...(payload.id ? { id: payload.id.slice(0, 120) } : {}),
    ...(payload.type ? { type: payload.type.slice(0, 32) } : {}),
  });

  const url = getEndpointUrl();
  try {
    if (typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], { type: 'application/json' });
      if (navigator.sendBeacon(url, blob)) return;
    }
    void fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
      credentials: 'omit',
    }).catch(() => {});
  } catch {
    // telemetry must never interrupt UX
  }
}

export async function fetchLiveStats(): Promise<LiveStatsResponse | null> {
  if (typeof window === 'undefined') return null;
  try {
    const res = await fetch(getEndpointUrl(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return null;
    const data = (await res.json()) as LiveStatsResponse;
    if (!data || typeof data !== 'object' || !data.totals) return null;
    return data;
  } catch {
    return null;
  }
}

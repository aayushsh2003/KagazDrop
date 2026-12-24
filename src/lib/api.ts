import type {
  AppConfig,
  JobStatus,
  PaymentChannel,
  PaymentStatus,
  PrintJob,
  PublicTrackedJob,
  ShopSettings,
} from '../shared/types.ts';

async function parseJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // ignore non-json error response
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export async function fetchConfig(): Promise<AppConfig> {
  return parseJson<AppConfig>(await fetch('/api/config'));
}

export async function fetchShop(): Promise<ShopSettings> {
  return parseJson<ShopSettings>(await fetch('/api/shop'));
}

export async function updateShop(settings: ShopSettings): Promise<ShopSettings> {
  return parseJson<ShopSettings>(
    await fetch('/api/shop', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    })
  );
}

export async function fetchJobs(status = 'all', q = ''): Promise<PrintJob[]> {
  const params = new URLSearchParams();
  if (status && status !== 'all') params.set('status', status);
  if (q.trim()) params.set('q', q.trim());
  const qs = params.toString();
  return parseJson<PrintJob[]>(await fetch(`/api/jobs${qs ? `?${qs}` : ''}`));
}

export async function createPrintJob(formData: FormData): Promise<{
  job: PrintJob;
  tracked: PublicTrackedJob;
}> {
  return parseJson(
    await fetch('/api/jobs', {
      method: 'POST',
      body: formData,
    })
  );
}

export async function updatePrintJob(
  id: string,
  patch: {
    status?: JobStatus;
    paymentStatus?: PaymentStatus;
    paymentChannel?: PaymentChannel;
    operatorNote?: string;
  }
): Promise<PrintJob> {
  return parseJson<PrintJob>(
    await fetch(`/api/jobs/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
  );
}

export async function batchUpdateJobs(
  ids: string[],
  patch: {
    status?: JobStatus;
    paymentStatus?: PaymentStatus;
    paymentChannel?: PaymentChannel;
  }
): Promise<{ updated: PrintJob[] }> {
  return parseJson<{ updated: PrintJob[] }>(
    await fetch('/api/jobs/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids, ...patch }),
    })
  );
}

export async function purgeJobFiles(id: string): Promise<PrintJob> {
  return parseJson<PrintJob>(
    await fetch(`/api/jobs/${encodeURIComponent(id)}/purge-files`, {
      method: 'POST',
    })
  );
}

export async function reprintPrintJob(id: string): Promise<PrintJob> {
  return parseJson<PrintJob>(
    await fetch(`/api/jobs/${encodeURIComponent(id)}/reprint`, {
      method: 'POST',
    })
  );
}

export async function deletePrintJob(id: string): Promise<void> {
  await parseJson(
    await fetch(`/api/jobs/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  );
}

export async function trackOrderByCode(code: string): Promise<PublicTrackedJob> {
  return parseJson<PublicTrackedJob>(
    await fetch(`/api/jobs/track/${encodeURIComponent(code.trim().toUpperCase())}`)
  );
}

export function getFilePreviewUrl(jobId: string, fileId?: string): string {
  const qs = fileId ? `?fileId=${encodeURIComponent(fileId)}` : '';
  return `/api/files/${encodeURIComponent(jobId)}${qs}`;
}

export function getFileDownloadUrl(jobId: string, fileId?: string): string {
  const params = new URLSearchParams({ download: '1' });
  if (fileId) params.set('fileId', fileId);
  return `/api/files/${encodeURIComponent(jobId)}?${params.toString()}`;
}

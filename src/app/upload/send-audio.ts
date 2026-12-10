const PARALLEL_PARTS = 3;
const RETRY_DELAYS_MS = [1000, 2000, 4000];

export class UploadError extends Error {}

/**
 * PUTs every part not in `acked`, three at a time. A network error or 5xx retries that part with
 * backoff; any other 4xx stops the upload. 409 means the server already has the whole file.
 * `acked` is kept by the caller so Retry resends only what never arrived.
 */
export async function sendAudio(
  file: Blob,
  plan: { readonly audioId: string; readonly partSize: number; readonly partCount: number },
  acked: Set<number>,
  onProgress: (done: number, total: number) => void
): Promise<void> {
  const queue = Array.from({ length: plan.partCount }, (_, seq) => seq).filter((seq) => !acked.has(seq));
  onProgress(acked.size, plan.partCount);

  async function sendPart(seq: number): Promise<void> {
    const body = file.slice(seq * plan.partSize, (seq + 1) * plan.partSize);
    for (let attempt = 0; ; attempt++) {
      let status: number;
      try {
        status = (
          await fetch(`/api/audio/${plan.audioId}/parts/${seq}`, {
            method: "PUT",
            body,
            headers: { "Content-Type": "application/octet-stream" },
          })
        ).status;
      } catch {
        status = 0;
      }
      if (status === 204 || status === 409) return;
      if (status === 401) throw new UploadError("Your sign-in expired. Sign in again, then press Retry.");
      if (status >= 400 && status < 500) throw new UploadError("The server refused part of the file. Start again.");
      if (attempt >= RETRY_DELAYS_MS.length) throw new UploadError("The connection dropped. Press Retry to continue.");
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
    }
  }

  async function worker(): Promise<void> {
    for (let seq = queue.shift(); seq !== undefined; seq = queue.shift()) {
      try {
        await sendPart(seq);
      } catch (err) {
        queue.length = 0;
        throw err;
      }
      acked.add(seq);
      onProgress(acked.size, plan.partCount);
    }
  }

  await Promise.all(Array.from({ length: PARALLEL_PARTS }, worker));
}

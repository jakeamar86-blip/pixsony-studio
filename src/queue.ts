/**
 * Queue Manager - Handles job queue with retry logic and rate limiting
 */

export interface QueuedJob {
    id: string;
    type: "rigging" | "text_to_3d" | "image_to_3d";
    payload: Record<string, unknown>;
    attempts: number;
    maxAttempts: number;
    lastError?: string;
    createdAt: string;
    nextRetryAt?: string;
}

export interface QueueStats {
    pending: number;
    processing: number;
    completed: number;
    failed: number;
    totalProcessed: number;
}

/**
 * Generate queue key for KV storage
 */
function queueKey(id: string): string {
    return `queue:job:${id}`;
}

function statsKey(): string {
    return "queue:stats";
}

/**
 * Add job to queue
 */
export async function enqueueJob(
    kv: KVNamespace,
    job: Omit<QueuedJob, "id" | "attempts" | "createdAt">
): Promise<string> {
    const id = crypto.randomUUID();
    const queuedJob: QueuedJob = {
        ...job,
        id,
        attempts: 0,
        maxAttempts: job.maxAttempts || 3,
        createdAt: new Date().toISOString(),
    };

    await kv.put(queueKey(id), JSON.stringify(queuedJob));

    // Update stats
    const stats = await getQueueStats(kv);
    stats.pending++;
    await kv.put(statsKey(), JSON.stringify(stats));

    return id;
}

/**
 * Get job from queue
 */
export async function getQueuedJob(
    kv: KVNamespace,
    id: string
): Promise<QueuedJob | null> {
    const raw = await kv.get(queueKey(id));
    return raw ? JSON.parse(raw) : null;
}

/**
 * Update job status after attempt
 */
export async function updateJobAttempt(
    kv: KVNamespace,
    id: string,
    success: boolean,
    error?: string
): Promise<void> {
    const job = await getQueuedJob(kv, id);
    if (!job) return;

    const stats = await getQueueStats(kv);

    if (success) {
        // Job completed successfully
        await kv.delete(queueKey(id));
        stats.pending--;
        stats.completed++;
        stats.totalProcessed++;
    } else {
        // Job failed
        job.attempts++;
        job.lastError = error;

        if (job.attempts >= job.maxAttempts) {
            // Max retries reached
            await kv.delete(queueKey(id));
            stats.pending--;
            stats.failed++;
            stats.totalProcessed++;
        } else {
            // Schedule retry with exponential backoff
            const backoffMs = Math.pow(2, job.attempts) * 1000; // 2s, 4s, 8s...
            job.nextRetryAt = new Date(Date.now() + backoffMs).toISOString();
            await kv.put(queueKey(id), JSON.stringify(job));
        }
    }

    await kv.put(statsKey(), JSON.stringify(stats));
}

/**
 * Get queue statistics
 */
export async function getQueueStats(kv: KVNamespace): Promise<QueueStats> {
    const raw = await kv.get(statsKey());
    if (raw) {
        return JSON.parse(raw);
    }
    return {
        pending: 0,
        processing: 0,
        completed: 0,
        failed: 0,
        totalProcessed: 0,
    };
}

/**
 * Calculate retry delay with exponential backoff
 */
export function calculateRetryDelay(attempt: number, baseMs = 1000): number {
    // Exponential backoff: 1s, 2s, 4s, 8s, 16s (max 60s)
    return Math.min(Math.pow(2, attempt) * baseMs, 60000);
}

/**
 * Check if job should be retried
 */
export function shouldRetry(job: QueuedJob): boolean {
    if (job.attempts >= job.maxAttempts) {
        return false;
    }

    if (job.nextRetryAt) {
        return new Date() >= new Date(job.nextRetryAt);
    }

    return true;
}

/**
 * Monitoring and Metrics for Meshy Orchestrator
 */

export interface Metrics {
    requests: {
        total: number;
        byEndpoint: Record<string, number>;
        byStatus: Record<string, number>;
    };
    jobs: {
        started: number;
        completed: number;
        failed: number;
        avgProcessingTimeMs: number;
    };
    r2: {
        uploads: number;
        downloads: number;
        bytesTransferred: number;
    };
    lastUpdated: string;
}

const METRICS_KEY = "metrics:global";

/**
 * Get current metrics from KV
 */
export async function getMetrics(kv: KVNamespace): Promise<Metrics> {
    const raw = await kv.get(METRICS_KEY);
    if (raw) {
        return JSON.parse(raw);
    }
    return createEmptyMetrics();
}

/**
 * Create empty metrics object
 */
function createEmptyMetrics(): Metrics {
    return {
        requests: {
            total: 0,
            byEndpoint: {},
            byStatus: {},
        },
        jobs: {
            started: 0,
            completed: 0,
            failed: 0,
            avgProcessingTimeMs: 0,
        },
        r2: {
            uploads: 0,
            downloads: 0,
            bytesTransferred: 0,
        },
        lastUpdated: new Date().toISOString(),
    };
}

/**
 * Record a request
 */
export async function recordRequest(
    kv: KVNamespace,
    endpoint: string,
    statusCode: number
): Promise<void> {
    const metrics = await getMetrics(kv);

    metrics.requests.total++;
    metrics.requests.byEndpoint[endpoint] =
        (metrics.requests.byEndpoint[endpoint] || 0) + 1;
    metrics.requests.byStatus[statusCode.toString()] =
        (metrics.requests.byStatus[statusCode.toString()] || 0) + 1;
    metrics.lastUpdated = new Date().toISOString();

    await kv.put(METRICS_KEY, JSON.stringify(metrics));
}

/**
 * Record a job event
 */
export async function recordJobEvent(
    kv: KVNamespace,
    event: "started" | "completed" | "failed",
    processingTimeMs?: number
): Promise<void> {
    const metrics = await getMetrics(kv);

    switch (event) {
        case "started":
            metrics.jobs.started++;
            break;
        case "completed":
            metrics.jobs.completed++;
            if (processingTimeMs !== undefined) {
                // Update rolling average
                const total = metrics.jobs.completed;
                metrics.jobs.avgProcessingTimeMs =
                    (metrics.jobs.avgProcessingTimeMs * (total - 1) + processingTimeMs) /
                    total;
            }
            break;
        case "failed":
            metrics.jobs.failed++;
            break;
    }

    metrics.lastUpdated = new Date().toISOString();
    await kv.put(METRICS_KEY, JSON.stringify(metrics));
}

/**
 * Record R2 operation
 */
export async function recordR2Operation(
    kv: KVNamespace,
    operation: "upload" | "download",
    bytes: number
): Promise<void> {
    const metrics = await getMetrics(kv);

    if (operation === "upload") {
        metrics.r2.uploads++;
    } else {
        metrics.r2.downloads++;
    }
    metrics.r2.bytesTransferred += bytes;
    metrics.lastUpdated = new Date().toISOString();

    await kv.put(METRICS_KEY, JSON.stringify(metrics));
}

/**
 * Format bytes to human readable
 */
export function formatBytes(bytes: number): string {
    if (bytes === 0) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
}

/**
 * Format duration to human readable
 */
export function formatDuration(ms: number): string {
    if (ms < 1000) return `${ms}ms`;
    if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
    return `${(ms / 60000).toFixed(1)}m`;
}

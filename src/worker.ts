/**
 * Meshy Orchestrator - Cloudflare Worker
 * 
 * Routes:
 * - POST /start - Start a new Meshy job
 * - POST /webhook/meshy - Receive webhook callbacks from Meshy
 * - GET /status - Query job status
 * - GET /download - Stream model from R2
 */

import { verifyHmac } from "./crypto";
import { startMeshyJob, getMeshyJobStatus, type MeshyWebhookPayload } from "./meshy";
import { getQueueStats } from "./queue";
import { recordRequest, recordJobEvent, recordR2Operation, getMetrics } from "./metrics";

/**
 * Worker environment bindings
 */
export interface Env {
    KV: KVNamespace;
    R2: R2Bucket;
    MESHY_API_KEY: string;
    WEBHOOK_SECRET: string;
    PUBLIC_BASE_URL: string;
    MESHY_START_URL?: string;
    DEV_MODE?: string;
}

/**
 * Task state stored in KV
 */
interface TaskState {
    task_id: string;
    status: string;
    type?: string;
    created_at: string;
    updated_at?: string;
    progress?: number;
    download_url?: string;
    signed_download_url?: string;
    r2_key?: string;
    error_message?: string;
}

/**
 * Generate KV key for task
 */
function key(taskId: string): string {
    return `meshy:task:${taskId}`;
}

/**
 * Get task state from KV
 */
async function getState(env: Env, taskId: string): Promise<TaskState | null> {
    const raw = await env.KV.get(key(taskId));
    return raw ? JSON.parse(raw) : null;
}

/**
 * Create JSON response
 */
function json(data: unknown, status = 200): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type, Authorization",
        },
    });
}

/**
 * Copy completed model to R2 storage
 */
async function copyToR2(
    env: Env,
    taskId: string,
    downloadUrl: string
): Promise<string | null> {
    try {
        const response = await fetch(downloadUrl);
        if (!response.ok || !response.body) {
            console.error(`Failed to download from Meshy: ${response.status}`);
            return null;
        }

        // Determine file extension from URL or default to glb
        const urlPath = new URL(downloadUrl).pathname;
        const ext = urlPath.split(".").pop() || "glb";
        const r2Key = `rigged-models/${taskId}/model.${ext}`;

        // Stream directly to R2
        await env.R2.put(r2Key, response.body, {
            httpMetadata: {
                contentType: response.headers.get("content-type") || "model/gltf-binary",
            },
        });

        return r2Key;
    } catch (error) {
        console.error("R2 copy failed:", error);
        return null;
    }
}

/**
 * Main worker handler
 */
export default {
    async fetch(req: Request, env: Env): Promise<Response> {
        const url = new URL(req.url);

        // Handle CORS preflight
        if (req.method === "OPTIONS") {
            return new Response(null, {
                headers: {
                    "Access-Control-Allow-Origin": "*",
                    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
                    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Meshy-Sig",
                },
            });
        }

        try {
            // =====================
            // POST /start - Start a new Meshy job
            // =====================
            if (req.method === "POST" && url.pathname === "/start") {
                const body = await req.json<{
                    type?: "rigging" | "text_to_3d" | "image_to_3d";
                    prompt?: string;
                    model_url?: string;
                    image_url?: string;
                    webhook_token?: string;
                    art_style?: string;
                    negative_prompt?: string;
                }>();

                // Validate required fields based on type
                const jobType = body.type || "text_to_3d";

                if (jobType === "rigging" && !body.model_url) {
                    return json({ error: "model_url required for rigging" }, 400);
                }
                if (jobType === "text_to_3d" && !body.prompt) {
                    return json({ error: "prompt required for text_to_3d" }, 400);
                }
                if (jobType === "image_to_3d" && !body.image_url) {
                    return json({ error: "image_url required for image_to_3d" }, 400);
                }

                // Build webhook URL
                const webhookUrl = `${env.PUBLIC_BASE_URL}/webhook/meshy`;

                // Start the Meshy job
                const { task_id } = await startMeshyJob(env, {
                    type: jobType,
                    prompt: body.prompt,
                    model_url: body.model_url,
                    image_url: body.image_url,
                    webhook_token: body.webhook_token,
                    webhook_url: webhookUrl,
                    art_style: body.art_style,
                    negative_prompt: body.negative_prompt,
                });

                // Store initial state in KV
                const state: TaskState = {
                    task_id,
                    type: jobType,
                    status: "queued",
                    created_at: new Date().toISOString(),
                };
                await env.KV.put(key(task_id), JSON.stringify(state));

                // Record job start metric
                await recordJobEvent(env.KV, "started");

                return json({ task_id, status: "queued" }, 201);
            }

            // =====================
            // POST /webhook/meshy - Receive Meshy callbacks
            // =====================
            if (req.method === "POST" && url.pathname === "/webhook/meshy") {
                // Verify webhook signature
                const isValid = await verifyHmac(req, env.WEBHOOK_SECRET);
                if (!isValid) {
                    // Only allow bypass in development mode
                    if (env.DEV_MODE !== "true") {
                        return json({ error: "Invalid webhook signature" }, 401);
                    }
                    console.warn("Webhook signature verification failed - allowing for dev mode");
                }

                const payload = await req.json<MeshyWebhookPayload>();
                const taskId = payload.task_id || "unknown";
                const prev = await getState(env, taskId);

                // Copy to R2 if completed and has download URL
                let r2Key: string | null = null;
                if (
                    payload.status === "completed" &&
                    (payload.download_url || payload.signed_download_url)
                ) {
                    const downloadUrl = payload.download_url || payload.signed_download_url!;
                    r2Key = await copyToR2(env, taskId, downloadUrl);
                    if (r2Key) {
                        await recordR2Operation(env.KV, "upload", 0); // Size unknown from stream
                    }
                }

                // Record job completion/failure metric
                if (payload.status === "completed") {
                    const prev = await getState(env, taskId);
                    const processingTimeMs = prev?.created_at
                        ? Date.now() - new Date(prev.created_at).getTime()
                        : undefined;
                    await recordJobEvent(env.KV, "completed", processingTimeMs);
                } else if (payload.status === "failed") {
                    await recordJobEvent(env.KV, "failed");
                }

                // Update state in KV
                const next: TaskState = {
                    task_id: taskId,
                    status: payload.status,
                    type: prev?.type,
                    created_at: prev?.created_at || new Date().toISOString(),
                    updated_at: new Date().toISOString(),
                    progress: payload.progress,
                    download_url: payload.download_url,
                    signed_download_url: payload.signed_download_url,
                    error_message: payload.error_message,
                    ...(r2Key && { r2_key: r2Key }),
                };
                await env.KV.put(key(taskId), JSON.stringify(next));

                return json({ ok: true });
            }

            // =====================
            // GET /status - Query job status
            // =====================
            if (req.method === "GET" && url.pathname === "/status") {
                const taskId = url.searchParams.get("task_id");
                if (!taskId) {
                    return json({ error: "task_id required" }, 400);
                }

                let state = await getState(env, taskId);

                // If no state or still processing, optionally poll Meshy directly
                if (!state || (state.status !== "completed" && state.status !== "failed")) {
                    try {
                        const meshyStatus = await getMeshyJobStatus(
                            env,
                            taskId,
                            state?.type || "text_to_3d"
                        );

                        // Copy to R2 if newly completed
                        let r2Key: string | null = null;
                        if (
                            meshyStatus.status === "completed" &&
                            (meshyStatus.download_url || meshyStatus.signed_download_url)
                        ) {
                            const downloadUrl =
                                meshyStatus.download_url || meshyStatus.signed_download_url!;
                            r2Key = await copyToR2(env, taskId, downloadUrl);
                        }

                        // Update local state
                        state = {
                            task_id: taskId,
                            type: state?.type,
                            status: meshyStatus.status,
                            progress: meshyStatus.progress,
                            download_url: meshyStatus.download_url,
                            signed_download_url: meshyStatus.signed_download_url,
                            error_message: meshyStatus.error_message,
                            created_at: state?.created_at || new Date().toISOString(),
                            updated_at: new Date().toISOString(),
                            ...(r2Key && { r2_key: r2Key }),
                        };
                        await env.KV.put(key(taskId), JSON.stringify(state));
                    } catch (error) {
                        // If Meshy poll fails, return cached state or empty
                        if (!state) {
                            return json({ error: "Task not found" }, 404);
                        }
                    }
                }

                return json(state || {});
            }

            // =====================
            // GET /download - Stream model from R2
            // =====================
            if (req.method === "GET" && url.pathname === "/download") {
                const taskId = url.searchParams.get("task_id");
                if (!taskId) {
                    return json({ error: "task_id required" }, 400);
                }

                const state = await getState(env, taskId);
                if (!state?.r2_key) {
                    // If no R2 key but has download_url, redirect to Meshy URL
                    if (state?.download_url || state?.signed_download_url) {
                        const redirectUrl = state.signed_download_url || state.download_url;
                        return Response.redirect(redirectUrl!, 302);
                    }
                    return json({ error: "Model not found or not yet ready" }, 404);
                }

                const obj = await env.R2.get(state.r2_key);
                if (!obj || !obj.body) {
                    return json({ error: "Model file missing from storage" }, 404);
                }

                return new Response(obj.body, {
                    headers: {
                        "Content-Type": obj.httpMetadata?.contentType || "application/octet-stream",
                        "Content-Disposition": `attachment; filename="${taskId}.glb"`,
                        "Access-Control-Allow-Origin": "*",
                    },
                });
            }

            // =====================
            // GET /health - Health check endpoint
            // =====================
            if (req.method === "GET" && url.pathname === "/health") {
                return json({ status: "ok", timestamp: new Date().toISOString() });
            }

            // =====================
            // GET /metrics - Get system metrics
            // =====================
            if (req.method === "GET" && url.pathname === "/metrics") {
                const metrics = await getMetrics(env.KV);
                const queueStats = await getQueueStats(env.KV);
                return json({ ...metrics, queue: queueStats });
            }

            // =====================
            // GET /dashboard - Serve monitoring dashboard
            // =====================
            if (req.method === "GET" && url.pathname === "/dashboard") {
                const dashboardHtml = `<!DOCTYPE html>
<html><head><meta http-equiv="refresh" content="0;url=https://raw.githubusercontent.com/user/repo/main/dashboard.html"></head>
<body><p>Open dashboard.html locally or deploy to a static host.</p></body></html>`;
                return new Response(dashboardHtml, {
                    headers: { "Content-Type": "text/html" },
                });
            }

            // 404 for unmatched routes
            return new Response("Not found", { status: 404 });

        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : "Internal server error";
            console.error("Worker error:", error);
            return json({ error: message }, 500);
        }
    },
} satisfies ExportedHandler<Env>;

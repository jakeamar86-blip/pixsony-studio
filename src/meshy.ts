/**
 * Meshy AI API client
 * Supports rigging, text-to-3D, and image-to-3D job types
 */

import type { Env } from "./worker";

/**
 * Request body for starting a Meshy job
 */
export interface StartBody {
    type: "rigging" | "text_to_3d" | "image_to_3d";
    prompt?: string;
    model_url?: string;
    webhook_token?: string;
    webhook_url?: string;
    // Additional options for text-to-3d
    art_style?: string;
    negative_prompt?: string;
    // Additional options for image-to-3d
    image_url?: string;
}

/**
 * Response from Meshy API when starting a job
 */
export interface MeshyStartResponse {
    task_id: string;
    result?: string;
}

/**
 * Webhook payload received from Meshy when job status changes
 */
export interface MeshyWebhookPayload {
    task_id: string;
    status: "pending" | "processing" | "completed" | "failed";
    progress?: number;
    download_url?: string;
    signed_download_url?: string;
    error_message?: string;
    webhook_token?: string;
}

/**
 * Get the appropriate Meshy API endpoint based on job type
 */
function getMeshyEndpoint(type: string, env: Env): string {
    // Use environment override if provided
    if (env.MESHY_START_URL) {
        return env.MESHY_START_URL;
    }

    // Default endpoints for different job types
    switch (type) {
        case "rigging":
            return "https://api.meshy.ai/openapi/v1/rigging";
        case "text_to_3d":
            return "https://api.meshy.ai/openapi/v2/text-to-3d";
        case "image_to_3d":
            return "https://api.meshy.ai/openapi/v1/image-to-3d";
        default:
            return "https://api.meshy.ai/openapi/v2/text-to-3d";
    }
}

/**
 * Start a new Meshy AI job
 * @param env - Worker environment with API key
 * @param body - Job configuration
 * @returns Promise with task_id
 */
export async function startMeshyJob(
    env: Env,
    body: StartBody
): Promise<MeshyStartResponse> {
    const url = getMeshyEndpoint(body.type, env);

    const requestBody: Record<string, unknown> = {
        mode: "preview", // Use preview mode for faster processing
    };

    // Add type-specific fields
    if (body.type === "rigging" && body.model_url) {
        requestBody.model_url = body.model_url;
    } else if (body.type === "text_to_3d" && body.prompt) {
        requestBody.prompt = body.prompt;
        if (body.art_style) requestBody.art_style = body.art_style;
        if (body.negative_prompt) requestBody.negative_prompt = body.negative_prompt;
    } else if (body.type === "image_to_3d" && body.image_url) {
        requestBody.image_url = body.image_url;
    }

    // Add webhook configuration if provided
    if (body.webhook_url) {
        requestBody.webhook_url = body.webhook_url;
    }
    if (body.webhook_token) {
        requestBody.webhook_token = body.webhook_token;
    }

    const response = await fetch(url, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${env.MESHY_API_KEY}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
        const error = await response.text();
        throw new Error(`Meshy start failed: ${response.status} - ${error}`);
    }

    return response.json<MeshyStartResponse>();
}

/**
 * Poll Meshy API for job status (alternative to webhooks)
 * @param env - Worker environment with API key
 * @param taskId - The task ID to check
 * @returns Promise with current status
 */
export async function getMeshyJobStatus(
    env: Env,
    taskId: string,
    type: string = "text_to_3d"
): Promise<MeshyWebhookPayload> {
    const baseUrl = getMeshyEndpoint(type, env);
    const url = `${baseUrl}/${taskId}`;

    const response = await fetch(url, {
        method: "GET",
        headers: {
            Authorization: `Bearer ${env.MESHY_API_KEY}`,
        },
    });

    if (!response.ok) {
        throw new Error(`Meshy status check failed: ${response.status}`);
    }

    return response.json<MeshyWebhookPayload>();
}

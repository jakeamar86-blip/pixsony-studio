/**
 * HMAC signature verification for Meshy webhook callbacks
 * Uses Web Crypto API for secure signature validation
 */

/**
 * Verify HMAC-SHA256 signature from webhook request
 * @param req - The incoming request
 * @param secret - The webhook secret for HMAC
 * @param headerName - The header containing the signature (default: X-Meshy-Sig)
 * @returns Promise<boolean> - True if signature is valid
 */
export async function verifyHmac(
    req: Request,
    secret: string,
    headerName = "X-Meshy-Sig"
): Promise<boolean> {
    const sig = req.headers.get(headerName);
    if (!sig) return false;

    const raw = await req.clone().arrayBuffer();

    // Import the secret key for HMAC
    const key = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(secret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"]
    );

    // Calculate the expected signature
    const mac = await crypto.subtle.sign("HMAC", key, raw);
    const calc = [...new Uint8Array(mac)]
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");

    // Timing-safe comparison to prevent timing attacks
    if (sig.length !== calc.length) return false;

    // Use constant-time comparison
    let result = 0;
    for (let i = 0; i < sig.length; i++) {
        result |= sig.charCodeAt(i) ^ calc.charCodeAt(i);
    }
    return result === 0;
}

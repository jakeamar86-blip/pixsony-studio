/**
 * Tests for crypto.ts - HMAC signature verification
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { verifyHmac } from './crypto';

describe('verifyHmac', () => {
    const secret = 'test-secret-key';

    async function createSignedRequest(body: string, secret: string): Promise<Request> {
        const encoder = new TextEncoder();
        const key = await crypto.subtle.importKey(
            'raw',
            encoder.encode(secret),
            { name: 'HMAC', hash: 'SHA-256' },
            false,
            ['sign']
        );
        const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(body));
        const hexSignature = [...new Uint8Array(signature)]
            .map(b => b.toString(16).padStart(2, '0'))
            .join('');

        return new Request('https://example.com/webhook', {
            method: 'POST',
            body: body,
            headers: {
                'Content-Type': 'application/json',
                'X-Meshy-Sig': hexSignature,
            },
        });
    }

    it('should return true for valid signature', async () => {
        const body = JSON.stringify({ task_id: 'test-123', status: 'completed' });
        const request = await createSignedRequest(body, secret);

        const result = await verifyHmac(request, secret);
        expect(result).toBe(true);
    });

    it('should return false for invalid signature', async () => {
        const body = JSON.stringify({ task_id: 'test-123', status: 'completed' });
        const request = await createSignedRequest(body, secret);

        // Use a different secret for verification
        const result = await verifyHmac(request, 'wrong-secret');
        expect(result).toBe(false);
    });

    it('should return false for missing signature header', async () => {
        const request = new Request('https://example.com/webhook', {
            method: 'POST',
            body: JSON.stringify({ task_id: 'test-123' }),
            headers: { 'Content-Type': 'application/json' },
        });

        const result = await verifyHmac(request, secret);
        expect(result).toBe(false);
    });

    it('should return false for tampered body', async () => {
        const originalBody = JSON.stringify({ task_id: 'test-123', status: 'completed' });
        const request = await createSignedRequest(originalBody, secret);

        // Create a new request with the same signature but different body
        const tamperedRequest = new Request('https://example.com/webhook', {
            method: 'POST',
            body: JSON.stringify({ task_id: 'test-123', status: 'failed' }), // Changed!
            headers: {
                'Content-Type': 'application/json',
                'X-Meshy-Sig': request.headers.get('X-Meshy-Sig')!,
            },
        });

        const result = await verifyHmac(tamperedRequest, secret);
        expect(result).toBe(false);
    });

    it('should use custom header name when provided', async () => {
        const body = JSON.stringify({ task_id: 'test-123' });
        const encoder = new TextEncoder();
        const key = await crypto.subtle.importKey(
            'raw',
            encoder.encode(secret),
            { name: 'HMAC', hash: 'SHA-256' },
            false,
            ['sign']
        );
        const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(body));
        const hexSignature = [...new Uint8Array(signature)]
            .map(b => b.toString(16).padStart(2, '0'))
            .join('');

        const request = new Request('https://example.com/webhook', {
            method: 'POST',
            body: body,
            headers: {
                'Content-Type': 'application/json',
                'X-Custom-Sig': hexSignature,
            },
        });

        const result = await verifyHmac(request, secret, 'X-Custom-Sig');
        expect(result).toBe(true);
    });
});

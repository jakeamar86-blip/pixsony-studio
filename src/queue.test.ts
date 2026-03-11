/**
 * Tests for queue.ts - Job queue with retry logic
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
    calculateRetryDelay,
    shouldRetry,
    type QueuedJob
} from './queue';

describe('calculateRetryDelay', () => {
    it('should calculate exponential backoff correctly', () => {
        expect(calculateRetryDelay(0)).toBe(1000);  // 2^0 * 1000 = 1s
        expect(calculateRetryDelay(1)).toBe(2000);  // 2^1 * 1000 = 2s
        expect(calculateRetryDelay(2)).toBe(4000);  // 2^2 * 1000 = 4s
        expect(calculateRetryDelay(3)).toBe(8000);  // 2^3 * 1000 = 8s
        expect(calculateRetryDelay(4)).toBe(16000); // 2^4 * 1000 = 16s
    });

    it('should respect maximum delay of 60s', () => {
        expect(calculateRetryDelay(10)).toBe(60000); // Would be 1024s but capped at 60s
        expect(calculateRetryDelay(20)).toBe(60000); // Capped
    });

    it('should use custom base delay', () => {
        expect(calculateRetryDelay(0, 500)).toBe(500);   // 2^0 * 500 = 500ms
        expect(calculateRetryDelay(1, 500)).toBe(1000);  // 2^1 * 500 = 1s
        expect(calculateRetryDelay(2, 500)).toBe(2000);  // 2^2 * 500 = 2s
    });
});

describe('shouldRetry', () => {
    function createJob(overrides: Partial<QueuedJob> = {}): QueuedJob {
        return {
            id: 'test-job-id',
            type: 'text_to_3d',
            payload: { prompt: 'test' },
            attempts: 0,
            maxAttempts: 3,
            createdAt: new Date().toISOString(),
            ...overrides,
        };
    }

    it('should return true for job with attempts remaining', () => {
        const job = createJob({ attempts: 1, maxAttempts: 3 });
        expect(shouldRetry(job)).toBe(true);
    });

    it('should return false when max attempts reached', () => {
        const job = createJob({ attempts: 3, maxAttempts: 3 });
        expect(shouldRetry(job)).toBe(false);
    });

    it('should return false when max attempts exceeded', () => {
        const job = createJob({ attempts: 5, maxAttempts: 3 });
        expect(shouldRetry(job)).toBe(false);
    });

    it('should return true when nextRetryAt is in the past', () => {
        const pastDate = new Date(Date.now() - 10000).toISOString();
        const job = createJob({
            attempts: 1,
            maxAttempts: 3,
            nextRetryAt: pastDate
        });
        expect(shouldRetry(job)).toBe(true);
    });

    it('should return false when nextRetryAt is in the future', () => {
        const futureDate = new Date(Date.now() + 10000).toISOString();
        const job = createJob({
            attempts: 1,
            maxAttempts: 3,
            nextRetryAt: futureDate
        });
        expect(shouldRetry(job)).toBe(false);
    });

    it('should return true when no nextRetryAt is set', () => {
        const job = createJob({ attempts: 1, maxAttempts: 3 });
        delete job.nextRetryAt;
        expect(shouldRetry(job)).toBe(true);
    });
});

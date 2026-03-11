/**
 * Tests for metrics.ts - Monitoring and metrics utilities
 */
import { describe, it, expect } from 'vitest';
import { formatBytes, formatDuration } from './metrics';

describe('formatBytes', () => {
    it('should format 0 bytes', () => {
        expect(formatBytes(0)).toBe('0 B');
    });

    it('should format bytes', () => {
        expect(formatBytes(500)).toBe('500 B');
        expect(formatBytes(1023)).toBe('1023 B');
    });

    it('should format kilobytes', () => {
        expect(formatBytes(1024)).toBe('1 KB');
        expect(formatBytes(2048)).toBe('2 KB');
        expect(formatBytes(1536)).toBe('1.5 KB');
    });

    it('should format megabytes', () => {
        expect(formatBytes(1048576)).toBe('1 MB');
        expect(formatBytes(5242880)).toBe('5 MB');
        expect(formatBytes(1572864)).toBe('1.5 MB');
    });

    it('should format gigabytes', () => {
        expect(formatBytes(1073741824)).toBe('1 GB');
        expect(formatBytes(2147483648)).toBe('2 GB');
    });
});

describe('formatDuration', () => {
    it('should format milliseconds', () => {
        expect(formatDuration(100)).toBe('100ms');
        expect(formatDuration(500)).toBe('500ms');
        expect(formatDuration(999)).toBe('999ms');
    });

    it('should format seconds', () => {
        expect(formatDuration(1000)).toBe('1.0s');
        expect(formatDuration(2500)).toBe('2.5s');
        expect(formatDuration(59000)).toBe('59.0s');
    });

    it('should format minutes', () => {
        expect(formatDuration(60000)).toBe('1.0m');
        expect(formatDuration(90000)).toBe('1.5m');
        expect(formatDuration(300000)).toBe('5.0m');
    });
});

import { describe, expect, it, vi } from 'vitest';
import { MAX_JPEG_OPTIMIZATION_ATTEMPTS, optimizeJpegSize } from './resize-optimizer';

function jpegWithBytes(byteSize: number): Blob {
	return new Blob([new Uint8Array(byteSize)], { type: 'image/jpeg' });
}

describe('JPG maximum-size optimization', () => {
	it.each([
		{ size: 99, met: true },
		{ size: 100, met: true },
		{ size: 101, met: false },
	])('compares actual encoded bytes at the boundary ($size bytes)', async ({ size, met }) => {
		const result = await optimizeJpegSize({
			dimensions: { width: 100, height: 100 },
			quality: 0.8,
			targetBytes: 100,
			maxAttempts: 1,
			encode: async () => jpegWithBytes(size),
		});

		expect(result.byteSize).toBe(size);
		expect(result.targetMet).toBe(met);
		expect(result.status).toBe(met ? 'target-met' : 'iteration-limit');
	});

	it('searches JPEG quality using the actual output size and keeps the best passing quality', async () => {
		const result = await optimizeJpegSize({
			dimensions: { width: 1_000, height: 1_000 },
			quality: 0.95,
			targetBytes: 100_000,
			encode: async ({ width, height }, quality) => jpegWithBytes(Math.round(width * height * quality * 0.16)),
		});

		expect(result.targetMet).toBe(true);
		expect(result.byteSize).toBeLessThanOrEqual(100_000);
		expect(result.quality).toBeGreaterThan(0.3);
		expect(result.quality).toBeLessThan(0.95);
		expect(result.scale).toBe(1);
		expect(result.attempts).toBeGreaterThan(2);
	});

	it('reduces dimensions progressively when minimum quality still exceeds the target', async () => {
		const result = await optimizeJpegSize({
			dimensions: { width: 1_000, height: 1_000 },
			quality: 0.9,
			targetBytes: 100_000,
			encode: async ({ width, height }, quality) => jpegWithBytes(Math.round(width * height * quality)),
		});

		expect(result.targetMet).toBe(true);
		expect(result.scale).toBe(0.55);
		expect(result.dimensions).toEqual({ width: 550, height: 550 });
		expect(result.byteSize).toBeLessThanOrEqual(100_000);
	});

	it('applies the per-image maximum independently so larger images spend more of their budget', async () => {
		const encode = async ({ width, height }: { width: number; height: number }, quality: number) => jpegWithBytes(Math.round(width * height * quality * 0.15));
		const small = await optimizeJpegSize({ dimensions: { width: 600, height: 400 }, quality: 0.9, targetBytes: 80_000, encode });
		const large = await optimizeJpegSize({ dimensions: { width: 1_600, height: 1_200 }, quality: 0.9, targetBytes: 80_000, encode });

		expect(small.targetMet).toBe(true);
		expect(large.targetMet).toBe(true);
		expect(small.byteSize).toBeLessThanOrEqual(80_000);
		expect(large.byteSize).toBeLessThanOrEqual(80_000);
		expect(large.scale).toBeLessThan(small.scale);
	});

	it('returns the smallest measured image and reports an impossible maximum honestly', async () => {
		const encode = vi.fn(async ({ width, height }: { width: number; height: number }, quality: number) => jpegWithBytes(Math.round(width * height * quality * 0.01)));
		const result = await optimizeJpegSize({
			dimensions: { width: 1_000, height: 800 },
			quality: 0.85,
			targetBytes: 10,
			encode,
		});

		expect(result.targetMet).toBe(false);
		expect(result.status).toBe('limit-unreachable');
		expect(result.scale).toBe(0.1);
		expect(result.quality).toBe(0.3);
		expect(result.byteSize).toBe(24);
		expect(result.attempts).toBeLessThanOrEqual(MAX_JPEG_OPTIMIZATION_ATTEMPTS);
		expect(encode).toHaveBeenCalledTimes(result.attempts);
	});

	it('uses one encode in no-limit mode and reports the selected dimensions and quality', async () => {
		const encode = vi.fn(async () => jpegWithBytes(12_345));
		const result = await optimizeJpegSize({
			dimensions: { width: 320, height: 240 },
			quality: 0.75,
			targetBytes: null,
			encode,
		});

		expect(encode).toHaveBeenCalledOnce();
		expect(encode).toHaveBeenCalledWith({ width: 320, height: 240 }, 0.75, undefined);
		expect(result).toMatchObject({
			byteSize: 12_345,
			targetByteSize: null,
			targetMet: null,
			quality: 0.75,
			dimensions: { width: 320, height: 240 },
			scale: 1,
			attempts: 1,
			status: 'no-limit',
		});
	});

	it('retains an original image when its measured size already satisfies the selected maximum', async () => {
		const original = jpegWithBytes(50_000);
		const encode = vi.fn(async () => jpegWithBytes(1));
		const result = await optimizeJpegSize({
			dimensions: { width: 4_200, height: 3_150 },
			quality: 0.85,
			targetBytes: 51_200,
			original: { blob: original, dimensions: { width: 8_000, height: 6_000 } },
			encode,
		});

		expect(encode).not.toHaveBeenCalled();
		expect(result).toMatchObject({
			blob: original,
			byteSize: 50_000,
			targetByteSize: 51_200,
			targetMet: true,
			quality: null,
			dimensions: { width: 8_000, height: 6_000 },
			attempts: 0,
			status: 'target-met',
		});
	});

	it('respects the bounded iteration limit and preserves the measured result metadata', async () => {
		const encode = vi.fn(async () => jpegWithBytes(500));
		const result = await optimizeJpegSize({
			dimensions: { width: 800, height: 600 },
			quality: 0.8,
			targetBytes: 100,
			maxAttempts: 1,
			encode,
		});

		expect(encode).toHaveBeenCalledOnce();
		expect(result).toMatchObject({
			byteSize: 500,
			targetByteSize: 100,
			targetMet: false,
			quality: 0.8,
			dimensions: { width: 800, height: 600 },
			scale: 1,
			attempts: 1,
			status: 'iteration-limit',
		});
	});
});

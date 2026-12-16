import { describe, expect, it } from 'vitest';
import { allocateImageBudgets, DIMENSION_LEVELS, getImageOutputMetrics, JPEG_QUALITY_MAX, optimizePdf } from './optimizer';

interface TestImage {
	pixelArea: number;
	id: string;
}

interface TestPdf {
	qualities: readonly number[];
	scale: number;
	maxLongSide: number;
	budgets: readonly number[] | null;
}

const oneImage: TestImage[] = [{ pixelArea: 1_000, id: 'one.jpg' }];

function builder(sizeFor: (request: { qualities: readonly number[]; scale: number; maxLongSide: number }) => number) {
	return async ({ qualities, scale, maxLongSide, perImageTargetBytes }: {
		qualities: readonly number[];
		scale: number;
		maxLongSide: number;
		perImageTargetBytes: readonly number[] | null;
	}): Promise<{ value: TestPdf; byteSize: number }> => ({
		value: { qualities, scale, maxLongSide, budgets: perImageTargetBytes },
		byteSize: sizeFor({ qualities, scale, maxLongSide }),
	});
}

describe('optimizePdf', () => {
	it('preserves eligible source JPEGs for the first full-resolution candidate', async () => {
		const requests: boolean[] = [];
		const result = await optimizePdf({
			images: oneImage,
			targetByteSize: 20_000,
			buildCandidate: async ({ preserveOriginal }) => {
				requests.push(preserveOriginal);
				return { value: preserveOriginal ? 'source' : 'recompressed', byteSize: 5_000, qualities: [null] };
			},
		});

		expect(requests).toEqual([true]);
		expect(result.value).toBe('source');
		expect(result.quality).toBeNull();
		expect(result.qualities).toEqual([null]);
		expect(result.iterations).toBe(1);
	});

	it('re-encodes after the original-quality PDF misses the selected maximum', async () => {
		const requests: boolean[] = [];
		const result = await optimizePdf({
			images: oneImage,
			targetByteSize: 4_000,
			buildCandidate: async ({ preserveOriginal }) => {
				requests.push(preserveOriginal);
				return { value: preserveOriginal ? 'source' : 'optimized', byteSize: preserveOriginal ? 5_000 : 3_000, qualities: [preserveOriginal ? null : 0.95] };
			},
		});

		expect(requests.slice(0, 2)).toEqual([true, false]);
		expect(result.value).toBe('optimized');
		expect(result.targetMet).toBe(true);
		expect(result.quality).toBe(0.95);
	});

	it('keeps maximum quality when the first candidate already meets the target', async () => {
		const result = await optimizePdf({
			images: oneImage,
			targetByteSize: 20_000,
			buildCandidate: builder(() => 5_000),
		});

		expect(result.targetMet).toBe(true);
		expect(result.status).toBe('target-met');
		expect(result.quality).toBe(JPEG_QUALITY_MAX);
		expect(result.scale).toBe(1);
		expect(result.iterations).toBe(1);
		expect(result.byteSize).toBe(5_000);
	});

	it('uses binary search to find the highest measured quality under the target', async () => {
		const result = await optimizePdf({
			images: oneImage,
			targetByteSize: 2_300,
			buildCandidate: builder(({ qualities }) => Math.round(1_000 + 2_000 * qualities[0])),
		});

		expect(result.targetMet).toBe(true);
		expect(result.quality).toBeGreaterThan(0.6);
		expect(result.quality).toBeLessThan(0.7);
		expect(result.byteSize).toBeLessThanOrEqual(2_300);
		expect(result.iterations).toBeGreaterThan(2);
	});

	it('reduces image scale when minimum quality at full scale is still too large', async () => {
		const result = await optimizePdf({
			images: oneImage,
			targetByteSize: 2_100,
			buildCandidate: builder(({ qualities, scale }) => Math.round(1_000 + 4_000 * scale * qualities[0])),
		});

		expect(result.targetMet).toBe(true);
		expect(result.maxLongSide).toBe(1_600);
		expect(result.byteSize).toBeLessThanOrEqual(2_100);
	});

	it('allocates the byte budget by image pixel area', () => {
		const budgets = allocateImageBudgets(10_000, [1, 3]);

		expect(budgets.reduce((sum, budget) => sum + budget, 0)).toBeCloseTo(10_000);
		expect(budgets[1]).toBeGreaterThan(budgets[0]);
		expect(budgets[1] / budgets[0]).toBeCloseTo(6988 / 3012, 1);
	});

	it('returns the smallest measured candidate and reports an impossible target', async () => {
		const result = await optimizePdf({
			images: oneImage,
			targetByteSize: 100,
			buildCandidate: builder(({ qualities, scale }) => Math.round(10_000 * qualities[0] * scale)),
		});

		expect(result.status).toBe('impossible-target');
		expect(result.targetMet).toBe(false);
		expect(result.maxLongSide).toBe(360);
		expect(result.quality).toBe(0.3);
		expect(result.byteSize).toBe(257);
	});

	it('builds a maximum-quality PDF once in no-limit mode', async () => {
		const qualities: number[] = [];
		const result = await optimizePdf({
			images: oneImage,
			targetByteSize: null,
			buildCandidate: async ({ qualities: candidateQualities, scale, maxLongSide, perImageTargetBytes }) => {
				qualities.push(...candidateQualities);
				return { value: { qualities: candidateQualities, scale, maxLongSide, budgets: perImageTargetBytes }, byteSize: 12_000 };
			},
		});

		expect(result.status).toBe('no-limit');
		expect(result.targetMet).toBe(true);
		expect(result.targetByteSize).toBeNull();
		expect(qualities).toEqual([JPEG_QUALITY_MAX]);
		expect(result.iterations).toBe(1);
	});

	it('reports the first capped candidate as a true scale of sources larger than the cap', async () => {
		const result = await optimizePdf({
			images: [{ pixelArea: 8_000 * 6_000, maxLongSide: 8_000 }],
			targetByteSize: null,
			buildCandidate: async ({ scale, maxLongSide }) => ({ value: { scale, maxLongSide }, byteSize: 20_000 }),
		});

		expect(result.value.maxLongSide).toBe(4_200);
		expect(result.scale).toBeCloseTo(4_200 / 8_000);
	});

	it('honors the iteration limit and reports the best candidate measured so far', async () => {
		const result = await optimizePdf({
			images: oneImage,
			targetByteSize: 1,
			maxIterations: 2,
			buildCandidate: builder(() => 10_000),
		});

		expect(result.status).toBe('iteration-limit');
		expect(result.targetMet).toBe(false);
		expect(result.iterations).toBe(2);
		expect(result.byteSize).toBe(10_000);
	});

	it('returns optimization metadata for the chosen candidate', async () => {
		const result = await optimizePdf({
			images: [{ pixelArea: 2_500, id: 'metadata.jpg' }],
			targetByteSize: 5_000,
			buildCandidate: builder(() => 4_000),
		});

		expect(result).toMatchObject({
			byteSize: 4_000,
			targetByteSize: 5_000,
			targetMet: true,
			quality: JPEG_QUALITY_MAX,
			scale: 1,
			maxLongSide: 4_200,
			status: 'target-met',
			iterations: 1,
		});
		expect(result.perImageTargetBytes).toHaveLength(1);
	});

	it('uses the requested absolute image dimensions before going smaller', async () => {
		const result = await optimizePdf({
			images: oneImage,
			targetByteSize: 1_571,
			buildCandidate: builder(({ qualities, maxLongSide }) => Math.round(1_000 + 2 * maxLongSide * qualities[0])),
		});

		expect(DIMENSION_LEVELS).toEqual([4_200, 1_600, 1_240, 1_000, 800, 640, 480, 360]);
		expect(result.maxLongSide).toBe(800);
		expect(result.byteSize).toBeGreaterThanOrEqual(1_480);
		expect(result.byteSize).toBeLessThanOrEqual(1_571);
		expect(result.targetMet).toBe(true);
	});

	it('does not rebuild identical dimensions for images already below the next cap', async () => {
		const dimensionsTried: number[] = [];
		await optimizePdf({
			images: [{ pixelArea: 1_024 * 1_536, maxLongSide: 1_536 }],
			targetByteSize: 100,
			buildCandidate: async ({ maxLongSide }) => {
				dimensionsTried.push(maxLongSide);
				return { value: maxLongSide, byteSize: 10_000 };
			},
		});

		expect(dimensionsTried).toEqual([1_536, 1_536, 1_240, 1_240, 1_000, 1_000, 800, 800, 640, 640, 480, 480, 360, 360]);
	});

	it('handles below, exactly-at, and above-target byte boundaries', async () => {
		const targetByteSize = 20_000;
		const cases = [
			{ byteSize: targetByteSize - 1, targetMet: true },
			{ byteSize: targetByteSize, targetMet: true },
			{ byteSize: targetByteSize + 1, targetMet: false },
		];

		for (const testCase of cases) {
			const result = await optimizePdf({
				images: oneImage,
				targetByteSize,
				buildCandidate: builder(() => testCase.byteSize),
			});

			expect(result.byteSize).toBe(testCase.byteSize);
			expect(result.targetMet).toBe(testCase.targetMet);
		}
	});

	it('uses image-area budgets for multiple images and measures their combined PDF', async () => {
		const images = [{ pixelArea: 1_000 }, { pixelArea: 3_000 }];
		const result = await optimizePdf({
			images,
			targetByteSize: 2_300,
			buildCandidate: async ({ images: currentImages, qualities, maxLongSide, perImageTargetBytes }) => ({
				value: {
					qualities,
					scale: maxLongSide / 4_200,
					maxLongSide,
					budgets: perImageTargetBytes,
				},
				byteSize: Math.round(1_000 + maxLongSide * qualities.reduce((sum, quality) => sum + quality, 0) / currentImages.length),
			}),
		});

		expect(result.targetMet).toBe(true);
		expect(result.value.qualities).toHaveLength(2);
		expect(result.value.budgets?.[1]).toBeGreaterThan(result.value.budgets?.[0] ?? 0);
		expect(result.byteSize).toBeLessThanOrEqual(2_300);
	});

	it('honors cancellation before starting candidate generation', async () => {
		const controller = new AbortController();
		controller.abort();
		const buildCandidate = builder(() => 1_000);

		await expect(optimizePdf({
			images: oneImage,
			targetByteSize: 2_000,
			signal: controller.signal,
			buildCandidate,
		})).rejects.toMatchObject({ name: 'AbortError' });
	});

	it('cancels after an in-flight candidate completes instead of reporting a result', async () => {
		const controller = new AbortController();
		let announceStart: () => void = () => undefined;
		let completeCandidate: () => void = () => undefined;
		const started = new Promise<void>((resolve) => { announceStart = resolve; });
		const conversion = optimizePdf({
			images: oneImage,
			targetByteSize: 2_000,
			signal: controller.signal,
			buildCandidate: async () => {
				announceStart();
				return new Promise<{ value: string; byteSize: number }>((resolve) => {
					completeCandidate = () => resolve({ value: 'candidate', byteSize: 1_000 });
				});
			},
		});

		await started;
		controller.abort();
		completeCandidate();
		await expect(conversion).rejects.toMatchObject({ name: 'AbortError' });
	});
});

describe('per-image output metrics', () => {
	it.each([
		{ sourceLongSide: 8_000, requestedLongSide: 4_200, outputLongSide: 4_200, scale: 4_200 / 8_000 },
		{ sourceLongSide: 2_000, requestedLongSide: 4_200, outputLongSide: 2_000, scale: 1 },
		{ sourceLongSide: 8_000, requestedLongSide: 1_600, outputLongSide: 1_600, scale: 1_600 / 8_000 },
	])('reports the actual scale for $sourceLongSide px input', ({ sourceLongSide, requestedLongSide, outputLongSide, scale }) => {
		expect(getImageOutputMetrics(sourceLongSide, requestedLongSide)).toEqual({ maxLongSide: outputLongSide, scale });
	});
});

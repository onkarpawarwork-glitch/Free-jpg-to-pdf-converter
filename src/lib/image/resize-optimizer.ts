import type { ImageDimensions } from './resize';

export const JPEG_QUALITY_MIN = 0.3;
export const JPEG_RESIZE_SCALES = [1, 0.85, 0.7, 0.55, 0.4, 0.25, 0.1] as const;
export const JPEG_QUALITY_SEARCH_STEPS = 4;
export const MAX_JPEG_OPTIMIZATION_ATTEMPTS = 16;

export type JpegOptimizationStatus = 'no-limit' | 'target-met' | 'limit-unreachable' | 'iteration-limit';

export interface JpegOptimizationProgress extends ImageDimensions {
	attempt: number;
	maximumAttempts: number;
	quality: number;
	byteSize: number;
}

export interface JpegOptimizationInput {
	dimensions: ImageDimensions;
	quality: number;
	targetBytes: number | null;
	original?: { blob: Blob; dimensions: ImageDimensions };
	encode: (dimensions: ImageDimensions, quality: number, signal?: AbortSignal) => Promise<Blob>;
	signal?: AbortSignal;
	maxAttempts?: number;
	onAttempt?: (progress: JpegOptimizationProgress) => void;
}

export interface JpegOptimizationResult {
	blob: Blob;
	byteSize: number;
	targetByteSize: number | null;
	targetMet: boolean | null;
	quality: number | null;
	dimensions: ImageDimensions;
	scale: number;
	attempts: number;
	status: JpegOptimizationStatus;
}

interface Candidate extends Omit<JpegOptimizationResult, 'quality'> {
	quality: number;
}

export async function optimizeJpegSize(input: JpegOptimizationInput): Promise<JpegOptimizationResult> {
	assertDimensions(input.dimensions);
	if (!Number.isFinite(input.quality) || input.quality < JPEG_QUALITY_MIN || input.quality > 0.95) {
		throw new RangeError('JPEG quality must be between 30% and 95%.');
	}
	if (input.targetBytes !== null && (!Number.isSafeInteger(input.targetBytes) || input.targetBytes < 1)) {
		throw new RangeError('The maximum JPG size must be a positive whole number of bytes.');
	}
	throwIfAborted(input.signal);
	if (input.targetBytes !== null && input.original && input.original.blob.size <= input.targetBytes) {
		assertDimensions(input.original.dimensions);
		return {
			blob: input.original.blob,
			byteSize: input.original.blob.size,
			targetByteSize: input.targetBytes,
			targetMet: true,
			quality: null,
			dimensions: input.original.dimensions,
			scale: 1,
			attempts: 0,
			status: 'target-met',
		};
	}

	const maximumAttempts = getAttemptLimit(input.maxAttempts);
	let attempts = 0;
	const searchState: { smallest: Candidate | null } = { smallest: null };
	const attempt = async (dimensions: ImageDimensions, quality: number, scale: number): Promise<Candidate> => {
		throwIfAborted(input.signal);
		const blob = await input.encode(dimensions, quality, input.signal);
		throwIfAborted(input.signal);
		attempts += 1;
		const byteSize = blob.size;
		const targetMet = input.targetBytes === null ? null : byteSize <= input.targetBytes;
		const candidate: Candidate = {
			blob,
			byteSize,
			targetByteSize: input.targetBytes,
			targetMet,
			quality,
			dimensions,
			scale,
			attempts,
			status: input.targetBytes === null ? 'no-limit' : targetMet ? 'target-met' : 'limit-unreachable',
		};
		if (!searchState.smallest || isSmaller(candidate, searchState.smallest)) searchState.smallest = candidate;
		input.onAttempt?.({ ...dimensions, attempt: attempts, maximumAttempts, quality, byteSize });
		return candidate;
	};

	if (input.targetBytes === null) {
		return attempt(input.dimensions, input.quality, 1);
	}

	let previousDimensions = '';
	for (const scale of JPEG_RESIZE_SCALES) {
		const dimensions = scaledDimensions(input.dimensions, scale);
		const dimensionKey = `${dimensions.width}x${dimensions.height}`;
		if (dimensionKey === previousDimensions) continue;
		previousDimensions = dimensionKey;
		if (attempts >= maximumAttempts) break;

		const bestQuality = await attempt(dimensions, input.quality, scale);
		if (bestQuality.targetMet) return { ...bestQuality, status: 'target-met' };
		if (input.quality <= JPEG_QUALITY_MIN || attempts >= maximumAttempts) continue;

		const lowestQuality = await attempt(dimensions, JPEG_QUALITY_MIN, scale);
		if (!lowestQuality.targetMet) continue;

		let passedQuality = JPEG_QUALITY_MIN;
		let failedQuality = input.quality;
		let bestPassing = lowestQuality;
		for (let step = 0; step < JPEG_QUALITY_SEARCH_STEPS && attempts < maximumAttempts; step += 1) {
			const quality = (passedQuality + failedQuality) / 2;
			const candidate = await attempt(dimensions, quality, scale);
			if (candidate.targetMet) {
				passedQuality = quality;
				if (quality > bestPassing.quality) bestPassing = candidate;
			} else failedQuality = quality;
		}
		return { ...bestPassing, attempts, status: 'target-met' };
	}

	const smallest = searchState.smallest;
	if (!smallest) throw new Error('JPEG optimization did not produce an output image.');
	const status = attempts >= maximumAttempts ? 'iteration-limit' : 'limit-unreachable';
	return { ...smallest, attempts, targetMet: false, status };
}

function scaledDimensions(dimensions: ImageDimensions, scale: number): ImageDimensions {
	return {
		width: Math.max(1, Math.round(dimensions.width * scale)),
		height: Math.max(1, Math.round(dimensions.height * scale)),
	};
}

function getAttemptLimit(maxAttempts: number | undefined): number {
	if (maxAttempts === undefined || !Number.isFinite(maxAttempts)) return MAX_JPEG_OPTIMIZATION_ATTEMPTS;
	return Math.max(1, Math.min(MAX_JPEG_OPTIMIZATION_ATTEMPTS, Math.floor(maxAttempts)));
}

function isSmaller(candidate: Candidate, current: Candidate): boolean {
	if (candidate.byteSize !== current.byteSize) return candidate.byteSize < current.byteSize;
	if (candidate.quality !== current.quality) return candidate.quality > current.quality;
	return candidate.dimensions.width * candidate.dimensions.height > current.dimensions.width * current.dimensions.height;
}

function assertDimensions(dimensions: ImageDimensions): void {
	if (!Number.isSafeInteger(dimensions.width) || dimensions.width < 1 || !Number.isSafeInteger(dimensions.height) || dimensions.height < 1) {
		throw new RangeError('Image dimensions must be positive whole numbers.');
	}
}

function throwIfAborted(signal?: AbortSignal): void {
	if (!signal?.aborted) return;
	if (signal.reason instanceof Error) throw signal.reason;
	const error = new Error('Image resizing was cancelled.');
	error.name = 'AbortError';
	throw error;
}

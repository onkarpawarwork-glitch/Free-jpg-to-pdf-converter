import type { OptimizationStatus } from './types';
import { JPEG_MAX_LONG_SIDE } from './types';

export const JPEG_QUALITY_MIN = 0.3;
export const JPEG_QUALITY_MAX = 0.95;
export const DIMENSION_LEVELS = [JPEG_MAX_LONG_SIDE, 1_600, 1_240, 1_000, 800, 640, 480, 360] as const;
export const SCALE_LEVELS = DIMENSION_LEVELS.map((dimension) => dimension / JPEG_MAX_LONG_SIDE);
export const DEFAULT_MAX_ITERATIONS = 32;
const PDF_OVERHEAD_RESERVE_BYTES = 1_024;
const QUALITY_SEARCH_STEPS = 7;

export interface ImageOutputMetrics {
	maxLongSide: number;
	scale: number;
}

export function getImageOutputMetrics(sourceLongSide: number, requestedLongSide: number): ImageOutputMetrics {
	if (!Number.isFinite(sourceLongSide) || sourceLongSide <= 0 || !Number.isFinite(requestedLongSide) || requestedLongSide <= 0) {
		throw new RangeError('Image dimensions must be positive.');
	}
	const maxLongSide = Math.max(1, Math.round(Math.min(sourceLongSide, JPEG_MAX_LONG_SIDE, requestedLongSide)));
	return { maxLongSide, scale: maxLongSide / sourceLongSide };
}

export interface OptimizationInput {
	pixelArea: number;
	maxLongSide?: number;
}

export interface CandidateRequest<TImage extends OptimizationInput> {
	images: readonly TImage[];
	qualities: readonly number[];
	scale: number;
	maxLongSide: number;
	preserveOriginal: boolean;
	perImageTargetBytes: readonly number[] | null;
}

export interface CandidateOutput<TValue> {
	value: TValue;
	byteSize: number;
	qualities?: readonly (number | null)[];
}

export type CandidateBuilder<TImage extends OptimizationInput, TValue> = (
	request: CandidateRequest<TImage>,
) => Promise<CandidateOutput<TValue>>;

export interface OptimizePdfOptions<TImage extends OptimizationInput, TValue = unknown> {
	images: readonly TImage[];
	targetByteSize: number | null;
	maxIterations?: number;
	signal?: AbortSignal;
	buildCandidate: CandidateBuilder<TImage, TValue>;
	onCandidate?: (candidate: {
		iteration: number;
		maximumIterations: number;
		quality: number;
		scale: number;
		maxLongSide: number;
		byteSize: number;
	}) => void;
}

export interface OptimizePdfResult<TValue> {
	value: TValue;
	byteSize: number;
	quality: number | null;
	scale: number;
	maxLongSide: number;
	qualities: readonly (number | null)[];
	perImageTargetBytes: readonly number[] | null;
	targetByteSize: number | null;
	targetMet: boolean;
	status: OptimizationStatus;
	iterations: number;
}

interface MeasuredCandidate<TValue> {
	value: TValue;
	byteSize: number;
	quality: number | null;
	scale: number;
	maxLongSide: number;
	qualities: readonly (number | null)[];
	perImageTargetBytes: readonly number[] | null;
}

export function allocateImageBudgets(targetByteSize: number, pixelAreas: readonly number[]): number[] {
	if (!pixelAreas.length) return [];
	if (!Number.isFinite(targetByteSize) || targetByteSize < 0) {
		throw new RangeError('The target byte size must be a non-negative finite number.');
	}
	const areas = pixelAreas.map((area) => {
		if (!Number.isFinite(area) || area <= 0) throw new RangeError('Every image must have a positive pixel area.');
		return area;
	});
	const totalArea = areas.reduce((sum, area) => sum + area, 0);
	const overhead = Math.min(PDF_OVERHEAD_RESERVE_BYTES, targetByteSize / areas.length);
	const distributableBytes = Math.max(0, targetByteSize - overhead * areas.length);
	return areas.map((area) => overhead + distributableBytes * (area / totalArea));
}

function clamp(value: number, minimum: number, maximum: number): number {
	return Math.max(minimum, Math.min(maximum, value));
}

function qualityScore(quality: number | null): number {
	return quality ?? 1;
}

function throwIfAborted(signal?: AbortSignal): void {
	if (!signal?.aborted) return;
	if (signal.reason instanceof Error) throw signal.reason;
	const error = new Error('PDF conversion was cancelled.');
	error.name = 'AbortError';
	throw error;
}

function qualitiesForBudget<TImage extends OptimizationInput>(
	images: readonly TImage[],
	baseQuality: number,
	budgets: readonly number[] | null,
): number[] {
	if (!budgets) return images.map(() => baseQuality);
	const usableBudget = budgets.map((budget) => Math.max(1, budget - PDF_OVERHEAD_RESERVE_BYTES));
	const totalUsableBudget = usableBudget.reduce((sum, budget) => sum + budget, 0);
	const totalArea = images.reduce((sum, image) => sum + image.pixelArea, 0);
	const averageBytesPerPixel = totalUsableBudget / totalArea;
	return images.map((image, index) => {
		const allocatedBytesPerPixel = usableBudget[index] / image.pixelArea;
		const adjustment = Math.sqrt(allocatedBytesPerPixel / averageBytesPerPixel);
		return clamp(baseQuality * adjustment, JPEG_QUALITY_MIN, JPEG_QUALITY_MAX);
	});
}

export async function optimizePdf<TImage extends OptimizationInput, TValue>(
	options: OptimizePdfOptions<TImage, TValue>,
): Promise<OptimizePdfResult<TValue>> {
	const { images, buildCandidate, targetByteSize, signal } = options;
	throwIfAborted(signal);
	if (!images.length) throw new RangeError('At least one image is required.');
	for (const image of images) {
		if (!Number.isFinite(image.pixelArea) || image.pixelArea <= 0) {
			throw new RangeError('Every image must have a positive pixel area.');
		}
		if (image.maxLongSide !== undefined && (!Number.isFinite(image.maxLongSide) || image.maxLongSide <= 0)) {
			throw new RangeError('Every image maximum dimension must be positive.');
		}
	}
	if (targetByteSize !== null && (!Number.isFinite(targetByteSize) || targetByteSize <= 0)) {
		throw new RangeError('The target byte size must be a positive finite number.');
	}

	const maximumIterations = Math.max(1, Math.floor(options.maxIterations ?? DEFAULT_MAX_ITERATIONS));
	const sourceLongSide = Math.max(...images.map((image) => image.maxLongSide ?? JPEG_MAX_LONG_SIDE));
	const dimensionLevels = DIMENSION_LEVELS
		.map((dimension) => Math.min(dimension, sourceLongSide))
		.filter((dimension, index, levels) => index === 0 || dimension < levels[index - 1]);
	let iterations = 0;
	let bestMeasured: MeasuredCandidate<TValue> | undefined;
	let smallestCandidate: MeasuredCandidate<TValue> | undefined;
	let foundDimensionThatFits = false;
	let completedDimensionChecks = true;
	let exhaustedIterationLimit = false;
	const perImageTargetBytes = targetByteSize === null
		? null
		: allocateImageBudgets(targetByteSize, images.map((image) => image.pixelArea));

	const measure = async (maxLongSide: number, quality: number, preserveOriginal = false): Promise<MeasuredCandidate<TValue> | undefined> => {
		if (iterations >= maximumIterations) return undefined;
		throwIfAborted(signal);
		const scale = maxLongSide / sourceLongSide;
		const qualities = qualitiesForBudget(images, quality, perImageTargetBytes);
		const output = await buildCandidate({ images, qualities, scale, maxLongSide, preserveOriginal, perImageTargetBytes });
		throwIfAborted(signal);
		iterations += 1;
		const candidate: MeasuredCandidate<TValue> = {
			value: output.value,
			byteSize: output.byteSize,
			quality: output.qualities === undefined
				? Math.min(...qualities)
				: output.qualities.filter((value): value is number => value !== null).reduce<number | null>((minimum, value) => minimum === null ? value : Math.min(minimum, value), null),
			scale,
			maxLongSide,
			qualities: output.qualities ?? qualities,
			perImageTargetBytes,
		};
		if (!Number.isFinite(candidate.byteSize) || candidate.byteSize < 0) {
			throw new RangeError('The PDF builder returned an invalid byte size.');
		}
		if (candidate.qualities.length !== images.length) {
			throw new RangeError('The PDF builder returned invalid image quality metadata.');
		}
		options.onCandidate?.({
			iteration: iterations,
			maximumIterations,
			quality: candidate.quality ?? Math.min(...qualities),
			scale,
			maxLongSide,
			byteSize: candidate.byteSize,
		});
		if (!smallestCandidate || candidate.byteSize < smallestCandidate.byteSize ||
			(candidate.byteSize === smallestCandidate.byteSize &&
				(candidate.maxLongSide > smallestCandidate.maxLongSide ||
			(candidate.maxLongSide === smallestCandidate.maxLongSide && qualityScore(candidate.quality) > qualityScore(smallestCandidate.quality))))) {
			smallestCandidate = candidate;
		}
		if (targetByteSize === null || candidate.byteSize <= targetByteSize) {
			if (!bestMeasured || candidate.maxLongSide > bestMeasured.maxLongSide ||
				(candidate.maxLongSide === bestMeasured.maxLongSide && qualityScore(candidate.quality) > qualityScore(bestMeasured.quality))) {
				bestMeasured = candidate;
			}
		}
		return candidate;
	};

	if (targetByteSize === null) {
		const candidate = await measure(dimensionLevels[0], JPEG_QUALITY_MAX, true);
		if (!candidate) throw new Error('The PDF candidate could not be generated.');
		return toResult(candidate, null, 'no-limit', iterations);
	}

	for (const maxLongSide of dimensionLevels) {
		const highQuality = await measure(maxLongSide, JPEG_QUALITY_MAX, iterations === 0);
		if (!highQuality) {
			completedDimensionChecks = false;
			break;
		}
		if (highQuality.byteSize <= targetByteSize) {
			foundDimensionThatFits = true;
			break;
		}

		const lowQuality = await measure(maxLongSide, JPEG_QUALITY_MIN);
		if (!lowQuality) {
			completedDimensionChecks = false;
			break;
		}
		if (lowQuality.byteSize <= targetByteSize) {
			foundDimensionThatFits = true;
			let low = JPEG_QUALITY_MIN;
			let high = JPEG_QUALITY_MAX;
			let qualitySteps = 0;
			for (; qualitySteps < QUALITY_SEARCH_STEPS && iterations < maximumIterations; qualitySteps += 1) {
				const midpoint = (low + high) / 2;
				const candidate = await measure(maxLongSide, midpoint);
				if (!candidate) break;
				if (candidate.byteSize <= targetByteSize) low = midpoint;
				else high = midpoint;
			}
			if (iterations >= maximumIterations && qualitySteps < QUALITY_SEARCH_STEPS) {
				exhaustedIterationLimit = true;
				completedDimensionChecks = false;
			}
			break;
		}
		if (iterations >= maximumIterations) {
			completedDimensionChecks = false;
			break;
		}
	}

	if (iterations >= maximumIterations && !foundDimensionThatFits) {
		completedDimensionChecks = false;
		exhaustedIterationLimit = true;
	}

	const winner = bestMeasured ?? smallestCandidate;
	if (!winner) throw new Error('The PDF candidate could not be generated.');
	const targetMet = winner.byteSize <= targetByteSize;
	const status: OptimizationStatus = targetMet
		? (exhaustedIterationLimit ? 'iteration-limit' : 'target-met')
		: (completedDimensionChecks ? 'impossible-target' : 'iteration-limit');
	return toResult(winner, targetByteSize, status, iterations);
}

function toResult<TValue>(
	candidate: MeasuredCandidate<TValue>,
	targetByteSize: number | null,
	status: OptimizationStatus,
	iterations: number,
): OptimizePdfResult<TValue> {
	return {
		value: candidate.value,
		byteSize: candidate.byteSize,
		quality: candidate.quality,
		scale: candidate.scale,
		maxLongSide: candidate.maxLongSide,
		qualities: candidate.qualities,
		perImageTargetBytes: candidate.perImageTargetBytes,
		targetByteSize,
		targetMet: targetByteSize === null || candidate.byteSize <= targetByteSize,
		status,
		iterations,
	};
}

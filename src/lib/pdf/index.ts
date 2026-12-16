import { encodeJpeg, preserveOriginalJpeg, readJpegMetadata, type JpegMetadata } from './image';
import { buildPdfDocuments, sumPdfBytes, type EncodedImage } from './pdf';
import { DEFAULT_MAX_ITERATIONS, getImageOutputMetrics, JPEG_QUALITY_MAX, optimizePdf } from './optimizer';
import { resolveTargetByteSize } from './target';
import type {
	ConversionProgressCallback,
	PdfConversionOptions,
	PdfConversionResult,
	PdfImageOptimization,
	PdfImageInput,
} from './types';

export type * from './types';
export { allocateImageBudgets, DEFAULT_MAX_ITERATIONS, DIMENSION_LEVELS, JPEG_QUALITY_MAX, JPEG_QUALITY_MIN, SCALE_LEVELS, optimizePdf } from './optimizer';
export { readJpegMetadata, encodeJpeg } from './image';
export { buildPdfDocuments, sumPdfBytes } from './pdf';
export { resolveTargetByteSize } from './target';

function validateOptions(options: PdfConversionOptions): void {
	if (!['a4', 'letter', 'fit'].includes(options.pageSize)) throw new TypeError('Unsupported page size.');
	if (!['auto', 'portrait', 'landscape'].includes(options.orientation)) throw new TypeError('Unsupported page orientation.');
	if (!['none', 'small', 'big'].includes(options.margin)) throw new TypeError('Unsupported page margin.');
	if (typeof options.mergeIntoOne !== 'boolean') throw new TypeError('mergeIntoOne must be a boolean.');
	resolveTargetByteSize(options);
}

export async function runConversion(
	images: readonly PdfImageInput[],
	options: PdfConversionOptions,
	progress?: ConversionProgressCallback,
	signal?: AbortSignal,
): Promise<PdfConversionResult> {
	throwIfAborted(signal);
	if (!images.length) throw new RangeError('Choose at least one JPG or JPEG image.');
	validateOptions(options);
	const targetByteSize = resolveTargetByteSize(options);
	const imageMetadata: JpegMetadata[] = [];
	for (let index = 0; index < images.length; index += 1) {
		throwIfAborted(signal);
		progress?.({ phase: 'reading', iteration: index + 1, maximumIterations: images.length });
		imageMetadata.push(await readJpegMetadata(images[index]));
	}
	const optimizationImages = images.map((image, index) => ({
		input: image,
		metadata: imageMetadata[index],
		pixelArea: imageMetadata[index].width * imageMetadata[index].height,
		maxLongSide: Math.max(imageMetadata[index].width, imageMetadata[index].height),
	}));

	const optimized = await optimizePdf({
		images: optimizationImages,
		targetByteSize,
		maxIterations: DEFAULT_MAX_ITERATIONS,
		signal,
		buildCandidate: async ({ images: candidates, qualities, scale, maxLongSide, preserveOriginal }) => {
			const encoded: EncodedImage[] = [];
			for (let index = 0; index < candidates.length; index += 1) {
				throwIfAborted(signal);
				const candidate = candidates[index];
				if (!candidate) continue;
				const preserved = preserveOriginal
					? await preserveOriginalJpeg(candidate.input, candidate.metadata)
					: null;
				encoded.push({
					fileName: candidate.input.fileName,
					image: preserved ?? await encodeJpeg(candidate.input, scale, qualities[index], candidate.metadata, maxLongSide),
				});
			}
			throwIfAborted(signal);
			const documents = await buildPdfDocuments(encoded, options, signal);
			return { value: documents, byteSize: sumPdfBytes(documents), qualities: encoded.map(({ image }) => image.quality) };
		},
		onCandidate: ({ iteration, maximumIterations, quality, scale, maxLongSide, byteSize }) => {
			progress?.({
				phase: 'optimizing',
				iteration,
				maximumIterations,
				jpegQuality: quality,
				imageScale: scale,
				imageLongSide: maxLongSide,
				candidateByteSize: byteSize,
				targetByteSize,
			});
		},
	});

	const documents = optimized.value;
	const finalByteSize = sumPdfBytes(documents);
	const imagesResult: PdfImageOptimization[] = optimizationImages.map(({ input, pixelArea, maxLongSide: sourceLongSide }, index) => {
		const { maxLongSide: outputLongSide, scale } = getImageOutputMetrics(sourceLongSide, optimized.maxLongSide);
		return {
			fileName: input.fileName,
			pixelArea,
			targetBytes: optimized.perImageTargetBytes?.[index] ?? null,
			quality: optimized.qualities[index],
			scale,
			maxLongSide: outputLongSide,
		};
	});
	const result: PdfConversionResult = {
		pdf: documents[0].pdf,
		documents,
		finalByteSize,
		finalSizeKB: finalByteSize / 1024,
		finalSizeMB: finalByteSize / (1024 * 1024),
		targetByteSize,
		targetMet: targetByteSize === null || finalByteSize <= targetByteSize,
		jpegQuality: optimized.quality,
		imageScale: optimized.scale,
		maxImageLongSide: optimized.maxLongSide,
		pageCount: images.length,
		optimizationStatus: optimized.status,
		iterations: optimized.iterations,
		images: imagesResult,
	};
	progress?.({ phase: 'complete', iteration: optimized.iterations, maximumIterations: DEFAULT_MAX_ITERATIONS, candidateByteSize: finalByteSize, targetByteSize });
	return result;
}

function throwIfAborted(signal?: AbortSignal): void {
	if (!signal?.aborted) return;
	if (signal.reason instanceof Error) throw signal.reason;
	const error = new Error('PDF conversion was cancelled.');
	error.name = 'AbortError';
	throw error;
}


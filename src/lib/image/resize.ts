import type { PdfImageInput } from '../pdf/types';

export const IMAGE_RESIZE_PRESETS = [1_920, 1_600, 1_240, 1_000, 800] as const;
export const IMAGE_RESIZE_MAX_EDGE = 4_200;

export type ImageResizePreset = (typeof IMAGE_RESIZE_PRESETS)[number];
export type ImageResizeMode = 'original' | 'preset' | 'custom';
export type ImageResizeAxis = 'width' | 'height';
export type ImageResizeTarget = '50kb' | '100kb' | '200kb' | 'custom' | 'none';

export interface ImageResizeSettings {
	mode: ImageResizeMode;
	presetMaxLongSide: ImageResizePreset;
	width: number;
	height: number;
	lockAspectRatio: boolean;
	quality: number;
	targetSize: ImageResizeTarget;
	customTargetBytes: number | null;
}

export interface ImageDimensions {
	width: number;
	height: number;
}

export interface ResizeImageSource {
	fileName: string;
	file: Blob;
	rotation: 0 | 90 | 180 | 270;
	resizedBlob?: Blob;
}

export interface ResizedJpeg extends ImageDimensions {
	blob: Blob;
}

export function getResizeTargetBytes(settings: Pick<ImageResizeSettings, 'targetSize' | 'customTargetBytes'>): number | null {
	if (settings.targetSize === '50kb') return 50 * 1024;
	if (settings.targetSize === '100kb') return 100 * 1024;
	if (settings.targetSize === '200kb') return 200 * 1024;
	if (settings.targetSize === 'custom') return settings.customTargetBytes;
	return null;
}

export function calculateResizeDimensions(
	original: ImageDimensions,
	settings: ImageResizeSettings,
): ImageDimensions {
	assertPositiveDimensions(original.width, original.height, 'Original image');
	if (settings.mode === 'original') return { ...original };
	if (settings.mode === 'preset') {
		if (!IMAGE_RESIZE_PRESETS.includes(settings.presetMaxLongSide)) throw new RangeError('Choose a supported maximum image dimension.');
		const sourceEdge = Math.max(original.width, original.height);
		const scale = Math.min(1, settings.presetMaxLongSide / sourceEdge);
		return {
			width: Math.max(1, Math.round(original.width * scale)),
			height: Math.max(1, Math.round(original.height * scale)),
		};
	}
	assertTargetDimensions(settings.width, settings.height);
	if (settings.lockAspectRatio) {
		const scale = Math.min(settings.width / original.width, settings.height / original.height);
		return {
			width: Math.max(1, Math.round(original.width * scale)),
			height: Math.max(1, Math.round(original.height * scale)),
		};
	}
	return { width: settings.width, height: settings.height };
}

export function capResizeDimensions(dimensions: ImageDimensions): ImageDimensions {
	assertPositiveDimensions(dimensions.width, dimensions.height, 'Image');
	const scale = Math.min(1, IMAGE_RESIZE_MAX_EDGE / Math.max(dimensions.width, dimensions.height));
	return {
		width: Math.max(1, Math.round(dimensions.width * scale)),
		height: Math.max(1, Math.round(dimensions.height * scale)),
	};
}

export function synchronizeResizeDimensions(
	current: ImageDimensions,
	axis: ImageResizeAxis,
	value: number,
	reference: ImageDimensions,
): ImageDimensions {
	assertPositiveDimensions(reference.width, reference.height, 'Reference image');
	if (!Number.isInteger(value) || value < 1) return current;
	const scale = Math.min(
		axis === 'width' ? value / reference.width : value / reference.height,
		IMAGE_RESIZE_MAX_EDGE / reference.width,
		IMAGE_RESIZE_MAX_EDGE / reference.height,
	);
	return {
		width: Math.max(1, Math.round(reference.width * scale)),
		height: Math.max(1, Math.round(reference.height * scale)),
	};
}

export function validateResizeSettings(settings: ImageResizeSettings): string | null {
	if (settings.mode === 'preset' && !IMAGE_RESIZE_PRESETS.includes(settings.presetMaxLongSide)) {
		return 'Choose a supported maximum image dimension.';
	}
	if (settings.mode === 'custom') {
		if (!Number.isInteger(settings.width) || settings.width < 1 || settings.width > IMAGE_RESIZE_MAX_EDGE) {
			return `Width must be between 1 and ${IMAGE_RESIZE_MAX_EDGE} pixels.`;
		}
		if (!Number.isInteger(settings.height) || settings.height < 1 || settings.height > IMAGE_RESIZE_MAX_EDGE) {
			return `Height must be between 1 and ${IMAGE_RESIZE_MAX_EDGE} pixels.`;
		}
	}
	if (!Number.isFinite(settings.quality) || settings.quality < 0.3 || settings.quality > 0.95) {
		return 'JPEG quality must be between 30% and 95%.';
	}
	if (!['50kb', '100kb', '200kb', 'custom', 'none'].includes(settings.targetSize)) return 'Choose a supported maximum JPG size.';
	if (settings.targetSize === 'custom' && (!Number.isSafeInteger(settings.customTargetBytes) || (settings.customTargetBytes ?? 0) < 1_024 || (settings.customTargetBytes ?? 0) > 100 * 1_024 * 1_024)) {
		return 'Custom JPG limits must be between 1 KB and 100 MB.';
	}
	return null;
}

export async function resizeJpeg(
	source: Blob,
	dimensions: ImageDimensions,
	quality: number,
	signal?: AbortSignal,
): Promise<ResizedJpeg> {
	assertTargetDimensions(dimensions.width, dimensions.height);
	if (!Number.isFinite(quality) || quality < 0.3 || quality > 0.95) throw new RangeError('JPEG quality must be between 30% and 95%.');
	throwIfAborted(signal);
	if (typeof createImageBitmap !== 'function') throw new Error('This browser cannot safely resize images.');

	const bitmap = await createImageBitmap(source, {
		imageOrientation: 'from-image',
		resizeWidth: dimensions.width,
		resizeHeight: dimensions.height,
		resizeQuality: 'high',
	});
	let canvas: HTMLCanvasElement | OffscreenCanvas | null = null;
	try {
		throwIfAborted(signal);
		if (typeof OffscreenCanvas !== 'undefined') canvas = new OffscreenCanvas(dimensions.width, dimensions.height);
		else if (typeof document !== 'undefined') {
			const element = document.createElement('canvas');
			element.width = dimensions.width;
			element.height = dimensions.height;
			canvas = element;
		} else throw new Error('Canvas encoding is not available in this browser.');

		const context = canvas.getContext('2d');
		if (!context) throw new Error('A 2D Canvas context could not be created.');
		context.drawImage(bitmap, 0, 0, dimensions.width, dimensions.height);
		const blob = await encodeCanvasJpeg(canvas, quality);
		throwIfAborted(signal);
		if (blob.type !== 'image/jpeg') throw new Error('The browser did not create a JPEG image.');
		return { blob, width: dimensions.width, height: dimensions.height };
	} finally {
		bitmap.close();
		if (canvas) {
			canvas.width = 0;
			canvas.height = 0;
		}
	}
}

export function createPdfImageInputs(images: readonly ResizeImageSource[]): PdfImageInput[] {
	return images.map((image) => ({
		fileName: image.fileName,
		data: image.resizedBlob ?? image.file,
		rotationDegrees: image.rotation,
	}));
}

function assertPositiveDimensions(width: number, height: number, label: string): void {
	if (!Number.isInteger(width) || width < 1 || !Number.isInteger(height) || height < 1) {
		throw new RangeError(`${label} dimensions must be positive whole numbers.`);
	}
}

function assertTargetDimensions(width: number, height: number): void {
	if (!Number.isInteger(width) || width < 1 || width > IMAGE_RESIZE_MAX_EDGE ||
		!Number.isInteger(height) || height < 1 || height > IMAGE_RESIZE_MAX_EDGE) {
		throw new RangeError(`Target image dimensions must be whole numbers from 1 to ${IMAGE_RESIZE_MAX_EDGE} pixels.`);
	}
}

function encodeCanvasJpeg(canvas: HTMLCanvasElement | OffscreenCanvas, quality: number): Promise<Blob> {
	if (typeof OffscreenCanvas !== 'undefined' && canvas instanceof OffscreenCanvas) {
		return canvas.convertToBlob({ type: 'image/jpeg', quality });
	}
	return new Promise((resolve, reject) => {
		(canvas as HTMLCanvasElement).toBlob((blob) => {
			if (blob) resolve(blob);
			else reject(new Error('The browser could not encode this image as JPEG.'));
		}, 'image/jpeg', quality);
	});
}

function throwIfAborted(signal?: AbortSignal): void {
	if (!signal?.aborted) return;
	if (signal.reason instanceof Error) throw signal.reason;
	const error = new Error('Image resizing was cancelled.');
	error.name = 'AbortError';
	throw error;
}

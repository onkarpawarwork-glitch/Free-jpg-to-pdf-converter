import type { PdfConversionOptions } from './types';

export const MIN_CUSTOM_PDF_BYTES = 1_024;
export const MAX_CUSTOM_PDF_BYTES = 100 * 1_024 * 1_024;

export interface CustomPdfTargetResult {
	bytes: number | null;
	error: string;
}

const TARGET_PRESETS: Record<Exclude<PdfConversionOptions['targetSize'], 'custom' | 'none'>, number> = {
	'200kb': 200 * 1_024,
	'500kb': 500 * 1_024,
	'1mb': 1_024 * 1_024,
	'2mb': 2 * 1_024 * 1_024,
};

export function resolveTargetByteSize(options: PdfConversionOptions): number | null {
	if (options.targetSize === 'none') return null;
	if (options.targetSize === 'custom') {
		if (!Number.isFinite(options.customTargetBytes) || !options.customTargetBytes || options.customTargetBytes <= 0) {
			throw new RangeError('A positive custom target byte size is required.');
		}
		return options.customTargetBytes;
	}
	return TARGET_PRESETS[options.targetSize];
}

export function parseCustomPdfTarget(value: string, unit: 'kb' | 'mb'): CustomPdfTargetResult {
	if (!value.trim()) return { bytes: null, error: 'Enter a custom target size.' };
	const numericValue = Number(value);
	if (!Number.isFinite(numericValue) || numericValue <= 0) {
		return { bytes: null, error: 'Enter a number greater than zero.' };
	}
	const multiplier = unit === 'kb' ? 1_024 : 1_024 * 1_024;
	const bytes = Math.round(numericValue * multiplier);
	if (!Number.isSafeInteger(bytes) || bytes > MAX_CUSTOM_PDF_BYTES) {
		return { bytes: null, error: 'Custom targets can be up to 100 MB.' };
	}
	if (bytes < MIN_CUSTOM_PDF_BYTES) {
		return { bytes: null, error: 'Custom targets must be at least 1 KB.' };
	}
	return { bytes, error: '' };
}

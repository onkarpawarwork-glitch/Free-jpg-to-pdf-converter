import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { runConversion } from './index';
import { MAX_CUSTOM_PDF_BYTES, MIN_CUSTOM_PDF_BYTES, parseCustomPdfTarget, resolveTargetByteSize } from './target';
import type { PdfConversionOptions } from './types';

const jpegFixture = Uint8Array.from(
	atob('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAF//8QAFhAAAwAAAAAAAAAAAAAAAAAAAAER/9oACAEBAAEFAqf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/AX//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/AX//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAY/Al//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/IT//2Q=='),
	(character) => character.charCodeAt(0),
);

const options: PdfConversionOptions = {
	pageSize: 'a4',
	orientation: 'auto',
	margin: 'small',
	mergeIntoOne: true,
	targetSize: '200kb',
};

describe('PDF conversion integration', () => {
	it('keeps source JPEGs unchanged when the measured PDF fits, and verifies actual output bytes', async () => {
		const images = [
			{ fileName: 'first.jpg', data: new Blob([jpegFixture], { type: 'image/jpeg' }) },
			{ fileName: 'second.jpg', data: new Blob([jpegFixture], { type: 'image/jpeg' }) },
		];
		const result = await runConversion(images, { ...options, targetSize: '500kb' });
		const [document] = result.documents;
		const parsedPdf = await PDFDocument.load(await document.pdf.arrayBuffer());

		expect(parsedPdf.getPageCount()).toBe(2);
		expect(document.pdf.size).toBe(result.finalByteSize);
		expect(result.finalByteSize).toBe(result.documents.reduce((sum, item) => sum + item.pdf.size, 0));
		expect(result.targetByteSize).toBe(500 * 1_024);
		expect(result.targetMet).toBe(true);
		expect(result.jpegQuality).toBeNull();
		expect(result.iterations).toBe(1);
	});
});

describe('resolveTargetByteSize', () => {
	it.each([
		['200kb', 200 * 1_024],
		['500kb', 500 * 1_024],
		['1mb', 1_024 * 1_024],
		['2mb', 2 * 1_024 * 1_024],
	] as const)('preserves the %s preset', (targetSize, expectedBytes) => {
		expect(resolveTargetByteSize({ ...options, targetSize })).toBe(expectedBytes);
	});

	it('resolves custom targets and no-limit mode', () => {
		expect(resolveTargetByteSize({ ...options, targetSize: 'custom', customTargetBytes: 768_000 })).toBe(768_000);
		expect(resolveTargetByteSize({ ...options, targetSize: 'none' })).toBeNull();
	});
});

describe('parseCustomPdfTarget', () => {
	it.each([
		['1', 'kb', 1_024],
		['0.5', 'mb', 512 * 1_024],
		['0.0009765625', 'mb', MIN_CUSTOM_PDF_BYTES],
		['102400', 'kb', MAX_CUSTOM_PDF_BYTES],
		['100', 'mb', MAX_CUSTOM_PDF_BYTES],
	] as const)('converts %s %s to an exact byte maximum', (value, unit, expectedBytes) => {
		expect(parseCustomPdfTarget(value, unit)).toEqual({ bytes: expectedBytes, error: '' });
	});

	it.each([
		['', 'kb'],
		['0', 'mb'],
		['0.0009', 'mb'],
		['100.01', 'mb'],
		['not-a-number', 'kb'],
	] as const)('rejects invalid custom target %s %s', (value, unit) => {
		expect(parseCustomPdfTarget(value, unit).bytes).toBeNull();
		expect(parseCustomPdfTarget(value, unit).error).not.toBe('');
	});
});

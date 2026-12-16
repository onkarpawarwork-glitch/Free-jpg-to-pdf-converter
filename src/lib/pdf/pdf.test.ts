import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { buildPdfDocuments, sumPdfBytes, type EncodedImage } from './pdf';
import type { PdfConversionOptions } from './types';

const jpegData = Uint8Array.from(
	atob('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAF//8QAFhAAAwAAAAAAAAAAAAAAAAAAAAER/9oACAEBAAEFAqf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/AX//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/AX//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAY/Al//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/IT//2Q=='),
	(character) => character.charCodeAt(0),
);

const pdfOptions: PdfConversionOptions = {
	pageSize: 'a4',
	orientation: 'auto',
	margin: 'none',
	mergeIntoOne: true,
	targetSize: 'none',
};

function image(fileName: string): EncodedImage {
	return { fileName, image: { bytes: jpegData, width: 1, height: 1, quality: null } };
}

describe('PDF builder', () => {
	it('creates a readable one-page PDF for a single JPEG', async () => {
		const [document] = await buildPdfDocuments([image('first.jpg')], pdfOptions);
		const opened = await PDFDocument.load(await document.pdf.arrayBuffer());

		expect(opened.getPageCount()).toBe(1);
		expect(document.byteSize).toBe(document.pdf.size);
		expect(sumPdfBytes([document])).toBe(document.pdf.size);
	});

	it('creates the expected page count for merged and separate multi-image PDFs', async () => {
		const images = [image('first.jpg'), image('second.jpeg'), image('third.jpg')];
		const [merged] = await buildPdfDocuments(images, pdfOptions);
		const mergedPdf = await PDFDocument.load(await merged.pdf.arrayBuffer());
		const separate = await buildPdfDocuments(images, { ...pdfOptions, mergeIntoOne: false });

		expect(mergedPdf.getPageCount()).toBe(3);
		expect(merged.byteSize).toBe(merged.pdf.size);
		expect(separate).toHaveLength(3);
		for (const document of separate) {
			const opened = await PDFDocument.load(await document.pdf.arrayBuffer());
			expect(opened.getPageCount()).toBe(1);
			expect(document.byteSize).toBe(document.pdf.size);
		}
	});

	it('stops PDF construction when the conversion has been cancelled', async () => {
		const controller = new AbortController();
		controller.abort();

		await expect(buildPdfDocuments([image('cancelled.jpg')], pdfOptions, controller.signal))
			.rejects.toMatchObject({ name: 'AbortError' });
	});
});

import { describe, expect, it } from 'vitest';
import { preserveOriginalJpeg, readJpegMetadata, type JpegMetadata } from './image';
import type { PdfImageInput } from './types';

const jpegData = Uint8Array.from(
	atob('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAF//8QAFhAAAwAAAAAAAAAAAAAAAAAAAAER/9oACAEBAAEFAqf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/AX//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/AX//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAY/Al//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/IT//2Q=='),
	(character) => character.charCodeAt(0),
);

const input: PdfImageInput = { fileName: 'sample.jpg', data: new Blob([jpegData], { type: 'image/jpeg' }) };
const metadata: JpegMetadata = { width: 1, height: 1, orientation: 1 };

describe('preserve original JPEG', () => {
	it('reuses unchanged source bytes when no orientation, rotation, or size transform is needed', async () => {
		const encoded = await preserveOriginalJpeg(input, metadata);

		expect(encoded).not.toBeNull();
		expect(encoded?.bytes).toEqual(jpegData);
		expect(encoded).toMatchObject({ width: 1, height: 1, quality: null });
	});

	it.each([
		{ metadata: { ...metadata, orientation: 6 }, rotationDegrees: 0 },
		{ metadata, rotationDegrees: 90 },
		{ metadata: { ...metadata, width: 5_000 }, rotationDegrees: 0 },
	])('requires re-encoding when image transforms are needed', async ({ metadata: candidateMetadata, rotationDegrees }) => {
		const candidate = { ...input, rotationDegrees: rotationDegrees as 0 | 90 | 180 | 270 };
		expect(await preserveOriginalJpeg(candidate, candidateMetadata)).toBeNull();
	});

	it('accepts JPEG MIME variants reported by browsers', async () => {
		await expect(readJpegMetadata({ ...input, data: new Blob([jpegData], { type: 'image/pjpeg' }) })).resolves.toMatchObject({ width: 1, height: 1, orientation: 1 });
		await expect(readJpegMetadata({ ...input, data: new Blob([jpegData], { type: 'image/jpg' }) })).resolves.toMatchObject({ width: 1, height: 1, orientation: 1 });
		await expect(readJpegMetadata({ ...input, data: new Blob([jpegData], { type: 'image/x-jpeg' }) })).resolves.toMatchObject({ width: 1, height: 1, orientation: 1 });
	});
});

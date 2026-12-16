import { describe, expect, it } from 'vitest';
import { formatPdfSize, measurePdfOutputBytes, optimizationOutcomeMessage, pdfTargetMet } from './reporting';

describe('PDF optimization reporting', () => {
	it('formats the measured size and says success only at or below the maximum', () => {
		expect(formatPdfSize(456 * 1_024)).toBe('456 KB');
		expect(optimizationOutcomeMessage({
			targetByteSize: 200 * 1_024,
			finalByteSize: 200 * 1_024,
			status: 'target-met',
		})).toBe('The requested maximum size was met.');
		expect(optimizationOutcomeMessage({
			targetByteSize: 200 * 1_024,
			finalByteSize: 200 * 1_024 + 1,
			status: 'impossible-target',
		})).toBe("Couldn't reach 200 KB. Smallest achieved size: 200.1 KB.");
	});

	it('does not describe a partial search result as the smallest achievable size', () => {
		expect(optimizationOutcomeMessage({
			targetByteSize: 500 * 1_024,
			finalByteSize: 520 * 1_024,
			status: 'iteration-limit',
		})).toBe("Couldn't reach 500 KB within the optimization limit. Best result found: 520 KB.");
	});

	it('measures generated PDF Blobs and checks the actual size against the selected maximum', () => {
		const documents = [{ pdf: new Blob([new Uint8Array(256_000)]) }, { pdf: new Blob([new Uint8Array(128_000)]) }];
		const actualByteSize = measurePdfOutputBytes(documents);

		expect(actualByteSize).toBe(384_000);
		expect(pdfTargetMet(actualByteSize, 384_000)).toBe(true);
		expect(pdfTargetMet(actualByteSize, 383_999)).toBe(false);
		expect(pdfTargetMet(actualByteSize, null)).toBeNull();
	});
});

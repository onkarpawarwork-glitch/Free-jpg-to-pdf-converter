import type { OptimizationStatus } from './types';

export function measurePdfOutputBytes(documents: readonly { pdf: Pick<Blob, 'size'> }[]): number {
	return documents.reduce((total, document) => total + document.pdf.size, 0);
}

export function pdfTargetMet(actualByteSize: number, targetByteSize: number | null): boolean | null {
	return targetByteSize === null ? null : actualByteSize <= targetByteSize;
}

export function formatPdfSize(bytes: number): string {
	if (bytes < 1_048_576) {
		const kilobytes = Math.ceil((bytes / 1_024) * 10) / 10;
		return `${Number.isInteger(kilobytes) ? kilobytes.toFixed(0) : kilobytes.toFixed(1)} KB`;
	}
	const megabytes = Math.ceil((bytes / 1_048_576) * 100) / 100;
	return `${megabytes.toFixed(2).replace(/\.?0+$/, '')} MB`;
}

export function optimizationOutcomeMessage(result: {
	targetByteSize: number | null;
	finalByteSize: number;
	status: OptimizationStatus;
}): string {
	if (result.targetByteSize === null) return 'Created at high quality with no target size.';
	if (result.finalByteSize <= result.targetByteSize) return 'The requested maximum size was met.';
	if (result.status === 'impossible-target') {
		return `Couldn't reach ${formatPdfSize(result.targetByteSize)}. Smallest achieved size: ${formatPdfSize(result.finalByteSize)}.`;
	}
	if (result.status === 'iteration-limit') {
		return `Couldn't reach ${formatPdfSize(result.targetByteSize)} within the optimization limit. Best result found: ${formatPdfSize(result.finalByteSize)}.`;
	}
	return `Couldn't reach ${formatPdfSize(result.targetByteSize)}. Actual PDF size: ${formatPdfSize(result.finalByteSize)}.`;
}

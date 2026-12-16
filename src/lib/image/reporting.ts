export interface JpegResizeMeasurement {
	outputByteSize: number;
	targetMet: boolean | null;
	reductionPercent: number | null;
}

export function measureJpegResize(
	originalByteSize: number,
	outputByteSize: number,
	targetByteSize: number | null | undefined,
): JpegResizeMeasurement {
	const hasTarget = targetByteSize !== null && targetByteSize !== undefined;
	const reduction = originalByteSize > 0 ? (1 - outputByteSize / originalByteSize) * 100 : 0;
	return {
		outputByteSize,
		targetMet: hasTarget ? outputByteSize <= targetByteSize : null,
		reductionPercent: reduction >= 0.1 ? Math.round(reduction * 10) / 10 : null,
	};
}

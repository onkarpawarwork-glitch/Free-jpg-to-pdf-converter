import { describe, expect, it } from 'vitest';
import { measureJpegResize } from './reporting';

describe('JPG resize reporting', () => {
	it('uses actual bytes to determine whether the maximum was met', () => {
		expect(measureJpegResize(400_000, 200_000, 200_000)).toEqual({
			outputByteSize: 200_000,
			targetMet: true,
			reductionPercent: 50,
		});
		expect(measureJpegResize(400_000, 200_001, 200_000).targetMet).toBe(false);
	});

	it('marks a missing target as not applicable and omits meaningless reductions', () => {
		expect(measureJpegResize(400_000, 400_000, null)).toEqual({
			outputByteSize: 400_000,
			targetMet: null,
			reductionPercent: null,
		});
		expect(measureJpegResize(400_000, 420_000, 500_000).reductionPercent).toBeNull();
		expect(measureJpegResize(500_000, 499_500, null).reductionPercent).toBe(0.1);
		expect(measureJpegResize(0, 0, 1_000).reductionPercent).toBeNull();
	});
});

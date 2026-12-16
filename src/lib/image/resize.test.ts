import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	capResizeDimensions,
	calculateResizeDimensions,
	createPdfImageInputs,
	getResizeTargetBytes,
	IMAGE_RESIZE_PRESETS,
	resizeJpeg,
	synchronizeResizeDimensions,
	validateResizeSettings,
	type ImageResizeSettings,
} from './resize';

class MockOffscreenCanvas {
	static latest: MockOffscreenCanvas | null = null;
	width: number;
	height: number;
	context = { drawImage: vi.fn() };
	convertToBlob = vi.fn(async () => new Blob(['encoded'], { type: 'image/jpeg' }));

	constructor(width: number, height: number) {
		this.width = width;
		this.height = height;
		MockOffscreenCanvas.latest = this;
	}

	getContext(): typeof this.context {
		return this.context;
	}
}

afterEach(() => {
	MockOffscreenCanvas.latest = null;
	vi.unstubAllGlobals();
});

const defaults: ImageResizeSettings = {
	mode: 'custom',
	presetMaxLongSide: 1_600,
	width: 800,
	height: 800,
	lockAspectRatio: true,
	quality: 0.85,
	targetSize: 'none',
	customTargetBytes: null,
};

describe('image resize sizing', () => {
	it('keeps the requested aspect ratio inside the chosen bounds for portrait, landscape, and square images', () => {
		expect(calculateResizeDimensions({ width: 1_000, height: 1_500 }, defaults)).toEqual({ width: 533, height: 800 });
		expect(calculateResizeDimensions({ width: 1_500, height: 1_000 }, defaults)).toEqual({ width: 800, height: 533 });
		expect(calculateResizeDimensions({ width: 1_000, height: 1_000 }, defaults)).toEqual({ width: 800, height: 800 });
	});

	it('synchronizes width and height according to the selected reference ratio', () => {
		expect(synchronizeResizeDimensions({ width: 800, height: 800 }, 'width', 600, { width: 2_000, height: 1_000 }))
			.toEqual({ width: 600, height: 300 });
		expect(synchronizeResizeDimensions({ width: 800, height: 800 }, 'height', 600, { width: 1_000, height: 2_000 }))
			.toEqual({ width: 300, height: 600 });
	});

	it('uses exact dimensions only when the user unlocks the aspect ratio', () => {
		expect(calculateResizeDimensions({ width: 1_000, height: 1_500 }, { ...defaults, lockAspectRatio: false }))
			.toEqual({ width: 800, height: 800 });
	});

	it('returns original dimensions and preset maximum long-side dimensions without upscaling', () => {
		expect(IMAGE_RESIZE_PRESETS).toEqual([1_920, 1_600, 1_240, 1_000, 800]);
		expect(calculateResizeDimensions({ width: 400, height: 600 }, { ...defaults, mode: 'original' }))
			.toEqual({ width: 400, height: 600 });
		expect(calculateResizeDimensions({ width: 4_000, height: 2_000 }, { ...defaults, mode: 'preset', presetMaxLongSide: 1_600 }))
			.toEqual({ width: 1_600, height: 800 });
		expect(calculateResizeDimensions({ width: 400, height: 600 }, { ...defaults, mode: 'preset', presetMaxLongSide: 1_600 }))
			.toEqual({ width: 400, height: 600 });
		expect(calculateResizeDimensions({ width: 8_000, height: 6_000 }, { ...defaults, mode: 'original' }))
			.toEqual({ width: 8_000, height: 6_000 });
	});

	it('validates custom dimensions, output area, and JPEG quality', () => {
		expect(validateResizeSettings(defaults)).toBeNull();
		expect(validateResizeSettings({ ...defaults, width: 0 })).toMatch(/Width/);
		expect(validateResizeSettings({ ...defaults, width: 4_200, height: 4_200, lockAspectRatio: false })).toBeNull();
		expect(validateResizeSettings({ ...defaults, width: 4_201, lockAspectRatio: false })).toMatch(/Width/);
		expect(validateResizeSettings({ ...defaults, quality: 0.2 })).toMatch(/quality/);
		expect(validateResizeSettings({ ...defaults, targetSize: 'custom', customTargetBytes: 512 })).toMatch(/between 1 KB/);
		expect(validateResizeSettings({ ...defaults, targetSize: 'custom', customTargetBytes: 1_024 })).toBeNull();
	});

	it('resolves the selected maximum and safely caps very large dimensions', () => {
		expect(getResizeTargetBytes({ ...defaults, targetSize: '50kb' })).toBe(51_200);
		expect(getResizeTargetBytes({ ...defaults, targetSize: '100kb' })).toBe(102_400);
		expect(getResizeTargetBytes({ ...defaults, targetSize: '200kb' })).toBe(204_800);
		expect(validateResizeSettings({ ...defaults, targetSize: '200kb' })).toBeNull();
		expect(getResizeTargetBytes({ ...defaults, targetSize: 'custom', customTargetBytes: 1_234 })).toBe(1_234);
		expect(getResizeTargetBytes({ ...defaults, targetSize: 'none' })).toBeNull();
		expect(capResizeDimensions({ width: 8_000, height: 6_000 })).toEqual({ width: 4_200, height: 3_150 });
		expect(capResizeDimensions({ width: 800, height: 600 })).toEqual({ width: 800, height: 600 });
	});
});

describe('PDF input integration', () => {
	it('uses resized blobs and preserves selected order and each image rotation', () => {
		const original = new Blob(['original'], { type: 'image/jpeg' });
		const resized = new Blob(['resized'], { type: 'image/jpeg' });
		const inputs = createPdfImageInputs([
			{ fileName: 'second.jpg', file: original, resizedBlob: resized, rotation: 90 },
			{ fileName: 'first.jpg', file: original, rotation: 270 },
		]);

		expect(inputs.map(({ fileName }) => fileName)).toEqual(['second.jpg', 'first.jpg']);
		expect(inputs[0].data).toBe(resized);
		expect(inputs[0].rotationDegrees).toBe(90);
		expect(inputs[1].data).toBe(original);
		expect(inputs[1].rotationDegrees).toBe(270);
	});
});

describe('JPEG resize browser adapter', () => {
	it('requests a bounded oriented bitmap and releases both bitmap and canvas resources', async () => {
		const bitmap = { close: vi.fn() } as unknown as ImageBitmap;
		const createBitmap = vi.fn(async () => bitmap);
		vi.stubGlobal('createImageBitmap', createBitmap);
		vi.stubGlobal('OffscreenCanvas', MockOffscreenCanvas);
		const source = new Blob(['input'], { type: 'image/jpeg' });

		const result = await resizeJpeg(source, { width: 1_920, height: 1_440 }, 0.85);

		expect(result).toMatchObject({ width: 1_920, height: 1_440 });
		expect(result.blob.type).toBe('image/jpeg');
		expect(createBitmap).toHaveBeenCalledWith(source, {
			imageOrientation: 'from-image', resizeWidth: 1_920, resizeHeight: 1_440, resizeQuality: 'high',
		});
		expect(bitmap.close).toHaveBeenCalledOnce();
		expect(MockOffscreenCanvas.latest).toMatchObject({ width: 0, height: 0 });
	});

	it('closes the decoded bitmap when cancellation arrives during image decoding', async () => {
		const controller = new AbortController();
		const bitmap = { close: vi.fn() } as unknown as ImageBitmap;
		vi.stubGlobal('createImageBitmap', vi.fn(async () => {
			controller.abort();
			return bitmap;
		}));
		vi.stubGlobal('OffscreenCanvas', MockOffscreenCanvas);

		await expect(resizeJpeg(new Blob(['input'], { type: 'image/jpeg' }), { width: 800, height: 600 }, 0.8, controller.signal))
			.rejects.toMatchObject({ name: 'AbortError' });
		expect(bitmap.close).toHaveBeenCalledOnce();
		expect(MockOffscreenCanvas.latest).toBeNull();
	});
});

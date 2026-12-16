/** @jsxImportSource preact */
import { useEffect, useRef, useState } from 'preact/hooks';
import { convertImages } from '../../lib/pdf/client';
import type { ConversionProgress, PdfConversionResult, PdfDocumentOutput } from '../../lib/pdf/types';
import { readJpegMetadata } from '../../lib/pdf/image';
import { MAX_CUSTOM_PDF_BYTES, MIN_CUSTOM_PDF_BYTES, parseCustomPdfTarget } from '../../lib/pdf/target';
import {
	capResizeDimensions,
	calculateResizeDimensions,
	createPdfImageInputs,
	getResizeTargetBytes,
	resizeJpeg,
	validateResizeSettings,
	type ImageResizeSettings,
} from '../../lib/image/resize';
import { MAX_JPEG_OPTIMIZATION_ATTEMPTS, optimizeJpegSize, type JpegOptimizationStatus } from '../../lib/image/resize-optimizer';
import { ConversionResult } from './ConversionResult';
import { ConverterOptions, type SettingsValue } from './ConverterOptions';
import { ImageQueue, type ImageItem } from './ImageQueue';
import { ImageResizer } from './ImageResizer';

const MAX_IMAGES = 20;
const MAX_FILE_BYTES = 30 * 1024 * 1024;
const MAX_TOTAL_BYTES = 150 * 1024 * 1024;

const INITIAL_SETTINGS: SettingsValue = {
	pageSize: 'a4',
	orientation: 'auto',
	margin: 'small',
	mergeIntoOne: true,
	targetSize: '500kb',
};

const INITIAL_RESIZE_SETTINGS: ImageResizeSettings = {
	mode: 'original',
	presetMaxLongSide: 1_920,
	width: 1_600,
	height: 1_200,
	lockAspectRatio: true,
	quality: 0.85,
	targetSize: 'none',
	customTargetBytes: null,
};

function readableSize(bytes: number): string {
	if (bytes <= 0) return '0 KB';
	return bytes < 1_048_576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1_048_576).toFixed(1)} MB`;
}

function friendlyError(error: unknown): string {
	const message = error instanceof Error ? error.message : '';
	if (/memory|allocation|too large|safely (?:downsize|resize)|canvas/i.test(message)) {
		return 'This image is too large for the available memory. Try a smaller image or convert fewer images at once.';
	}
	if (/JPEG|JPG|image|decode|read/i.test(message)) {
		return 'One of these files could not be read as a JPG or JPEG. Try opening and saving it as a JPEG, then add it again.';
	}
	return 'We could not create the PDF this time. Try fewer or smaller images, or choose a higher target size.';
}

export function ConverterIsland() {
	const [images, setImages] = useState<ImageItem[]>([]);
	const [selectedForResize, setSelectedForResize] = useState<Set<string>>(() => new Set());
	const [resizeSettings, setResizeSettings] = useState<ImageResizeSettings>(INITIAL_RESIZE_SETTINGS);
	const [settings, setSettings] = useState<SettingsValue>(INITIAL_SETTINGS);
	const [customValue, setCustomValue] = useState('500');
	const [customUnit, setCustomUnit] = useState<'kb' | 'mb'>('kb');
	const [isInspecting, setIsInspecting] = useState(false);
	const [isConverting, setIsConverting] = useState(false);
	const [isResizing, setIsResizing] = useState(false);
	const [resizeProgress, setResizeProgress] = useState<{ completed: number; total: number; attempt: number; maximumAttempts: number } | null>(null);
	const [error, setError] = useState('');
	const [status, setStatus] = useState('');
	const [progress, setProgress] = useState<ConversionProgress | null>(null);
	const [result, setResult] = useState<PdfConversionResult | null>(null);
	const fileInput = useRef<HTMLInputElement>(null);
	const imagesRef = useRef<ImageItem[]>([]);
	const mounted = useRef(true);
	const conversionController = useRef<AbortController | null>(null);
	const resizeController = useRef<AbortController | null>(null);
	const downloadUrls = useRef<Set<string>>(new Set());
	const downloadTimers = useRef<Set<number>>(new Set());
	const custom = parseCustomPdfTarget(customValue, customUnit);
	const totalBytes = images.reduce((sum, image) => sum + image.file.size, 0);
	const busy = isInspecting || isConverting || isResizing;
	const resizedCount = images.filter((image) => Boolean(image.resizedBlob)).length;
	const selectedCount = images.reduce((count, image) => count + (selectedForResize.has(image.id) ? 1 : 0), 0);
	const selectedReference = images.find((image) => selectedForResize.has(image.id)) ?? images[0] ?? { width: 1_600, height: 1_200 };

	const replaceImages = (next: ImageItem[]) => {
		imagesRef.current = next;
		setImages(next);
	};

	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			conversionController.current?.abort();
			resizeController.current?.abort();
			for (const image of imagesRef.current) revokeImageUrls(image);
			for (const url of downloadUrls.current) URL.revokeObjectURL(url);
			for (const timer of downloadTimers.current) window.clearTimeout(timer);
		};
	}, []);

	const openPicker = () => fileInput.current?.click();
	const addMoreImages = () => {
		if (images.length >= MAX_IMAGES) {
			setError(`You can add up to ${MAX_IMAGES} images at a time.`);
			return;
		}
		openPicker();
	};

	const handleFiles = async (files: readonly File[]) => {
		if (!files.length || busy) return;
		setError('');
		setStatus('Checking your images…');
		setIsInspecting(true);
		const accepted: ImageItem[] = [];
		const messages: string[] = [];
		let availableCount = Math.max(0, MAX_IMAGES - images.length);
		let availableBytes = Math.max(0, MAX_TOTAL_BYTES - totalBytes);
		for (const file of files) {
			if (availableCount <= 0) {
				messages.push(`You can add up to ${MAX_IMAGES} images at a time.`);
				break;
			}
			const mimeType = (file.type ?? '').trim().toLowerCase().split(';', 1)[0];
			if (!/\.jpe?g$/i.test(file.name) || (mimeType && !['image/jpeg', 'image/jpg', 'image/pjpeg', 'image/x-jpeg'].includes(mimeType))) {
				messages.push(`${file.name}: choose a JPG or JPEG image.`);
				continue;
			}
			if (file.size > MAX_FILE_BYTES) {
				messages.push(`${file.name}: files must be 30 MB or smaller.`);
				continue;
			}
			if (file.size > availableBytes) {
				messages.push(`${file.name}: the combined image limit is 150 MB.`);
				continue;
			}
			const url = URL.createObjectURL(file);
			try {
				const metadata = await readJpegMetadata({ fileName: file.name, data: file });
				accepted.push({
					id: crypto.randomUUID(),
					file,
					url,
					width: metadata.width,
					height: metadata.height,
					rotation: 0,
				});
				availableCount -= 1;
				availableBytes -= file.size;
			} catch {
				URL.revokeObjectURL(url);
				messages.push(`${file.name}: this file could not be opened as a JPEG.`);
			}
		}
		if (!mounted.current) {
			for (const image of accepted) URL.revokeObjectURL(image.url);
			return;
		}
		if (accepted.length) {
			replaceImages([...images, ...accepted]);
			setResult(null);
		}
		setError(messages.join(' '));
		setStatus(accepted.length ? `${accepted.length} ${accepted.length === 1 ? 'image is' : 'images are'} ready.` : '');
		setIsInspecting(false);
	};

	const onInputChange = (event: Event) => {
		const input = event.currentTarget as HTMLInputElement;
		if (input.files) void handleFiles(Array.from(input.files));
		input.value = '';
	};

	const removeImage = (id: string) => {
		const removed = images.find((image) => image.id === id);
		if (removed) revokeImageUrls(removed);
		replaceImages(images.filter((image) => image.id !== id));
		setSelectedForResize((current) => new Set([...current].filter((selectedId) => selectedId !== id)));
		setResult(null);
		setError('');
		setStatus(removed ? `${removed.file.name} removed. ${images.length - 1} ${images.length - 1 === 1 ? 'image' : 'images'} remaining.` : '');
	};

	const reorderImages = (sourceId: string, targetId: string) => {
		if (sourceId === targetId) return;
		const next = [...images];
		const from = next.findIndex((image) => image.id === sourceId);
		const to = next.findIndex((image) => image.id === targetId);
		if (from < 0 || to < 0) return;
		const [moved] = next.splice(from, 1);
		next.splice(to, 0, moved);
		replaceImages(next);
		setResult(null);
		setStatus(`${moved?.file.name ?? 'Image'} moved to position ${to + 1} of ${images.length}.`);
	};

	const shiftImage = (id: string, direction: -1 | 1) => {
		const from = images.findIndex((image) => image.id === id);
		const to = from + direction;
		if (from < 0 || to < 0 || to >= images.length) return;
		const next = [...images];
		[next[from], next[to]] = [next[to], next[from]];
		replaceImages(next);
		setResult(null);
		setStatus(`${next[to]?.file.name ?? 'Image'} moved to position ${to + 1} of ${images.length}.`);
	};

	const rotateImage = (id: string, direction: -1 | 1) => {
		replaceImages(images.map((image) => image.id === id
			? { ...image, rotation: ((image.rotation + direction * 90 + 360) % 360) as ImageItem['rotation'] }
			: image));
		setResult(null);
		const rotated = images.find((image) => image.id === id);
		if (rotated) setStatus(`${rotated.file.name} rotated ${direction < 0 ? 'left' : 'right'}.`);
	};

	const selectForResize = (id: string, selected: boolean) => {
		setSelectedForResize((current) => {
			const next = new Set(current);
			if (selected) next.add(id);
			else next.delete(id);
			return next;
		});
	};

	const clearResizedVersions = () => {
		for (const image of images) if (image.resizedUrl) URL.revokeObjectURL(image.resizedUrl);
		replaceImages(images.map(({ id, file, url, width, height, rotation }) => ({ id, file, url, width, height, rotation })));
		setResult(null);
	};

	const updateResizeSettings = (next: ImageResizeSettings) => {
		setResizeSettings(next);
		if (next.mode === 'original' && getResizeTargetBytes(next) === null && resizedCount > 0) clearResizedVersions();
	};

	const resizeImages = async (targetIds: ReadonlySet<string>) => {
		const targetBytes = getResizeTargetBytes(resizeSettings);
		if (resizeSettings.mode === 'original' && targetBytes === null) {
			clearResizedVersions();
			return;
		}
		const settingsError = validateResizeSettings(resizeSettings);
		if (settingsError) {
			setError(settingsError);
			return;
		}
		const targets = images.filter((image) => targetIds.has(image.id));
		if (!targets.length) {
			setError('Select at least one image to resize.');
			return;
		}
		setError('');
		setResult(null);
		setIsResizing(true);
		setResizeProgress({ completed: 0, total: targets.length, attempt: 0, maximumAttempts: MAX_JPEG_OPTIMIZATION_ATTEMPTS });
		setStatus('Resizing images in your browser…');
		const controller = new AbortController();
		resizeController.current = controller;
		const created: Array<{
			id: string;
			blob: Blob;
			url: string;
			width: number;
			height: number;
			quality: number | null;
			optimizationStatus: JpegOptimizationStatus;
			targetBytes: number | null;
			targetMet: boolean | null;
		}> = [];
		try {
			for (let index = 0; index < targets.length; index += 1) {
				const image = targets[index];
				if (!image) continue;
				const dimensions = capResizeDimensions(calculateResizeDimensions({ width: image.width, height: image.height }, resizeSettings));
				const optimized = await optimizeJpegSize({
					dimensions,
					quality: resizeSettings.quality,
					targetBytes,
					original: resizeSettings.mode === 'original'
						? { blob: image.file, dimensions: { width: image.width, height: image.height } }
						: undefined,
					signal: controller.signal,
					encode: async (candidateDimensions, quality, signal) => (await resizeJpeg(image.file, candidateDimensions, quality, signal)).blob,
					onAttempt: (candidate) => {
						if (!mounted.current) return;
						setResizeProgress({ completed: index, total: targets.length, attempt: candidate.attempt, maximumAttempts: candidate.maximumAttempts });
						setStatus(`Optimizing image ${index + 1} of ${targets.length}; measured attempt ${candidate.attempt} of ${candidate.maximumAttempts}.`);
					},
				});
				created.push({
					id: image.id,
					blob: optimized.blob,
					url: URL.createObjectURL(optimized.blob),
					width: optimized.dimensions.width,
					height: optimized.dimensions.height,
					quality: optimized.quality,
					optimizationStatus: optimized.status,
					targetBytes: optimized.targetByteSize,
					targetMet: optimized.targetMet,
				});
				if (mounted.current) {
					setResizeProgress({ completed: index + 1, total: targets.length, attempt: 0, maximumAttempts: MAX_JPEG_OPTIMIZATION_ATTEMPTS });
					setStatus(`Finished image ${index + 1} of ${targets.length}.`);
				}
			}
			if (!mounted.current) {
				for (const item of created) URL.revokeObjectURL(item.url);
				return;
			}
			const byId = new Map(created.map((item) => [item.id, item]));
			for (const image of images) if (byId.has(image.id) && image.resizedUrl) URL.revokeObjectURL(image.resizedUrl);
			replaceImages(images.map((image) => {
				const resized = byId.get(image.id);
				return resized ? {
					...image,
					resizedBlob: resized.blob,
					resizedUrl: resized.url,
					resizedWidth: resized.width,
					resizedHeight: resized.height,
					resizeTargetBytes: resized.targetBytes,
					resizeTargetMet: resized.targetMet,
					resizeQuality: resized.quality,
					resizeOptimizationStatus: resized.optimizationStatus,
				} : image;
			}));
			const unreachableCount = created.filter((item) => item.targetBytes !== null && item.blob.size > item.targetBytes).length;
			setStatus(unreachableCount
				? `${created.length} images were added to the PDF queue. ${unreachableCount} could not meet the JPG limit; the smallest achieved sizes are shown with each image.`
				: `${created.length} ${created.length === 1 ? 'image was' : 'images were'} resized and added to the PDF queue.`);
		} catch (resizeError) {
			for (const item of created) URL.revokeObjectURL(item.url);
			if (!mounted.current) return;
			if (resizeError instanceof Error && resizeError.name === 'AbortError') setStatus('Image resizing cancelled.');
			else {
				setError(friendlyError(resizeError));
				setStatus('');
			}
		} finally {
			if (resizeController.current === controller) resizeController.current = null;
			if (mounted.current) {
				setResizeProgress(null);
				setIsResizing(false);
			}
		}
	};

	const onDropFiles = (event: DragEvent) => {
		event.preventDefault();
		if (event.dataTransfer?.files.length) void handleFiles(Array.from(event.dataTransfer.files));
	};

	const onPasteFiles = (event: ClipboardEvent) => {
		const imageItems = Array.from(event.clipboardData?.items ?? []).filter((item) => item.kind === 'file' && item.type.toLowerCase().startsWith('image/'));
		if (!imageItems.length) return;
		event.preventDefault();
		const jpegFiles = imageItems
			.filter((item) => item.type.toLowerCase() === 'image/jpeg')
			.map((item, index) => item.getAsFile())
			.filter((file): file is File => file !== null)
			.map((file, index) => new File([file], /\.jpe?g$/i.test(file.name) ? file.name : `pasted-image-${Date.now()}-${index + 1}.jpg`, { type: 'image/jpeg', lastModified: file.lastModified }));
		if (!jpegFiles.length) {
			setError('This converter accepts pasted JPG or JPEG images. Choose a JPG or JPEG file if the copied image uses another format.');
			return;
		}
		void handleFiles(jpegFiles);
	};

	const startConversion = async () => {
		setError('');
		if (!images.length) {
			setError('Add at least one JPG or JPEG image first.');
			return;
		}
		if (settings.targetSize === 'custom' && custom.error) {
			setError(custom.error);
			return;
		}
		setIsConverting(true);
		const controller = new AbortController();
		conversionController.current = controller;
		setProgress({ phase: 'reading', iteration: 0, maximumIterations: images.length });
		setStatus('Preparing your images for conversion…');
		setResult(null);
		try {
			const conversionOptions = {
				...settings,
				customTargetBytes: settings.targetSize === 'custom' ? custom.bytes ?? undefined : undefined,
				outputName: 'jpg-to-pdf.pdf',
			};
			const conversionImages = createPdfImageInputs(images.map((image) => ({
				fileName: image.file.name,
				file: image.file,
				resizedBlob: image.resizedBlob,
				rotation: image.rotation,
			})));
			const converted = await convertImages(conversionImages, conversionOptions, (nextProgress) => {
				if (!mounted.current) return;
				setProgress(nextProgress);
				setStatus(nextProgress.phase === 'optimizing'
					? `Optimizing your PDF · pass ${nextProgress.iteration} of ${nextProgress.maximumIterations}${nextProgress.imageLongSide ? ` · ${nextProgress.imageLongSide} px max` : ''}`
					: nextProgress.phase === 'reading' ? `Preparing image ${nextProgress.iteration} of ${images.length}` : 'Your PDF is ready.');
			}, controller.signal);
			if (!mounted.current) return;
			setResult(converted);
			setStatus('');
		} catch (conversionError) {
			if (!mounted.current) return;
			if (conversionError instanceof Error && conversionError.name === 'AbortError') {
				setStatus('Conversion cancelled.');
			} else {
				setError(friendlyError(conversionError));
				setStatus('');
			}
		} finally {
			if (conversionController.current === controller) conversionController.current = null;
			if (mounted.current) {
				setProgress(null);
				setIsConverting(false);
			}
		}
	};

	const cancelConversion = () => conversionController.current?.abort();

	const downloadDocument = (document: PdfDocumentOutput) => {
		downloadBlob(document.pdf, document.fileName || 'jpg-to-pdf.pdf');
	};

	const downloadResizedImage = (image: ImageItem) => {
		if (!image.resizedBlob) return;
		const fileName = image.file.name.replace(/\.jpe?g$/i, '') || 'image';
		downloadBlob(image.resizedBlob, `${fileName}-resized.jpg`);
	};

	const downloadBlob = (blob: Blob, fileName: string) => {
		let url: string | null = null;
		let link: HTMLAnchorElement | null = null;
		try {
			url = URL.createObjectURL(blob);
			downloadUrls.current.add(url);
			link = window.document.createElement('a');
			link.href = url;
			link.download = fileName;
			link.style.display = 'none';
			window.document.body.append(link);
			link.click();
			setError('');
			setStatus(`Download requested: ${fileName}`);
			const downloadUrl = url;
			const timer = window.setTimeout(() => {
				URL.revokeObjectURL(downloadUrl);
				downloadUrls.current.delete(downloadUrl);
				downloadTimers.current.delete(timer);
			}, 60_000);
			downloadTimers.current.add(timer);
		} catch {
			if (url) {
				URL.revokeObjectURL(url);
				downloadUrls.current.delete(url);
			}
			setStatus('');
			setError(`We could not start the download of ${fileName}. Please try again.`);
		} finally {
			link?.remove();
		}
	};

	const startOver = () => {
		resizeController.current?.abort();
		for (const image of images) revokeImageUrls(image);
		replaceImages([]);
		setSelectedForResize(new Set());
		setResizeSettings(INITIAL_RESIZE_SETTINGS);
		setSettings(INITIAL_SETTINGS);
		setCustomValue('500');
		setCustomUnit('kb');
		setError('');
		setStatus('');
		setProgress(null);
		setResizeProgress(null);
		setResult(null);
		if (fileInput.current) fileInput.current.value = '';
	};

	const updateSetting = <K extends keyof SettingsValue>(key: K, value: SettingsValue[K]) => {
		setSettings((current) => ({ ...current, [key]: value }));
		setResult(null);
	};

	const customInvalid = settings.targetSize === 'custom' && Boolean(custom.error);
	const convertDisabled = busy || images.length === 0 || customInvalid;
	return (
		<section class="surface-panel overflow-hidden" aria-label="JPG to PDF converter" aria-busy={isConverting || isResizing}>
			<div class="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-4 py-4 sm:px-6">
				<div class="flex items-center gap-3">
					<span class="grid size-10 place-items-center rounded-lg border border-hairline bg-surface-2 text-ink-muted" aria-hidden="true">
						<svg class="size-5" viewBox="0 0 20 20" fill="none"><rect x="2.5" y="3" width="15" height="14" rx="2" stroke="currentColor" stroke-width="1.4"/><circle cx="7" cy="7.5" r="1.5" stroke="currentColor" stroke-width="1.4"/><path d="m3.5 14 4-4 2.5 2 2-1.5 4.5 4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
					</span>
					<div><h2 class="text-sm font-semibold tracking-[-.01em]">Image to PDF</h2><p class="mt-0.5 text-xs text-ink-subtle">Private, on-device conversion</p></div>
				</div>
				<div class="flex items-center gap-2 rounded-lg border border-hairline bg-surface-2 px-3 py-2 text-xs text-ink-muted">
					<span class="size-1.5 rounded-full bg-success" aria-hidden="true"></span>
					<span>{images.length}/{MAX_IMAGES} images · {readableSize(totalBytes)} total</span>
				</div>
			</div>

			<div class="p-4 sm:p-6">
				<fieldset class="mb-5 rounded-xl border border-hairline bg-surface-2 p-3 sm:p-4">
					<legend class="px-1 text-xs font-semibold text-ink">Choose a maximum PDF size</legend>
					<p class="mb-3 text-[11px] leading-5 text-ink-subtle">A maximum to aim for, not an exact output size. The finished PDF is measured after conversion.</p>
					<div class="grid grid-cols-3 gap-2 sm:grid-cols-6">
						{([
							['200kb', '200 KB'], ['500kb', '500 KB'], ['1mb', '1 MB'], ['2mb', '2 MB'], ['custom', 'Custom'], ['none', 'No limit'],
						] as const).map(([target, label]) => (
							<label key={target} class={`flex min-h-10 cursor-pointer items-center justify-center rounded-lg border px-2 text-xs font-medium transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary ${settings.targetSize === target ? 'border-primary bg-surface-1 text-ink' : 'border-hairline bg-surface-1 text-ink-muted hover:border-hairline-strong'}`}>
								<input class="sr-only" type="radio" name="pdf-target-size" value={target} checked={settings.targetSize === target} onChange={() => updateSetting('targetSize', target)} disabled={busy} />
								{label}
							</label>
						))}
					</div>
					{settings.targetSize === 'custom' && <div class="mt-3 flex flex-wrap items-end gap-2">
						<label for="custom-target" class="w-full text-xs font-medium text-ink-muted">Custom maximum file size</label>
						<input id="custom-target" class="field-control focus-ring h-10 min-w-0 flex-1 rounded-lg px-3 text-sm sm:max-w-48" type="number" inputMode="decimal" min={MIN_CUSTOM_PDF_BYTES / (customUnit === 'kb' ? 1_024 : 1_024 * 1_024)} max={MAX_CUSTOM_PDF_BYTES / (customUnit === 'kb' ? 1_024 : 1_024 * 1_024)} step="any" value={customValue} onInput={(event) => setCustomValue(event.currentTarget.value)} aria-invalid={Boolean(custom.error)} aria-describedby={custom.error ? 'custom-target-error' : 'custom-target-hint'} disabled={busy} />
						<select class="field-control focus-ring h-10 rounded-lg px-3 text-sm" aria-label="Custom size unit" value={customUnit} onChange={(event) => setCustomUnit(event.currentTarget.value as 'kb' | 'mb')} disabled={busy}>
							<option value="kb">KB</option><option value="mb">MB</option>
						</select>
						{custom.error && <p id="custom-target-error" class="w-full text-xs text-danger" role="alert">{custom.error}</p>}
						<p id="custom-target-hint" class="w-full text-[11px] leading-5 text-ink-subtle">Enter a maximum from 1 KB to 100 MB.</p>
					</div>}
					<p class="mt-2 text-[11px] text-ink-subtle" aria-live="polite">Selected: <span class="font-medium text-ink-muted">{settings.targetSize === 'custom' ? (custom.bytes ? `Custom maximum · ${readableSize(custom.bytes)}` : 'Enter a custom maximum') : settings.targetSize === 'none' ? 'No size limit' : `${settings.targetSize === '200kb' ? '200 KB' : settings.targetSize === '500kb' ? '500 KB' : settings.targetSize === '1mb' ? '1 MB' : '2 MB'} maximum`}</span></p>
				</fieldset>

				<div class="mb-4 flex items-start gap-3">
					<span class="grid size-7 shrink-0 place-items-center rounded-full border border-hairline bg-surface-2 text-xs font-semibold text-ink-muted" aria-hidden="true">1</span>
					<div>
						<h3 id="upload-heading" class="text-sm font-semibold text-ink">Upload JPG images</h3>
						<p class="mt-1 text-xs text-ink-subtle">Choose one or more JPG or JPEG files from your device.</p>
					</div>
				</div>
				<input ref={fileInput} class="sr-only" id="jpg-file-input" type="file" accept="image/jpeg,.jpg,.jpeg" multiple onChange={onInputChange} disabled={busy || images.length >= MAX_IMAGES} tabIndex={-1} aria-describedby="upload-help privacy-note" />
				<button
					type="button"
					class="group grid min-h-[168px] w-full place-items-center rounded-xl border border-dashed border-hairline-strong bg-upload-surface px-4 py-6 text-center transition-[border-color,background-color,transform] hover:border-primary hover:bg-upload-hover active:scale-[.998] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-[184px]"
					onClick={openPicker}
					onPaste={onPasteFiles}
					onDragOver={(event) => { event.preventDefault(); event.currentTarget.classList.add('border-primary', 'bg-upload-hover'); }}
					onDragLeave={(event) => event.currentTarget.classList.remove('border-primary', 'bg-upload-hover')}
					onDrop={(event) => { event.currentTarget.classList.remove('border-primary', 'bg-upload-hover'); onDropFiles(event); }}
					disabled={busy || images.length >= MAX_IMAGES}
				>
					<span>
						<span class="mx-auto mb-3 grid size-11 place-items-center rounded-xl border border-hairline-strong bg-surface-2 text-ink-muted transition group-hover:border-primary/50 group-hover:text-primary" aria-hidden="true">
							<svg class="size-5" viewBox="0 0 20 20" fill="none"><path d="M10 13V4m0 0L6.5 7.5M10 4l3.5 3.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.5 12.5v2.2a.8.8 0 0 0 .8.8h9.4a.8.8 0 0 0 .8-.8v-2.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
						</span>
						<span class="block text-sm font-medium text-ink">{isInspecting ? 'Checking your images…' : images.length ? 'Add more JPG images' : 'Choose JPG images or drop them here'}</span>
						<span id="upload-help" class="mt-1.5 block text-xs text-ink-subtle">or <span class="text-ink-muted underline decoration-hairline-strong underline-offset-4">select files from your device</span></span>
						<span class="mt-3 block text-[11px] text-ink-subtle">JPG or JPEG · Up to {MAX_IMAGES} images · 30 MB per image · 150 MB total</span>
						<span class="mt-1 block text-[11px] text-ink-subtle">Focus this area and press Ctrl+V or ⌘V to paste a copied JPG.</span>
					</span>
				</button>
				<p id="privacy-note" class="mt-3 flex items-center justify-center gap-2 text-xs text-ink-subtle"><svg class="size-4 shrink-0 text-ink-muted" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 2.5 4 5v4.3c0 3.8 2.6 6.6 6 8.2 3.4-1.6 6-4.4 6-8.2V5l-6-2.5Z" stroke="currentColor" stroke-width="1.4"/><path d="m7.5 9.8 1.7 1.7 3.5-3.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>Your files never leave your device.</p>

				{error && <p class="mt-4 rounded-lg border border-danger-border bg-danger-surface px-3 py-2.5 text-xs leading-5 text-danger" role="alert">{error}</p>}
				{status && <p class={busy ? 'mt-4 rounded-lg border border-hairline bg-surface-2 px-3 py-2.5 text-xs leading-5 text-ink-muted' : 'sr-only'} role="status" aria-live="polite">{status}</p>}

				{images.length > 0 && (
					<ImageQueue
						images={images}
						busy={busy}
						selectedForResize={selectedForResize}
						onAdd={addMoreImages}
						onDownloadResized={downloadResizedImage}
							onSelectForResize={selectForResize}
						onRemove={removeImage}
						onMove={reorderImages}
						onShift={shiftImage}
						onRotate={rotateImage}
					/>
				)}

				{images.length > 0 && <ImageResizer
					settings={resizeSettings}
					imagesCount={images.length}
					selectedCount={selectedCount}
									selectedReference={{ width: selectedReference.width, height: selectedReference.height }}
					resizedCount={resizedCount}
					busy={busy}
					isResizing={isResizing}
					progress={resizeProgress}
					onSettingsChange={updateResizeSettings}
					onApplySelected={() => void resizeImages(selectedForResize)}
					onApplyAll={() => void resizeImages(new Set(images.map((image) => image.id)))}
					onRestoreOriginals={() => { clearResizedVersions(); setStatus('Original images restored.'); }}
					onCancel={() => resizeController.current?.abort()}
				/>}

				{images.length > 0 && <ConverterOptions
					value={settings}
					busy={busy}
					onChange={updateSetting}
				/>}

				{images.length > 0 && <div class="mt-5 flex flex-col gap-3 border-t border-hairline pt-5 sm:flex-row sm:items-center sm:justify-between">
					<div class="flex items-start gap-3">
						<span class="grid size-7 shrink-0 place-items-center rounded-full border border-hairline bg-surface-2 text-xs font-semibold text-ink-muted" aria-hidden="true">5</span>
						<div><p class="text-sm font-medium text-ink">Convert and review</p><p class="mt-1 flex items-center gap-2 text-xs leading-5 text-ink-subtle"><svg class="size-4 shrink-0 text-ink-muted" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.4"/><path d="M10 6.5v3.7l2.4 1.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>Target size is a maximum; the actual PDF size is checked after conversion.</p></div>
					</div>
					<div class="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
						<button type="button" class="btn-primary focus-ring min-h-12 w-full text-sm sm:w-auto sm:min-w-[190px]" onClick={() => void startConversion()} disabled={convertDisabled}>
							{isConverting ? <><svg class="size-4 animate-spin" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7" stroke="currentColor" stroke-opacity=".3" stroke-width="2"/><path d="M17 10a7 7 0 0 0-7-7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>Creating PDF…</> : 'Convert to PDF'}
						</button>
						{isConverting && <button type="button" class="btn-secondary focus-ring min-h-12 w-full sm:w-auto" onClick={cancelConversion}>Cancel</button>}
					</div>
				</div>}
				{images.length > 0 && customInvalid && <p class="mt-2 text-right text-[11px] text-danger">Fix the custom target size to continue.</p>}

				{isConverting && progress && (
					<div class="mt-4 rounded-xl border border-hairline bg-surface-2 p-4">
						<div class="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs" role="status" aria-live="polite">
							<p class="font-medium text-ink">{progress.phase === 'reading' ? 'Preparing your images' : 'Optimizing your PDF'}</p>
							<p class="text-ink-subtle">{progress.phase === 'optimizing' ? `Candidate ${progress.iteration} of up to ${progress.maximumIterations}${progress.candidateByteSize === undefined ? '' : ` · tested ${readableSize(progress.candidateByteSize)}`}` : `Image ${progress.iteration} of ${images.length}`}</p>
						</div>
						<div class="h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden="true">
							<div class="h-full w-1/3 rounded-full bg-primary animate-pulse"></div>
						</div>
						<p class="mt-2 text-[11px] leading-5 text-ink-subtle">Your images are processed privately in this browser. Please keep this tab open.</p>
					</div>
				)}

				{result && !isConverting && <ConversionResult result={result} onDownload={downloadDocument} onStartOver={startOver} />}
			</div>
		</section>
	);
}

function revokeImageUrls(image: ImageItem): void {
	URL.revokeObjectURL(image.url);
	if (image.resizedUrl) URL.revokeObjectURL(image.resizedUrl);
}

export default ConverterIsland;

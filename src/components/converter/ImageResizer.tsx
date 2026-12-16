/** @jsxImportSource preact */
import type { ImageDimensions, ImageResizeSettings } from '../../lib/image/resize';
import { getResizeTargetBytes, IMAGE_RESIZE_MAX_EDGE, IMAGE_RESIZE_PRESETS, synchronizeResizeDimensions, validateResizeSettings } from '../../lib/image/resize';

interface Props {
	settings: ImageResizeSettings;
	imagesCount: number;
	selectedCount: number;
	selectedReference: ImageDimensions;
	resizedCount: number;
	busy: boolean;
	isResizing: boolean;
	progress: { completed: number; total: number; attempt: number; maximumAttempts: number } | null;
	onSettingsChange: (settings: ImageResizeSettings) => void;
	onApplySelected: () => void;
	onApplyAll: () => void;
	onRestoreOriginals: () => void;
	onCancel: () => void;
}

const selectClasses = 'field-control focus-ring mt-2 h-11 w-full rounded-lg px-3 text-sm';
const dimensionClasses = 'field-control focus-ring mt-2 h-11 min-w-0 w-full rounded-lg px-3 text-sm';

export function ImageResizer({
	settings,
	imagesCount,
	selectedCount,
	selectedReference,
	resizedCount,
	busy,
	isResizing,
	progress,
	onSettingsChange,
	onApplySelected,
	onApplyAll,
	onRestoreOriginals,
	onCancel,
}: Props) {
	const settingsError = validateResizeSettings(settings);
	const targetBytes = getResizeTargetBytes(settings);
	const hasResizeWork = settings.mode !== 'original' || targetBytes !== null;
	const setDimension = (axis: 'width' | 'height', rawValue: string) => {
		const value = Number(rawValue);
		if (!rawValue.trim() || !Number.isFinite(value) || value < 1) {
			onSettingsChange({ ...settings, [axis]: 0 });
			return;
		}
		if (!settings.lockAspectRatio) {
			onSettingsChange({ ...settings, [axis]: Math.round(value) });
			return;
		}
		onSettingsChange({ ...settings, ...synchronizeResizeDimensions(settings, axis, Math.round(value), selectedReference) });
	};

	const setAspectLock = (locked: boolean) => {
		if (locked) {
			onSettingsChange({ ...settings, lockAspectRatio: true, ...synchronizeResizeDimensions(settings, 'width', Math.max(1, settings.width), selectedReference) });
		} else onSettingsChange({ ...settings, lockAspectRatio: false });
	};

	return (
		<section class="mt-6 overflow-hidden rounded-xl border border-hairline bg-surface-1" aria-labelledby="resize-heading" aria-busy={isResizing}>
			<details class="group">
				<summary class="focus-ring flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-surface-2 sm:p-5">
					<div class="min-w-0">
						<h3 id="resize-heading" class="text-sm font-semibold text-ink">Resize JPG images <span class="font-normal text-ink-subtle">(optional)</span></h3>
						<p class="mt-1 text-xs leading-5 text-ink-subtle">Adjust dimensions or reduce JPG size before creating the PDF.</p>
					</div>
					<div class="flex shrink-0 items-center gap-2">
						<span class="rounded-full border border-hairline bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-ink-muted">{resizedCount > 0 ? `${resizedCount} resized` : 'Original size'}</span>
						<svg class="size-4 text-ink-subtle transition-transform group-open:rotate-180" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m5 7.5 5 5 5-5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
					</div>
				</summary>
				<div class="border-t border-hairline p-4 sm:p-5">
					<p class="mb-4 max-w-2xl text-xs leading-5 text-ink-subtle">Choose dimensions and an optional maximum JPG size. The final PDF size limit is handled separately below.</p>

			<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
				<label class="block text-xs font-medium text-ink-muted">Resize dimensions
					<select class={selectClasses} value={settings.mode} onChange={(event) => onSettingsChange({ ...settings, mode: event.currentTarget.value as ImageResizeSettings['mode'] })} disabled={busy}>
						<option value="original">Original size</option><option value="preset">Maximum long side</option><option value="custom">Custom dimensions</option>
					</select>
				</label>

				<label class="block text-xs font-medium text-ink-muted">Maximum JPG size per image
					<select class={selectClasses} value={settings.targetSize} onChange={(event) => onSettingsChange({ ...settings, targetSize: event.currentTarget.value as ImageResizeSettings['targetSize'] })} disabled={busy}>
						<option value="50kb">50 KB</option><option value="100kb">100 KB</option><option value="200kb">200 KB</option><option value="custom">Custom maximum</option><option value="none">No size limit</option>
					</select>
				</label>

				{settings.targetSize === 'custom' && <label class="block text-xs font-medium text-ink-muted">Custom maximum (KB)
					<input class={dimensionClasses} type="number" inputMode="decimal" min="1" max="102400" step="0.001" value={settings.customTargetBytes === null ? '' : Number((settings.customTargetBytes / 1024).toFixed(3))} onInput={(event) => {
						const rawValue = event.currentTarget.value;
						const value = Number(rawValue);
						onSettingsChange({ ...settings, customTargetBytes: rawValue.trim() && Number.isFinite(value) && value > 0 ? Math.round(value * 1024) : null });
					}} disabled={busy} aria-label="Custom maximum JPG size in kilobytes" />
				</label>}

				{settings.mode === 'preset' && (
					<label class="block text-xs font-medium text-ink-muted">Maximum long side
						<select class={selectClasses} value={settings.presetMaxLongSide} onChange={(event) => onSettingsChange({ ...settings, presetMaxLongSide: Number(event.currentTarget.value) as ImageResizeSettings['presetMaxLongSide'] })} disabled={busy}>
							{IMAGE_RESIZE_PRESETS.map((preset) => <option key={preset} value={preset}>{preset.toLocaleString()} px</option>)}
						</select>
					</label>
				)}

				{settings.mode === 'custom' && <>
					<label class="block text-xs font-medium text-ink-muted">Width (px)
						<input class={dimensionClasses} type="number" inputMode="numeric" min="1" max={IMAGE_RESIZE_MAX_EDGE} step="1" value={settings.width || ''} onInput={(event) => setDimension('width', event.currentTarget.value)} disabled={busy} aria-label="Resized image width in pixels" />
					</label>
					<label class="block text-xs font-medium text-ink-muted">Height (px)
						<input class={dimensionClasses} type="number" inputMode="numeric" min="1" max={IMAGE_RESIZE_MAX_EDGE} step="1" value={settings.height || ''} onInput={(event) => setDimension('height', event.currentTarget.value)} disabled={busy} aria-label="Resized image height in pixels" />
					</label>
					<label class="flex min-h-11 cursor-pointer items-center gap-2 self-end rounded-lg border border-hairline bg-surface-2 px-3 py-2 text-xs font-medium text-ink-muted sm:col-span-2 lg:col-span-1">
						<input class="size-4 accent-primary" type="checkbox" checked={settings.lockAspectRatio} onChange={(event) => setAspectLock(event.currentTarget.checked)} disabled={busy} />
						<span>Keep proportions</span>
					</label>
				</>}

				{hasResizeWork && <label class="block text-xs font-medium text-ink-muted sm:col-span-2 lg:col-span-2">JPEG maximum quality <span class="ml-1 font-normal text-ink-subtle">{Math.round(settings.quality * 100)}%</span>
					<input class="mt-3 block h-5 w-full accent-primary" type="range" min="0.3" max="0.95" step="0.05" value={settings.quality} onInput={(event) => onSettingsChange({ ...settings, quality: Number(event.currentTarget.value) })} disabled={busy} aria-label="JPEG output quality" aria-valuetext={`${Math.round(settings.quality * 100)} percent`} />
				</label>}
			</div>

			{settings.mode === 'custom' && <p class="mt-2 text-[11px] leading-5 text-ink-subtle">
				{settings.lockAspectRatio
					? 'Width and height stay linked. Each selected image keeps its own proportions within these dimensions.'
					: 'Unlocked dimensions stretch each selected image to the exact width and height.'}
			</p>}
			<p class="mt-2 text-[11px] leading-5 text-ink-subtle">Pixel dimensions and file size are different. The JPG limit applies to each output image and is measured after encoding; the PDF optimizer separately handles the final PDF size.</p>
			{settings.mode === 'original' && targetBytes === null && <p class="mt-2 text-[11px] leading-5 text-ink-subtle">Use the original image dimensions. Any previously resized preview will be restored to its original file.</p>}
			{resizedCount > 0 && hasResizeWork && <p class="mt-2 text-[11px] leading-5 text-ink-subtle">Current resized previews remain active in the PDF until you apply these settings or restore the originals.</p>}
			{settingsError && <p class="mt-3 text-xs text-danger" role="alert">{settingsError}</p>}

			<div class="mt-4 flex flex-col gap-2 border-t border-hairline pt-4 sm:flex-row sm:flex-wrap sm:items-center">
				<button type="button" class="btn-primary focus-ring min-h-11 w-full sm:w-auto" onClick={onApplySelected} disabled={busy || !hasResizeWork || selectedCount === 0 || Boolean(settingsError)}>
					Resize selected{selectedCount ? ` (${selectedCount})` : ''}
				</button>
				<button type="button" class="btn-secondary focus-ring min-h-11 w-full sm:w-auto" onClick={onApplyAll} disabled={busy || !hasResizeWork || imagesCount === 0 || Boolean(settingsError)}>
					Resize all images
				</button>
				<button type="button" class="btn-secondary focus-ring min-h-11 w-full sm:w-auto" onClick={onRestoreOriginals} disabled={busy || resizedCount === 0}>
					Restore originals
				</button>
				{isResizing && <button type="button" class="btn-secondary focus-ring min-h-11 w-full sm:ml-auto sm:w-auto" onClick={onCancel}>Cancel resize</button>}
			</div>
			<p class="mt-2 text-[11px] leading-5 text-ink-subtle">Select images in the list to resize one or more at once. Resizing happens locally in your browser.</p>
			{isResizing && progress && <div class="mt-4 rounded-lg border border-hairline bg-surface-2 p-3">
				<div class="mb-2 flex items-center justify-between gap-2 text-xs"><span class="font-medium text-ink">Optimizing JPGs</span><span class="text-ink-subtle">Image {Math.min(progress.completed + 1, progress.total)} of {progress.total} · attempt {progress.attempt} of {progress.maximumAttempts}</span></div>
				<div class="h-1.5 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-label="Image resizing progress" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.completed}>
					<div class="h-full rounded-full bg-primary transition-[width]" style={{ width: `${Math.max(5, (progress.completed / Math.max(1, progress.total)) * 100)}%` }}></div>
				</div>
			</div>}
				</div>
			</details>
		</section>
	);
}

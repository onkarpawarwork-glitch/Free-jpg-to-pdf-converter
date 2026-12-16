/** @jsxImportSource preact */
import { useEffect, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { measureJpegResize } from '../../lib/image/reporting';
import type { JpegOptimizationStatus } from '../../lib/image/resize-optimizer';

export interface ImageItem {
	id: string;
	file: File;
	url: string;
	width: number;
	height: number;
	rotation: 0 | 90 | 180 | 270;
	resizedBlob?: Blob;
	resizedUrl?: string;
	resizedWidth?: number;
	resizedHeight?: number;
	resizeTargetBytes?: number | null;
	resizeTargetMet?: boolean | null;
	resizeQuality?: number | null;
	resizeOptimizationStatus?: JpegOptimizationStatus;
}

interface Props {
	images: readonly ImageItem[];
	busy: boolean;
	selectedForResize: ReadonlySet<string>;
	onAdd: () => void;
	onDownloadResized: (image: ImageItem) => void;
	onSelectForResize: (id: string, selected: boolean) => void;
	onRemove: (id: string) => void;
	onMove: (sourceId: string, targetId: string) => void;
	onShift: (id: string, direction: -1 | 1) => void;
	onRotate: (id: string, direction: -1 | 1) => void;
}

function formatSize(bytes: number): string {
	if (bytes < 1_048_576) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / 1_048_576).toFixed(2)} MB`;
}

function formatMeasuredSize(bytes: number): string {
	return `${formatSize(bytes)} (${bytes.toLocaleString()} bytes)`;
}

export function ImageQueue({ images, busy, selectedForResize, onAdd, onDownloadResized, onSelectForResize, onRemove, onMove, onShift, onRotate }: Props) {
	const [draggedId, setDraggedId] = useState<string | null>(null);
	return (
		<section class="mt-5" aria-labelledby="image-list-heading">
			<div class="mb-3 flex flex-wrap items-center justify-between gap-3">
				<div class="flex items-start gap-3">
					<span class="grid size-7 shrink-0 place-items-center rounded-full border border-hairline bg-surface-2 text-xs font-semibold text-ink-muted" aria-hidden="true">2</span>
					<div>
						<h3 id="image-list-heading" class="text-sm font-semibold text-ink">Arrange and optionally resize</h3>
						<p class="mt-1 text-xs text-ink-subtle">Reorder pages, rotate images, or resize selected JPGs before conversion.</p>
					</div>
				</div>
				<div class="flex w-full items-center justify-between gap-3 sm:w-auto sm:justify-end">
					<span class="text-xs text-ink-subtle">{images.length} {images.length === 1 ? 'image' : 'images'}</span>
					<button type="button" class="btn-secondary focus-ring min-h-11" onClick={onAdd} disabled={busy}>
						<span aria-hidden="true" class="mr-2 text-base">+</span>Add images
					</button>
				</div>
			</div>
			<ol class="space-y-2" aria-label="Images in PDF order">
				{images.map((image, index) => {
					const isSideways = image.rotation === 90 || image.rotation === 270;
					const previewWidth = image.resizedWidth ?? image.width;
					const previewHeight = image.resizedHeight ?? image.height;
					const shownWidth = isSideways ? previewHeight : previewWidth;
					const shownHeight = isSideways ? previewWidth : previewHeight;
					const outputWidth = image.resizedWidth ?? image.width;
					const outputHeight = image.resizedHeight ?? image.height;
					const resizeMeasurement = image.resizedBlob
						? measureJpegResize(image.file.size, image.resizedBlob.size, image.resizeTargetBytes)
						: null;
					return (
						<li
							key={image.id}
							draggable={!busy}
							class={`group flex flex-wrap items-start gap-3 rounded-xl border bg-surface-2 p-3 transition-colors hover:border-hairline-strong sm:flex-nowrap sm:items-center sm:gap-4 ${draggedId === image.id ? 'border-primary' : 'border-hairline'}`}
							onDragStart={(event: JSX.TargetedDragEvent<HTMLLIElement>) => {
								setDraggedId(image.id);
								event.dataTransfer?.setData('text/plain', image.id);
								event.dataTransfer?.setDragImage(event.currentTarget, 24, 24);
							}}
							onDragEnd={() => setDraggedId(null)}
							onDragOver={(event: JSX.TargetedDragEvent<HTMLLIElement>) => event.preventDefault()}
							onDrop={(event: JSX.TargetedDragEvent<HTMLLIElement>) => {
								event.preventDefault();
								const sourceId = event.dataTransfer?.getData('text/plain');
								if (sourceId) onMove(sourceId, image.id);
								setDraggedId(null);
							}}
						>
							<span class="hidden select-none text-ink-tertiary sm:inline" aria-hidden="true">⠿</span>
							<div class="grid size-[58px] shrink-0 place-items-center overflow-hidden rounded-lg border border-hairline bg-surface-1">
								<ImagePreview
									src={image.resizedUrl ?? image.url}
									alt={`Preview of ${image.file.name}`}
									rotation={image.rotation}
								/>
							</div>
							<div class="min-w-0 flex-1 self-center">
								<p class="truncate text-xs font-medium text-ink sm:text-sm">{image.file.name}</p>
								<p class="mt-1 text-[11px] text-ink-subtle">{shownWidth} × {shownHeight} px <span aria-hidden="true">·</span> {image.resizedBlob ? 'resized preview' : formatSize(image.file.size)}</p>
								{image.resizedBlob && image.resizedUrl && resizeMeasurement && <>
									<div class="mt-3 grid max-w-sm grid-cols-2 gap-2" role="group" aria-label={`Before and after resize preview for ${image.file.name}`}>
										<figure class="min-w-0 rounded-lg border border-hairline bg-surface-1 p-2">
											<div class="grid h-20 place-items-center overflow-hidden rounded-md bg-surface-2">
												<ImagePreview src={image.url} alt={`Original image ${image.file.name}`} rotation={image.rotation} />
											</div>
											<figcaption class="mt-2 space-y-0.5 break-words text-[10px] leading-4 text-ink-subtle">
												<span class="block font-semibold text-ink">Original</span>
												<span class="block">{image.width} × {image.height} px</span>
												<span class="block">{formatMeasuredSize(image.file.size)}</span>
											</figcaption>
										</figure>
										<figure class="min-w-0 rounded-lg border border-hairline bg-surface-1 p-2">
											<div class="grid h-20 place-items-center overflow-hidden rounded-md bg-surface-2">
												<ImagePreview src={image.resizedUrl} alt={`Output image ${image.file.name}`} rotation={image.rotation} />
											</div>
											<figcaption class="mt-2 space-y-0.5 break-words text-[10px] leading-4 text-ink-subtle">
												<span class="block font-semibold text-ink">Output</span>
												<span class="block">{outputWidth} × {outputHeight} px</span>
												<span class="block">{formatMeasuredSize(resizeMeasurement.outputByteSize)}</span>
											</figcaption>
										</figure>
									</div>
									<p class={`mt-2 text-[11px] leading-5 ${resizeMeasurement.targetMet === false ? 'text-danger' : 'text-ink-subtle'}`}>
										{resizeMeasurement.targetMet === null
											? `No JPG maximum selected · actual output ${formatMeasuredSize(resizeMeasurement.outputByteSize)}${image.resizeQuality === null ? ' · original JPEG retained' : ` · JPEG quality ${Math.round((image.resizeQuality ?? 0) * 100)}%`}`
											: resizeMeasurement.targetMet
												? `Maximum ${formatMeasuredSize(image.resizeTargetBytes ?? 0)} met · actual output ${formatMeasuredSize(resizeMeasurement.outputByteSize)}${resizeMeasurement.reductionPercent === null ? '' : ` · ${resizeMeasurement.reductionPercent}% smaller`}${image.resizeQuality === null ? ' · original JPEG retained' : ''}`
												: `Maximum ${formatMeasuredSize(image.resizeTargetBytes ?? 0)} not met. ${image.resizeOptimizationStatus === 'iteration-limit' ? 'Best measured output' : 'Smallest achieved output'}: ${formatMeasuredSize(resizeMeasurement.outputByteSize)}.`}
									</p>
								</>}
								<label class="mt-2 inline-flex min-h-7 cursor-pointer items-center gap-2 text-[11px] font-medium text-ink-muted">
									<input class="size-4 accent-primary" type="checkbox" checked={selectedForResize.has(image.id)} onChange={(event) => onSelectForResize(image.id, event.currentTarget.checked)} disabled={busy} aria-label={`Select ${image.file.name} for resizing`} />
									<span>Select for resizing</span>
								</label>
								<p class="mt-1 text-[11px] text-ink-subtle">Page {String(index + 1).padStart(2, '0')}</p>
								{image.resizedBlob && <button type="button" class="btn-secondary focus-ring mt-2 min-h-10 px-3 text-xs" onClick={() => onDownloadResized(image)}>
									<svg class="mr-2 size-4" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 3.5v9m0 0 3.5-3.5M10 12.5 6.5 9M4 13.5v2a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
									Download resized JPG
								</button>}
							</div>
							<div class="grid w-full grid-cols-3 gap-1 border-t border-hairline pt-2 sm:mt-0 sm:w-auto sm:shrink-0 sm:grid-cols-none sm:flex sm:items-center sm:gap-1 sm:border-0 sm:pt-0">
								<button type="button" class="focus-ring flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-ink-subtle transition hover:bg-surface-3 hover:text-ink disabled:opacity-40 sm:grid sm:size-10 sm:min-h-0 sm:place-items-center sm:gap-0 sm:px-0" aria-label={`Rotate ${image.file.name} left`} title="Rotate left" onClick={() => onRotate(image.id, -1)} disabled={busy}>
									<svg class="size-[18px]" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M4.4 8A6 6 0 1 1 4 12M4.4 8V4.8M4.4 8h3.2M10 7v3.5l2.4 1.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
									<span class="text-[10px] leading-3 sm:hidden">Turn left</span>
								</button>
								<button type="button" class="focus-ring flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-ink-subtle transition hover:bg-surface-3 hover:text-ink disabled:opacity-40 sm:grid sm:size-10 sm:min-h-0 sm:place-items-center sm:gap-0 sm:px-0" aria-label={`Rotate ${image.file.name} right`} title="Rotate right" onClick={() => onRotate(image.id, 1)} disabled={busy}>
									<svg class="size-[18px] -scale-x-100" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M4.4 8A6 6 0 1 1 4 12M4.4 8V4.8M4.4 8h3.2M10 7v3.5l2.4 1.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
									<span class="text-[10px] leading-3 sm:hidden">Turn right</span>
								</button>
								<button type="button" class="focus-ring flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-ink-subtle transition hover:bg-surface-3 hover:text-ink disabled:opacity-40 sm:grid sm:size-10 sm:min-h-0 sm:place-items-center sm:gap-0 sm:px-0" aria-label={`Move ${image.file.name} up`} title="Move up" onClick={() => onShift(image.id, -1)} disabled={busy || index === 0}><span aria-hidden="true">↑</span><span class="text-[10px] leading-3 sm:hidden">Move up</span></button>
								<button type="button" class="focus-ring flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-ink-subtle transition hover:bg-surface-3 hover:text-ink disabled:opacity-40 sm:grid sm:size-10 sm:min-h-0 sm:place-items-center sm:gap-0 sm:px-0" aria-label={`Move ${image.file.name} down`} title="Move down" onClick={() => onShift(image.id, 1)} disabled={busy || index === images.length - 1}><span aria-hidden="true">↓</span><span class="text-[10px] leading-3 sm:hidden">Move down</span></button>
								<button type="button" class="focus-ring flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-ink-subtle transition hover:bg-danger-surface hover:text-danger disabled:opacity-40 sm:grid sm:size-10 sm:min-h-0 sm:place-items-center sm:gap-0 sm:px-0" aria-label={`Remove ${image.file.name}`} title="Remove image" onClick={() => onRemove(image.id)} disabled={busy}>
									<svg class="size-[18px]" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m6 6 8 8m0-8-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
									<span class="text-[10px] leading-3 sm:hidden">Remove</span>
								</button>
							</div>
						</li>
					);
				})}
			</ol>
			{images.length > 1 && <p class="sr-only" aria-live="polite">{images.length} images are arranged in conversion order.</p>}
		</section>
	);
}

function ImagePreview({ src, alt, rotation }: { src: string; alt: string; rotation: number }) {
	const [failed, setFailed] = useState(false);
	useEffect(() => setFailed(false), [src]);
	if (failed) return <span class="px-2 text-center text-[10px] text-ink-subtle" role="status">Preview unavailable</span>;
	return <img src={src} alt={alt} class="max-h-full max-w-full object-contain" style={{ transform: `rotate(${rotation}deg)` }} loading="lazy" onError={() => setFailed(true)} />;
}

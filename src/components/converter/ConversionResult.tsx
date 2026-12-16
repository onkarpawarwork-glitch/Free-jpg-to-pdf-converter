/** @jsxImportSource preact */
import { useEffect, useState } from 'preact/hooks';
import type { PdfConversionResult, PdfDocumentOutput } from '../../lib/pdf/types';
import { formatPdfSize, measurePdfOutputBytes, optimizationOutcomeMessage, pdfTargetMet } from '../../lib/pdf/reporting';

interface Props {
	result: PdfConversionResult;
	onDownload: (document: PdfDocumentOutput) => void;
	onStartOver: () => void;
}

export function ConversionResult({ result, onDownload, onStartOver }: Props) {
	const actualByteSize = measurePdfOutputBytes(result.documents);
	const targetState = pdfTargetMet(actualByteSize, result.targetByteSize);
	const target = result.targetByteSize === null
		? 'No maximum selected'
		: `${formatPdfSize(result.targetByteSize)} maximum (${result.targetByteSize.toLocaleString()} bytes)`;
	const targetMet = targetState !== false;
	const notMet = result.targetByteSize !== null && !targetMet;
	return (
		<section class={`mt-5 rounded-xl border ${targetMet ? 'border-success-border' : 'border-warning-border'} ${targetMet ? 'bg-success-surface' : 'bg-warning-surface'} p-4 sm:p-5`} aria-labelledby="result-heading" aria-live="polite" tabIndex={-1}>
			<div class="flex items-start gap-3">
				<span class={`grid size-10 shrink-0 place-items-center rounded-full border ${targetMet ? 'border-success-border bg-success-surface text-success' : 'border-warning-border bg-warning-surface text-warning'}`} aria-hidden="true">
					{targetMet ? <svg class="size-5" viewBox="0 0 20 20" fill="none"><path d="m4.5 10.2 3.5 3.4 7.5-7.3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg> : <span class="text-lg">!</span>}
				</span>
				<div class="min-w-0 flex-1">
					<h3 id="result-heading" class="text-base font-semibold tracking-[-.01em] text-ink">{notMet ? 'PDF created · size target not met' : 'PDF ready to download'}</h3>
					<p class="mt-1 text-sm text-ink-muted">{result.documents.length === 1 ? 'Actual PDF size' : `Actual total size of ${result.documents.length} PDFs`}: {formatPdfSize(actualByteSize)} ({actualByteSize.toLocaleString()} bytes) · {target}</p>
					<p class="mt-1 text-xs text-ink-subtle">{result.pageCount} {result.pageCount === 1 ? 'page' : 'pages'} · {result.jpegQuality === null ? 'source JPEG preserved where possible' : `${Math.round(result.jpegQuality * 100)}% minimum JPEG quality`} · {Math.round(result.imageScale * 100)}% largest-image scale · {result.maxImageLongSide.toLocaleString()} px longest-edge cap · {result.iterations} {result.iterations === 1 ? 'optimization pass' : 'optimization passes'}</p>
				</div>
			</div>
			{result.images.length > 0 && <details class="mt-3 rounded-lg border border-hairline bg-surface-1 px-3 py-2">
				<summary class="focus-ring cursor-pointer py-1 text-xs font-medium text-ink">Per-image optimization details ({result.images.length})</summary>
				<ul class="mt-2 divide-y divide-hairline text-[11px] text-ink-subtle">
					{result.images.map((image, index) => <li key={`${image.fileName}-${index}`} class="flex flex-wrap justify-between gap-x-3 gap-y-1 py-2">
						<span class="min-w-0 flex-1 break-words font-medium text-ink-muted">{image.fileName}</span>
						<span class="break-words">{image.pixelArea.toLocaleString()} source pixels · {image.quality === null ? 'source JPEG' : `${Math.round(image.quality * 100)}% quality`} · {Math.round(image.scale * 100)}% scale · {image.maxLongSide.toLocaleString()} px output longest edge{image.targetBytes === null ? '' : ` · ${formatPdfSize(image.targetBytes)} allocated budget`}</span>
					</li>)}
				</ul>
			</details>}

			{notMet && (
				<div class="mt-4 rounded-lg border border-warning-border bg-warning-surface p-3 text-xs leading-5 text-warning">
					{optimizationOutcomeMessage({ targetByteSize: result.targetByteSize, finalByteSize: actualByteSize, status: result.optimizationStatus })}
					{result.optimizationStatus === 'impossible-target' && <> Remove images or choose a higher limit.</>}
					{result.optimizationStatus === 'iteration-limit' && <> Choose a higher limit to meet the target.</>}
				</div>
			)}
			{targetMet && result.targetByteSize !== null && <p class="mt-3 flex items-center gap-2 text-xs font-medium text-success"><span class="grid size-4 place-items-center rounded-full border border-success-border text-[10px]" aria-hidden="true">✓</span>{optimizationOutcomeMessage({ targetByteSize: result.targetByteSize, finalByteSize: actualByteSize, status: result.optimizationStatus })}</p>}
			{result.optimizationStatus === 'no-limit' && <p class="mt-3 text-xs text-ink-subtle">{optimizationOutcomeMessage({ targetByteSize: null, finalByteSize: actualByteSize, status: result.optimizationStatus })}</p>}

			<div class="mt-5 flex items-start gap-3 border-t border-hairline pt-4">
				<span class="grid size-7 shrink-0 place-items-center rounded-full border border-hairline bg-surface-1 text-xs font-semibold text-ink-muted" aria-hidden="true">6</span>
				<div class="min-w-0 flex-1">
					<h4 class="text-sm font-medium text-ink">Preview and download</h4>
					<p class="mt-1 text-xs text-ink-subtle">Review the PDF pages, then save the finished file.</p>
				</div>
			</div>

			<div class="mt-3 space-y-2">
				{result.documents.map((document, index) => <PdfPreview key={`${document.fileName}-${index}`} document={document} expandedByDefault={result.documents.length === 1} />)}
			</div>

			<div class="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
				{result.documents.length === 1 ? (
					<button type="button" class="btn-primary focus-ring min-h-11 w-full sm:w-auto" onClick={() => onDownload(result.documents[0])}>
						<svg class="size-4" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 3.5v9m0 0 3.5-3.5M10 12.5 6.5 9M4 13.5v2a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
						Download PDF
					</button>
				) : <p class="text-xs text-ink-muted">Download each PDF separately</p>}
				<button type="button" class="btn-secondary focus-ring min-h-11 w-full sm:w-auto" onClick={onStartOver}>Start over</button>
			</div>
			{result.documents.length > 1 && (
				<ul class="mt-4 divide-y divide-hairline rounded-lg border border-hairline bg-surface-1" aria-label="PDF downloads">
					{result.documents.map((document, index) => (
						<li key={`${document.fileName}-${index}`} class="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
						<span class="min-w-0 flex-1 break-words text-xs text-ink-muted">{document.fileName} <span class="text-ink-subtle">· {formatPdfSize(document.pdf.size)} ({document.pdf.size.toLocaleString()} bytes)</span></span>
							<button type="button" class="btn-secondary focus-ring min-h-10" onClick={() => onDownload(document)}>Download PDF</button>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}

function PdfPreview({ document, expandedByDefault }: { document: PdfDocumentOutput; expandedByDefault: boolean }) {
	const [expanded, setExpanded] = useState(expandedByDefault);
	const [previewUrl, setPreviewUrl] = useState('');
	const [previewError, setPreviewError] = useState('');

	useEffect(() => {
		if (!expanded) {
			setPreviewUrl('');
			setPreviewError('');
			return;
		}
		let url: string | null = null;
		try {
			url = URL.createObjectURL(document.pdf);
			setPreviewUrl(url);
			setPreviewError('');
		} catch {
			setPreviewUrl('');
			setPreviewError('The PDF preview is unavailable. You can still download the generated PDF.');
		}
		return () => {
			if (url) URL.revokeObjectURL(url);
		};
	}, [document.pdf, expanded]);

	return (
		<section class="overflow-hidden rounded-lg border border-hairline bg-surface-1">
			<button type="button" class="focus-ring flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs font-medium text-ink" onClick={() => setExpanded((current) => !current)} aria-expanded={expanded}>
				<span class="min-w-0 truncate">{expandedByDefault ? 'PDF preview' : `Preview ${document.fileName}`}</span>
				<span class="shrink-0 text-ink-subtle">{expanded ? 'Hide preview' : 'Show preview'}</span>
			</button>
			{expanded && <div class="border-t border-hairline p-2 sm:p-3">
				{previewError
					? <div class="grid min-h-32 place-items-center rounded-md bg-surface-2 p-4 text-center text-xs text-warning" role="alert">{previewError}</div>
					: previewUrl
						? <iframe class="h-[min(60vh,640px)] min-h-[360px] w-full rounded-md bg-white" src={previewUrl} title={`Preview of ${document.fileName}`} onError={() => setPreviewError('The browser could not display this PDF preview. You can still download the generated PDF.')} />
						: <div class="grid min-h-[360px] place-items-center rounded-md bg-surface-2 text-xs text-ink-subtle" role="status">Preparing PDF preview…</div>}
				<p class="mt-2 text-[11px] text-ink-subtle">If your browser does not display the preview, use Download PDF.</p>
			</div>}
		</section>
	);
}

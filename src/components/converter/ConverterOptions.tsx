/** @jsxImportSource preact */
import type { PageMargin, PageOrientation, PageSize, TargetSizePreset } from '../../lib/pdf/types';

export interface SettingsValue {
	pageSize: PageSize;
	orientation: PageOrientation;
	margin: PageMargin;
	mergeIntoOne: boolean;
	targetSize: TargetSizePreset;
}

interface Props {
	value: SettingsValue;
	busy: boolean;
	onChange: <K extends keyof SettingsValue>(key: K, value: SettingsValue[K]) => void;
}

const selectClasses = 'field-control focus-ring mt-2 h-11 w-full rounded-lg px-3 text-sm';

export function ConverterOptions({ value, busy, onChange }: Props) {
	return (
		<section class="mt-6 rounded-xl border border-hairline bg-surface-1 p-4 sm:p-5" aria-labelledby="settings-heading">
			<div class="mb-4">
				<h3 id="settings-heading" class="text-sm font-semibold text-ink">Set up your PDF</h3>
				<p class="mt-1 text-xs leading-5 text-ink-subtle">Choose a page layout, then set an optional maximum size for the finished PDF.</p>
			</div>
			<div class="space-y-5">
				<div aria-labelledby="page-layout-heading">
					<div class="mb-3 flex items-start gap-3">
						<span class="grid size-7 shrink-0 place-items-center rounded-full border border-hairline bg-surface-2 text-xs font-semibold text-ink-muted" aria-hidden="true">3</span>
						<div><h4 id="page-layout-heading" class="text-sm font-medium text-ink">Choose page layout</h4><p class="mt-0.5 text-xs text-ink-subtle">Set the paper size, direction, and spacing.</p></div>
					</div>
					<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
						<label class="block text-xs font-medium text-ink-muted">Page size
							<select class={selectClasses} value={value.pageSize} onChange={(event) => onChange('pageSize', event.currentTarget.value as PageSize)} disabled={busy}>
								<option value="a4">A4</option><option value="letter">Letter</option><option value="fit">Fit to image</option>
							</select>
						</label>
						<label class="block text-xs font-medium text-ink-muted">Orientation
							<select class={selectClasses} value={value.orientation} onChange={(event) => onChange('orientation', event.currentTarget.value as PageOrientation)} disabled={busy}>
								<option value="auto">Auto</option><option value="portrait">Portrait</option><option value="landscape">Landscape</option>
							</select>
						</label>
						<label class="block text-xs font-medium text-ink-muted">Page margin
							<select class={selectClasses} value={value.margin} onChange={(event) => onChange('margin', event.currentTarget.value as PageMargin)} disabled={busy}>
								<option value="none">None</option><option value="small">Small</option><option value="big">Big</option>
							</select>
						</label>
					</div>
					<label class="mt-3 flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-hairline bg-surface-2 px-3 py-2 text-sm text-ink-muted">
						<input class="size-4 accent-primary" type="checkbox" checked={value.mergeIntoOne} onChange={(event) => onChange('mergeIntoOne', event.currentTarget.checked)} disabled={busy} />
						<span>Merge all images into one PDF</span>
					</label>
				</div>

			</div>
		</section>
	);
}

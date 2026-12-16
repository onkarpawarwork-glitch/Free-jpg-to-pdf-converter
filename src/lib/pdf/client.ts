import type {
	ConversionProgressCallback,
	ConversionWorkerRequest,
	ConversionWorkerResponse,
	PdfConversionOptions,
	PdfConversionResult,
	PdfImageInput,
} from './types';

async function runOnMainThread(
	images: readonly PdfImageInput[],
	options: PdfConversionOptions,
	progress?: ConversionProgressCallback,
	signal?: AbortSignal,
): Promise<PdfConversionResult> {
	const engine = await import('./index');
	return engine.runConversion(images, options, progress, signal);
}

function abortError(signal?: AbortSignal): Error {
	if (signal?.reason instanceof Error) return signal.reason;
	const error = new Error('PDF conversion was cancelled.');
	error.name = 'AbortError';
	return error;
}

export function convertImages(
	images: readonly PdfImageInput[],
	options: PdfConversionOptions,
	progress?: ConversionProgressCallback,
	signal?: AbortSignal,
): Promise<PdfConversionResult> {
	if (!images.length) return Promise.reject(new RangeError('Choose at least one JPG or JPEG image.'));
	if (signal?.aborted) return Promise.reject(abortError(signal));
	if (typeof OffscreenCanvas === 'undefined') return runOnMainThread(images, options, progress, signal);

	let worker: Worker;
	try {
		worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'jpg-to-pdf-converter' });
	} catch {
		return runOnMainThread(images, options, progress, signal);
	}
	const requestId = crypto.randomUUID();
	const request: ConversionWorkerRequest = { requestId, images, options };
	return new Promise((resolve, reject) => {
		let finished = false;
		const finish = () => {
			if (finished) return;
			finished = true;
			worker.terminate();
			signal?.removeEventListener('abort', onAbort);
		};
		const onAbort = () => {
			finish();
			reject(abortError(signal));
		};
		const onMessage = (event: MessageEvent<ConversionWorkerResponse>) => {
			const response = event.data;
			if (response.requestId !== requestId) return;
			if (response.type === 'progress') {
				progress?.(response.progress);
				return;
			}
			finish();
			if (response.type === 'result') resolve(response.result);
			else reject(new Error(response.message));
		};
		const onError = (event: ErrorEvent) => {
			finish();
			if (event.message) reject(new Error(event.message));
			else void runOnMainThread(images, options, progress, signal).then(resolve, reject);
		};
		worker.addEventListener('message', onMessage);
		worker.addEventListener('error', onError, { once: true });
		signal?.addEventListener('abort', onAbort, { once: true });
		if (signal?.aborted) {
			onAbort();
			return;
		}
		try {
			worker.postMessage(request);
		} catch (error) {
			finish();
			reject(error instanceof Error ? error : new Error('The PDF worker could not be started.'));
		}
	});
}

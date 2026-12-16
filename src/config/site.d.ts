export const SITE_URL: string;
export const INDEXABLE_PATHS: Set<string>;
export function isJpgResizerSeoEnabled(value?: string): boolean;
export function isIndexablePath(pathname: string, includeJpgResizer?: boolean): boolean;

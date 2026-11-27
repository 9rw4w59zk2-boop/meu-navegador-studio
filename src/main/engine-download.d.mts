export const maxBytes: number;
export function validateSource(raw: unknown, expected: unknown): {url:URL;expected:string};
export function preparePackage(raw: string, expected: string, output: string, options?: {limit?:number;signal?:AbortSignal;onProgress?:(bytes:number,total:number|null)=>void}): Promise<{bytes:number;sha256:string}>;
export function resumePackage(raw:string, expected:string, output:string, options:{size:number;signal?:AbortSignal;onProgress?:(bytes:number,total:number|null)=>void}):Promise<{bytes:number;sha256:string}>;

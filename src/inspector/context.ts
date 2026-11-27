import { observeRegion, sampleInstants } from '../shared/regional';

export interface BrowserNavigator extends Navigator {
  deviceMemory?: number;
  userAgentData?: {
    brands: { brand: string; version: string }[];
    mobile: boolean;
    platform: string;
    getHighEntropyValues(keys: string[]): Promise<Record<string, unknown>>;
  };
}
export function contextValues(nav: BrowserNavigator) {
  return { ...observeRegion(sampleInstants), userAgent: nav.userAgent,
    hardwareConcurrency: nav.hardwareConcurrency ?? null, deviceMemory: nav.deviceMemory ?? null,
    secureContext: isSecureContext };
}

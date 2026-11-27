import { dimensions } from './display';

/** Native Privacy160 flag that makes screen.* match a spoofed layout (tela do fingerprint). */
export function privacy160DesktopLayout(layout: { screen: string; viewport: string }) {
  const screen = dimensions(layout.screen);
  const view = dimensions(layout.viewport);
  return {
    feature:
      'Privacy160DesktopLayout:width/' +
      screen.width +
      '/height/' +
      screen.height +
      '/viewWidth/' +
      view.width +
      '/viewHeight/' +
      view.height,
    windowSizeArg: '--window-size=' + view.width + ',' + (view.height + 100),
  };
}

/**
 * Playwright's page.setViewportSize uses CDP Emulation.setDeviceMetricsOverride.
 * That override fights Privacy160DesktopLayout: screen.* falls back to the
 * emulated viewport, the startup "Tela:" check fails, and the Lab closes the
 * Chromium that just opened. When the native layout feature is active, leave
 * geometry to Privacy160DesktopLayout + --window-size only.
 */
export function playwrightViewportAllowed(layout?: { screen: string; viewport: string } | null) {
  return !layout;
}

/** Hard gate for Lab fingerprints: only screen.* must match. Content/inner size is best-effort. */
export function confirmSpoofedScreen(
  observed: { screenWidth: number; screenHeight: number },
  layout: { screen: string; viewport: string }
): { ok: true } | { ok: false; message: string } {
  const target = dimensions(layout.screen);
  if (observed.screenWidth === target.width && observed.screenHeight === target.height) return { ok: true };
  return {
    ok: false,
    message:
      'Tela: o Chromium não confirmou a resolução spoofada do fingerprint (' +
      observed.screenWidth +
      'x' +
      observed.screenHeight +
      ' ≠ ' +
      target.width +
      'x' +
      target.height +
      ').',
  };
}

/** Content size is informational. Closing Chromium on a pixel mismatch was a false open-and-close. */
export function contentMatchesLayoutViewport(
  content: { width: number; height: number },
  layout: { screen: string; viewport: string }
) {
  const viewport = dimensions(layout.viewport);
  return content.width === viewport.width && content.height === viewport.height;
}

export function enableFeaturesIncludeDesktopLayout(commandLine: string) {
  const features = /(?:^|\s)--enable-features=([^\s"]+)/.exec(commandLine)?.[1].split(',') ?? [];
  return features.some((entry) => entry.split(':')[0] === 'Privacy160DesktopLayout');
}

/** JS-only geometry patch for CreepJS when CDP DeviceMetricsOverride is unsafe on CEF. */
export function geometrySpoofInitArgs(layout: { screen: string; viewport: string }) {
  const screen = dimensions(layout.screen);
  const view = dimensions(layout.viewport);
  return {
    screenWidth: screen.width,
    screenHeight: screen.height,
    innerWidth: view.width,
    innerHeight: view.height,
    outerWidth: view.width,
    outerHeight: view.height + 100,
  };
}

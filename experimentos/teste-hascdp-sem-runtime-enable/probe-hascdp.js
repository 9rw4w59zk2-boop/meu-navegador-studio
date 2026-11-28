/** Probes used by fingerprint sites around CDP / Runtime.enable. Runs in-page. */
export function probeHasCdpSource() {
  return `(() => {
    const out = { classicStack: false, proxyOwnKeys: false, errorName: false, note: '' };
    try {
      let classic = false;
      const e = new Error();
      Object.defineProperty(e, 'stack', {
        configurable: true,
        get() { classic = true; return ''; }
      });
      console.debug(e);
      out.classicStack = classic;
    } catch (err) {
      out.note += 'classic:' + String(err) + ';';
    }
    try {
      let named = false;
      const e2 = new Error('x');
      Object.defineProperty(Error.prototype, 'name', {
        configurable: true,
        get() { named = true; return 'Error'; }
      });
      console.debug(e2);
      out.errorName = named;
      Reflect.deleteProperty(Error.prototype, 'name');
    } catch (err) {
      out.note += 'name:' + String(err) + ';';
    }
    try {
      let proxied = false;
      const trap = new Proxy({}, {
        ownKeys() { proxied = true; return []; }
      });
      const obj = Object.create(trap);
      console.debug(obj);
      out.proxyOwnKeys = proxied;
    } catch (err) {
      out.note += 'proxy:' + String(err) + ';';
    }
    out.hasCDP = !!(out.classicStack || out.proxyOwnKeys || out.errorName);
    return out;
  })()`;
}

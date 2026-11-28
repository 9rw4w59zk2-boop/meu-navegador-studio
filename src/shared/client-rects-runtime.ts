/**
 * Reduce subpixel precision on readback using the same grid in every profile.
 * Keep the original DOMRectList, including its Web IDL item() and iterator.
 * Self-contained because the profile extension serializes this function.
 */
export function installClientRectsNoise(seed = 0): void {
  if (typeof Element === 'undefined' || typeof Range === 'undefined') return;
  const phaseX=(((seed>>>0)&255)+1)/8192;
  const phaseY=(((seed>>>8)&255)+1)/8192;
  function rounded(edge: number,phase:number): number {
    return Math.round((edge-phase)*8)/8+phase;
  }
  function reduce(rect: DOMRect): DOMRect {
    if (!(rect.width > 0 && rect.height > 0) || ![rect.x,rect.y,rect.width,rect.height].every(Number.isFinite)) return rect;
    const left = rounded(rect.left,phaseX), top = rounded(rect.top,phaseY);
    const right = rounded(rect.right,phaseX), bottom = rounded(rect.bottom,phaseY);
    // Preserve nonempty thin fragments used by caret positioning and hit tests.
    if (right <= left || bottom <= top) return rect;
    rect.x = left;
    rect.y = top;
    rect.width = right - left;
    rect.height = bottom - top;
    return rect;
  }
  function needsNativeGeometry(owner: Element | Range): boolean {
    if (owner instanceof Range && owner.collapsed) return true;
    const node = owner instanceof Range ? owner.commonAncestorContainer : owner;
    const element = node instanceof Element ? node : node.parentElement;
    return !!element && !element.checkVisibility({visibilityProperty:true});
  }
  function protect(proto: Element | Range): void {
    const getBounds = proto.getBoundingClientRect;
    const getFragments = proto.getClientRects;
    proto.getBoundingClientRect = function () {
      const rect = getBounds.call(this);
      return rect.width && rect.height && !needsNativeGeometry(this) ? reduce(rect) : rect;
    };
    proto.getClientRects = function () {
      const list = getFragments.call(this);
      if (list.length && !needsNativeGeometry(this)) {
        for (const rect of Array.from(list)) reduce(rect);
      }
      return list;
    };
  }
  protect(Element.prototype);
  protect(Range.prototype);
}

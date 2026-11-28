/**
 * Reduce subpixel precision on readback using the same grid in every profile.
 * Keep the original DOMRectList, including its Web IDL item() and iterator.
 * Self-contained because the profile extension serializes this function.
 */
export function installClientRectsNoise(): void {
  function rounded(edge: number): number {
    return Math.round(edge * 8) / 8;
  }
  function reduce(rect: DOMRect): DOMRect {
    if (!(rect.width > 0 && rect.height > 0)) return rect;
    const left = rounded(rect.left), top = rounded(rect.top);
    const right = rounded(rect.right), bottom = rounded(rect.bottom);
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

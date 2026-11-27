export const displayHintHeaders = {
  secDpr:'sec-ch-dpr', legacyDpr:'dpr', secWidth:'sec-ch-viewport-width',
  legacyWidth:'viewport-width', secHeight:'sec-ch-viewport-height'
} as const;
export const acceptDisplayHints = Object.values(displayHintHeaders).join(', ');

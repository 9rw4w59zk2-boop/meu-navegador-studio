export const windowSizes = ['960x640','1024x680'] as const;
export const renderScales = [1,1.25] as const;
export interface DisplaySettings {
  size: string | null;
  sizeMode?: 'custom';
  scale: typeof renderScales[number] | null;
  screen: 'monitor' | 'workArea' | 'layout';
  layout?: {screen:string; viewport:string};
}
export const nativeDisplay: DisplaySettings = {size:null,scale:null,screen:'monitor'};

export function dimensions(size:string) {
  const [width,height]=size.split('x').map(Number);
  return {width,height};
}
function validWindowSize(value:unknown):value is string {
  if(typeof value!=='string' || !/^[1-9]\d{2,3}x[1-9]\d{2,3}$/.test(value))return false;
  const [width,height]=value.split('x').map(Number);
  return width>=640 && width<=8192 && height>=480 && height<=4320;
}

export function usesCustomWindowSize(display: DisplaySettings): boolean {
  return display.sizeMode === 'custom' || (display.size !== null && !windowSizes.some(size => size === display.size));
}

export function validateDisplay(value: unknown): DisplaySettings | undefined {
  if (value === undefined) return;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Geometria inválida.');
  const {size,scale,screen} = value as Record<string,unknown>;
  if (screen === 'layout') {
    const layout=(value as DisplaySettings).layout;
    if (Object.keys(value).length!==4 || size!==null || (scale!==null && scale!==1 && scale!==1.25) ||
        !layout || Object.keys(layout).length!==2 || !validWindowSize(layout.screen) || !validWindowSize(layout.viewport))
      throw Error('Informe tela e conteúdo entre 640×480 e 8192×4320, sem tamanho externo fixo.');
    const monitor=dimensions(layout.screen), viewport=dimensions(layout.viewport);
    if(viewport.width>monitor.width || viewport.height>monitor.height) throw Error('O conteúdo precisa caber na tela de teste.');
    return {screen,size,scale,layout:{screen:layout.screen,viewport:layout.viewport}};
  }
  const sizeMode = (value as Record<string,unknown>).sizeMode;
  if (Object.keys(value).some(key => !['size','sizeMode','scale','screen'].includes(key)) ||
      (sizeMode !== undefined && (sizeMode !== 'custom' || size === null)) ||
      (size !== null && !validWindowSize(size)) ||
      (scale !== null && scale !== 1 && scale !== 1.25) || (screen !== 'monitor' && screen !== 'workArea'))
    throw new Error('Configuração de tela indisponível.');
  return size || scale || screen === 'workArea' ? {size,scale,screen,...(sizeMode === 'custom' ? {sizeMode} : {})} : undefined;
}

export function observeDisplay() {
  const css = (feature:string, value:string) => matchMedia('('+feature+': '+value+')').matches;
  const vv = window.visualViewport;
  return {
    width:screen.width,height:screen.height,availWidth:screen.availWidth,availHeight:screen.availHeight,
    outerWidth,outerHeight,innerWidth,innerHeight,devicePixelRatio,
    visualWidth:vv?.width ?? null,visualHeight:vv?.height ?? null,visualScale:vv?.scale ?? null,
    cssDeviceWidth:css('device-width',screen.width+'px'),cssDeviceHeight:css('device-height',screen.height+'px'),
    cssWidth:css('width',innerWidth+'px'),cssHeight:css('height',innerHeight+'px'),
    cssWidthRounded:matchMedia('(min-width: '+(innerWidth-0.51)+'px) and (max-width: '+(innerWidth+0.51)+'px)').matches,
    cssHeightRounded:matchMedia('(min-height: '+(innerHeight-0.51)+'px) and (max-height: '+(innerHeight+0.51)+'px)').matches,
    cssResolution:css('resolution',devicePixelRatio+'dppx'),
    colorDepth:screen.colorDepth,pixelDepth:screen.pixelDepth,orientation:screen.orientation?.type ?? null
  };
}
export interface AppliedDisplay {
  width:number; height:number; state:string; scale:number;
  screenWidth:number; screenHeight:number; availWidth:number; availHeight:number;
}

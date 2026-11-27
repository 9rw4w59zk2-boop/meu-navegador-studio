export async function observeOffscreen() {
  if (typeof OffscreenCanvas === 'undefined') return null;
  async function read(run: () => unknown) {
    try { await run(); return 'disponível'; }
    catch (error) { return error instanceof Error ? error.name : 'Erro'; }
  }
  const surface = new OffscreenCanvas(2, 2);
  const ctx = surface.getContext('2d');
  const gl = new OffscreenCanvas(2, 2).getContext('webgl2');
  const webgl2 = !!gl;
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  if (!ctx) return {pixels:null, png:null, transfer:null, webgl2};
  ctx.fillRect(0,0,2,2);
  const pixels = await read(() => ctx.getImageData(0,0,2,2));
  const png = await read(() => surface.convertToBlob({type:'image/png'}));
  const transfer = await read(() => {
    const bitmap = surface.transferToImageBitmap();
    try { ctx.drawImage(bitmap,0,0); } finally { bitmap.close(); }
  });
  return {pixels,png,transfer,webgl2};
}

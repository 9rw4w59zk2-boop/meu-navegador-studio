export const inspectorHome = 'app://inspector/index.html';
export const labels = {
  agent: 'User-Agent', hints: 'Client Hints', region: 'Idiomas e região', screen: 'Tela',
  hardware: 'Hardware', canvas: 'Canvas 2D', webgl: 'WebGL', webgpu: 'WebGPU',
  audio: 'Áudio offline', rtc: 'WebRTC e permissões', worker: 'Worker dedicado', iframe: 'Iframe local'
} as const;
export type Category = keyof typeof labels;
export type Value = string | number | boolean | null | Value[] | { [key: string]: Value };
export type Fields = Record<string, Value>;
export interface Reading {
  status: 'ok' | 'partial' | 'unavailable' | 'error';
  values: Fields;
  note?: string;
}
export interface Report {
  version: 1;
  measuredAt: string;
  categories: Record<Category, Reading>;
}

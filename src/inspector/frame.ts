import { contextValues } from './context';
parent.postMessage({ kind: 'inspector-frame', values: contextValues(navigator) }, location.origin);

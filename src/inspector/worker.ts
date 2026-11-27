import { contextValues } from './context';
import {observeOffscreen} from './offscreen';
void observeOffscreen().then(offscreen => self.postMessage({context:contextValues(navigator),offscreen}));

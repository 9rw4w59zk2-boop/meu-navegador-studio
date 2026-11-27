import { app } from 'electron';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

// Only internal event names and Chromium error codes belong in this log.
export function log(event: string, code?: number | string) {
  const line = JSON.stringify({ time: new Date().toISOString(), event, code });
  try {
    appendFileSync(join(app.getPath('userData'), 'eventos.jsonl'), line + '\n', 'utf8');
  } catch {
    console.error(line);
  }
}

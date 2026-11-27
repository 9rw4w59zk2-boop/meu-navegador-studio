export function engineLabel(value:string):string {
  return value.replace(/\bprivacy(159|160)(?=\b|$)/gi,'Chromium $1');
}

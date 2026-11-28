/** Control-mode evidence only. Never include ports, URLs or raw process arguments. */
export type ControlModeAudit={
  remoteDebuggingAutoPort:boolean;
  remoteDebuggingPipe:boolean;
  headless:boolean;
  enableAutomation:boolean;
  cdPConnection:'connectOverCDP';
  expectedWebdriverFromChromiumFlags:boolean;
};
export function auditControlFlags(args:readonly string[]):ControlModeAudit{
  const has=(flag:string)=>args.some(arg=>arg===flag||arg.startsWith(flag+'='));
  const autoPort=args.includes('--remote-debugging-port=0');
  const pipe=has('--remote-debugging-pipe');
  const headless=args.some(arg=>arg==='--headless'||arg.startsWith('--headless='));
  const enableAutomation=has('--enable-automation');
  return {remoteDebuggingAutoPort:autoPort,remoteDebuggingPipe:pipe,headless,enableAutomation,
    cdPConnection:'connectOverCDP',
    expectedWebdriverFromChromiumFlags:autoPort||pipe||headless||enableAutomation};
}

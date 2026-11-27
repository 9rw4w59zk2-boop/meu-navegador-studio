import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const root=fileURLToPath(new URL('../',import.meta.url));
const {values}=parseArgs({options:{engines:{type:'string'},saida:{type:'string'}}});
const folder=values.engines || join(process.env.LOCALAPPDATA,'Meu Navegador Studio','managed-engines');
const resource=join(root,'resources/engine-packages');
const {outputFiles}=await build({entryPoints:[join(root,'src/main/fingerprint-pool.ts')],bundle:true,write:false,format:'cjs',platform:'node',packages:'external'});
const module={exports:{}};
new Function('module','exports','require',outputFiles[0].text)(module,module.exports,createRequire(import.meta.url));
const json=async file=>JSON.parse(await readFile(join(resource,file),'utf8'));
const releases=await json('privacy160-releases.json');
const reports=[];
for(const id of await json('bundled.json')){
  const release=releases.find(r=>r.id===id);
  const report=await module.exports.measurePool(join(root,'resources/fingerprints/dolphin-fingerprints-pool.json'),join(folder,id,release.executable),release.version,!!values.saida,id.startsWith('privacy160-'));
  reports.push(report);
  console.log(JSON.stringify({engine:report.version,total:report.total,eligible:report.eligible.length,windows:report.distinctWindows,distinctFingerprints:report.distinct,manualRecords:report.manualRecords,manualPairs:report.manualPairs,manualIssues:report.manualIssues,originalMatches:report.originalMatches,adjustments:report.changes,excluded:report.counts}));
}
if(values.saida)await writeFile(values.saida,JSON.stringify({sha256:module.exports.poolDigest,reports},null,2)+'\n',{flag:'wx'});

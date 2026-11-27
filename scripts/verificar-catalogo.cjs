'use strict';

// Offline restore validation: inspect the two catalogues, never session contents
// or encrypted credentials, and never run schema migration or write statements.
const {DatabaseSync}=require('node:sqlite');
const {lstatSync}=require('node:fs');
const {join,resolve}=require('node:path');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function plain(path,directory=false,optional=false){
  let info;
  try{info=lstatSync(path);}catch(error){if(optional&&error.code==='ENOENT')return false;throw error;}
  if(info.isSymbolicLink()||(directory?!info.isDirectory():!info.isFile()))throw Error('Caminho do catálogo inválido ou redirecionado.');
  return true;
}
function requireTable(db,name,columns){
  const table=db.prepare('SELECT type,sql FROM sqlite_schema WHERE name=?').get(name);
  if(!table||table.type!=='table'||!/^CREATE\s+TABLE\b/i.test(table.sql||''))throw Error('Tabela de catálogo ausente ou incompatível.');
  const fields=new Map(db.prepare(`PRAGMA table_xinfo("${name}")`).all().map(column=>[column.name,column]));
  for(const [name,type] of Object.entries(columns)){
    const field=fields.get(name);
    if(!field||field.type.toUpperCase()!==type||field.hidden!==0)throw Error('Estrutura do catálogo incompatível.');
  }
  if(fields.get('id')?.pk!==1)throw Error('Chave de perfil incompatível.');
}
function verifyDatabase(file){
  plain(file);
  const db=new DatabaseSync(file,{readOnly:true});
  try{
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=5000;');
    const version=db.prepare('PRAGMA user_version').get().user_version;
    if(![1,2,3,4,5].includes(version))throw Error('Versão do catálogo incompatível.');
    const integrity=db.prepare('PRAGMA integrity_check').all();
    if(integrity.length!==1||Object.values(integrity[0])[0]!=='ok')throw Error('Integridade SQLite não confirmada.');
    if(db.prepare('PRAGMA foreign_key_check').all().length)throw Error('Referências entre perfis inconsistentes.');
    const columns={id:'TEXT',name:'TEXT',group:'TEXT',home:'TEXT',created:'INTEGER',updated:'INTEGER',deleting:'INTEGER'};
    if(version>=2)Object.assign(columns,{proxy_scheme:'TEXT',proxy_host:'TEXT',proxy_port:'INTEGER',proxy_secret:'BLOB'});
    if(version>=3)columns.identity_json='TEXT';
    if(version>=4)columns.engine='TEXT';
    if(version>=5)columns.observation='TEXT';
    requireTable(db,'profiles',columns);
    let profiles=0;
    for(const row of db.prepare('SELECT id,deleting FROM profiles').iterate()){
      if(typeof row.id!=='string'||!uuid.test(row.id)||![0,1].includes(row.deleting))throw Error('Identificador ou estado de perfil inválido.');
      profiles++;
    }
    let compatibility=0;
    if(db.prepare('SELECT 1 FROM sqlite_schema WHERE name=?').get('compatibility_profiles')){
      requireTable(db,'compatibility_profiles',{id:'TEXT',name:'TEXT',home:'TEXT',release:'TEXT'});
      for(const row of db.prepare('SELECT id FROM compatibility_profiles').iterate()){
        if(typeof row.id!=='string'||!uuid.test(row.id))throw Error('Identificador de perfil de compatibilidade inválido.');
        compatibility++;
      }
    }
    return {version,profiles,compatibility};
  }finally{db.close();}
}
function verifyCatalogue(directory){
  const root=resolve(directory);plain(root,true);
  const normal=verifyDatabase(join(root,'perfis.sqlite'));
  let advanced=null;
  const workspaces=join(root,'workspaces'),advancedRoot=join(workspaces,'advanced');
  if(plain(workspaces,true,true)&&plain(advancedRoot,true,true)&&plain(join(advancedRoot,'perfis.sqlite'),false,true))
    advanced=verifyDatabase(join(advancedRoot,'perfis.sqlite'));
  return {normal,advanced};
}
module.exports={verifyCatalogue};
if(require.main===module){
  try{
    if(process.argv.length!==3)throw Error('Informe somente a pasta do catálogo preparado.');
    process.stdout.write(JSON.stringify(verifyCatalogue(process.argv[2]))+'\n');
  }catch(error){
    process.stderr.write('Verificação de catálogo recusada: '+(error instanceof Error?error.message:'dados incompatíveis')+'\n');
    process.exitCode=1;
  }
}

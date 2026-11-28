import {validateDisplay} from '../shared/display';
import type {IncognitonImportRow} from '../shared/incogniton-import';
import type {CompatibilityRtc} from '../shared/bridge';
import { validObservation, type Observation } from '../shared/observation';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID, createHash } from 'node:crypto';
import {dirname,resolve} from 'node:path';
import {workspaceMode,type WorkspaceMode} from '../shared/workspace';
import type { Profile, Settings } from '../shared/profiles';
import { normalizeHome } from '../shared/address';
import type { ProxyEndpoint, ProxyView } from '../shared/proxy';
import { validateIdentity, type IdentitySettings } from '../shared/identity';
import {mediaPolicy,nativeMedia} from '../shared/media';
import type { VersionProfile } from '../shared/engine-inventory';

export function profileId(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value))
    throw new Error('Identificador de perfil inválido.');
  return value;
}

function settings(value: unknown): Settings {
  if (!value || typeof value !== 'object') throw new Error('Configurações inválidas.');
  const { name, group, home, tags } = value as Record<string, unknown>;
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 120)
    throw new Error('Informe um nome de até 120 caracteres.');
  if (typeof group !== 'string' || group.trim().length > 120) throw new Error('Grupo inválido.');
  if (tags !== undefined && (typeof tags !== 'string' || tags.length > 512)) throw new Error('Informe até 512 caracteres em tags.');
  return { name: name.trim(), group: group.trim(), home: normalizeHome(home),
    tags: typeof tags === 'string' ? [...new Set(tags.split(',').map(s=>s.trim()).filter(Boolean))].join(', ') : undefined };
}

const columns = 'id, name, "group", home, created, updated, engine';
export class ProfileStore {
  private readonly db: DatabaseSync;

  readonly directory:string;
  constructor(path: string, readonly workspace:WorkspaceMode='normal') {
    workspaceMode(workspace);
    this.directory=dirname(resolve(path));
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000');
    const version = this.db.prepare('PRAGMA user_version').get()?.user_version;
    if (version === 0) {
      this.db.exec(`BEGIN IMMEDIATE;
        CREATE TABLE profiles (
          id TEXT PRIMARY KEY, name TEXT NOT NULL, "group" TEXT NOT NULL, home TEXT NOT NULL,
          created INTEGER NOT NULL, updated INTEGER NOT NULL, deleting INTEGER NOT NULL DEFAULT 0
        ) STRICT;
        PRAGMA user_version=1;
        COMMIT;`);
    } else if (version !== 1 && version !== 2 && version !== 3 && version !== 4 && version !== 5) throw new Error('Versão do banco de perfis incompatível.');
    if (version === 0 || version === 1) this.db.exec(`BEGIN IMMEDIATE;
      ALTER TABLE profiles ADD COLUMN proxy_scheme TEXT;
      ALTER TABLE profiles ADD COLUMN proxy_host TEXT;
      ALTER TABLE profiles ADD COLUMN proxy_port INTEGER;
      ALTER TABLE profiles ADD COLUMN proxy_secret BLOB;
      PRAGMA user_version=2;
      COMMIT;`);
    if (Number(version) < 3) this.db.exec(`BEGIN IMMEDIATE;
      ALTER TABLE profiles ADD COLUMN identity_json TEXT NOT NULL DEFAULT '{"version":1,"mode":"automatic"}';
      PRAGMA user_version=3;
      COMMIT;`);
    if (Number(version) < 4) this.db.exec(`BEGIN IMMEDIATE;
      ALTER TABLE profiles ADD COLUMN engine TEXT NOT NULL DEFAULT 'electron' CHECK(engine IN ('electron','privacy160'));
      PRAGMA user_version=4;
      COMMIT;`);
    if (Number(version) < 5) this.db.exec(`BEGIN IMMEDIATE;
      ALTER TABLE profiles ADD COLUMN observation TEXT;
      PRAGMA user_version=5;
      COMMIT;`);
    this.db.exec(`CREATE TABLE IF NOT EXISTS proxy_library (
      scheme TEXT NOT NULL, host TEXT NOT NULL, port INTEGER NOT NULL,
      PRIMARY KEY(scheme,host,port)
    ) STRICT`);
    this.db.exec('CREATE TABLE IF NOT EXISTS compatibility_profiles (id TEXT PRIMARY KEY, name TEXT NOT NULL, home TEXT NOT NULL, release TEXT NOT NULL) STRICT');
    this.db.exec(`CREATE TABLE IF NOT EXISTS compatibility_rtc (
      id TEXT PRIMARY KEY REFERENCES compatibility_profiles(id) ON DELETE CASCADE,
      mode TEXT NOT NULL CHECK(mode IN ('default','blocked','proxyOnly')), source TEXT,
      CHECK((mode='proxyOnly')=(source IS NOT NULL))
    ) STRICT`);
    this.db.exec('CREATE TABLE IF NOT EXISTS compatibility_full_ua (id TEXT PRIMARY KEY REFERENCES compatibility_profiles(id) ON DELETE CASCADE) STRICT');
    this.db.exec('CREATE TABLE IF NOT EXISTS compatibility_gl_mask (id TEXT PRIMARY KEY REFERENCES compatibility_profiles(id) ON DELETE CASCADE) STRICT');
    this.db.exec('CREATE TABLE IF NOT EXISTS extension_library (id TEXT PRIMARY KEY, name TEXT NOT NULL) STRICT');
    this.db.exec('CREATE TABLE IF NOT EXISTS profile_extension_links (id TEXT REFERENCES profiles(id) ON DELETE CASCADE, extension TEXT REFERENCES extension_library(id) ON DELETE CASCADE, PRIMARY KEY(id,extension)) STRICT');
    this.db.exec(`CREATE TABLE IF NOT EXISTS profile_proxy_standby (
      id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
      scheme TEXT NOT NULL, host TEXT NOT NULL, port INTEGER NOT NULL, secret BLOB
    ) STRICT`);
    this.db.exec(`CREATE TABLE IF NOT EXISTS profile_ip_observer (
      id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE, url TEXT NOT NULL
    ) STRICT`);
    this.db.exec(`CREATE TABLE IF NOT EXISTS profile_route_at_start (
      id TEXT PRIMARY KEY REFERENCES profile_proxy_standby(id) ON DELETE CASCADE,
      mode TEXT NOT NULL CHECK(mode IN ('alternate','failover'))
    ) STRICT`);
    this.db.exec(`CREATE TABLE IF NOT EXISTS profile_route_clock (
      id TEXT PRIMARY KEY REFERENCES profile_route_at_start(id) ON DELETE CASCADE,
      due_ms INTEGER NOT NULL
    ) STRICT`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS disable_route_without_primary AFTER UPDATE OF proxy_scheme,proxy_host,proxy_port ON profiles
      WHEN NEW.proxy_scheme IS NULL OR EXISTS(SELECT 1 FROM profile_proxy_standby s WHERE s.id=NEW.id AND s.scheme=NEW.proxy_scheme AND s.host=NEW.proxy_host AND s.port=NEW.proxy_port)
      BEGIN DELETE FROM profile_route_at_start WHERE id=NEW.id; END`);
    this.db.exec(`CREATE TABLE IF NOT EXISTS profile_rotation_service (
      id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE, origin TEXT NOT NULL
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS forget_rotation_service AFTER UPDATE OF proxy_scheme,proxy_host,proxy_port,proxy_secret ON profiles
    WHEN OLD.proxy_scheme IS NOT NEW.proxy_scheme OR OLD.proxy_host IS NOT NEW.proxy_host OR
         OLD.proxy_port IS NOT NEW.proxy_port OR OLD.proxy_secret IS NOT NEW.proxy_secret
    BEGIN DELETE FROM profile_rotation_service WHERE id=NEW.id; END`);
    this.db.exec(`CREATE TABLE IF NOT EXISTS profile_rotation_backoff (
      id TEXT PRIMARY KEY REFERENCES profile_rotation_service(id) ON DELETE CASCADE, until_ms INTEGER NOT NULL
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS clear_rotation_backoff AFTER UPDATE OF origin ON profile_rotation_service
    WHEN OLD.origin IS NOT NEW.origin BEGIN DELETE FROM profile_rotation_backoff WHERE id=NEW.id; END`);
    this.db.exec(`CREATE TABLE IF NOT EXISTS profile_rotation_tokens (
      id TEXT PRIMARY KEY REFERENCES profile_rotation_service(id) ON DELETE CASCADE, sealed BLOB NOT NULL
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS invalidate_rotation_token AFTER UPDATE OF origin ON profile_rotation_service
    WHEN OLD.origin IS NOT NEW.origin BEGIN DELETE FROM profile_rotation_tokens WHERE id=NEW.id; END`);
    this.db.exec(`CREATE TABLE IF NOT EXISTS profile_https_tabs (
      id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE, sealed BLOB NOT NULL
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS clear_disabled_tab_restore AFTER UPDATE OF identity_json ON profiles
    WHEN NOT EXISTS(SELECT 1 FROM json_each(NEW.identity_json,'$.launchFlags') WHERE value='--restore-last-session')
    BEGIN DELETE FROM profile_https_tabs WHERE id=NEW.id; END`);
    this.db.exec(`CREATE TABLE IF NOT EXISTS profile_shared_lock (
      id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS profile_engine_highwater (
      id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE, engine TEXT NOT NULL, version TEXT NOT NULL
    ) STRICT`);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (!this.db.prepare("SELECT 1 FROM pragma_table_info('profiles') WHERE name='tags'").get())
        this.db.exec("ALTER TABLE profiles ADD COLUMN tags TEXT NOT NULL DEFAULT ''");
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
    this.db.exec(`CREATE TABLE IF NOT EXISTS catalog_references (
      profile TEXT PRIMARY KEY, entry TEXT NOT NULL, digest TEXT NOT NULL, engine_version TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS catalog_window_sizes (
      profile TEXT PRIMARY KEY REFERENCES catalog_references(profile) ON DELETE CASCADE, size TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS experimental_catalog_slot (
      slot INTEGER PRIMARY KEY CHECK(slot=1),
      profile TEXT NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS advanced_catalog_trials (
      slot INTEGER PRIMARY KEY CHECK(slot BETWEEN 1 AND 10),
      profile TEXT NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS release_advanced_trial AFTER DELETE ON profiles
      BEGIN DELETE FROM advanced_catalog_trials WHERE profile=OLD.id; END;
    CREATE TRIGGER IF NOT EXISTS delete_profile_catalog AFTER DELETE ON profiles
      BEGIN DELETE FROM catalog_references WHERE profile=OLD.id; END;
    CREATE TRIGGER IF NOT EXISTS delete_compat_catalog AFTER DELETE ON compatibility_profiles
      BEGIN DELETE FROM catalog_references WHERE profile=OLD.id; END;
    -- Some legacy catalogs leave foreign_keys OFF. Always release the trial
    -- slot when its profile is finally deleted, even without FK cascades.
    CREATE TRIGGER IF NOT EXISTS release_experimental_slot AFTER DELETE ON profiles
      BEGIN DELETE FROM experimental_catalog_slot WHERE profile=OLD.id; END;`);
    // Additive table. Older managers can still open the same catalogue.
    this.db.exec(`CREATE TABLE IF NOT EXISTS profile_media (
      id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
      camera TEXT NOT NULL CHECK(camera IN ('ask','block')),
      microphone TEXT NOT NULL CHECK(microphone IN ('ask','block'))
    ) STRICT`);
  }

  recordCatalog(id:string,receipt:{id:string;sha256:string;version:string;windowSize?:string;trial?:true}){
    // Every verified catalog entry is tracked directly by profile ID below.
    // Legacy trial-slot tables remain readable for existing installations, but
    // must never restrict creation of additional Normal or Advanced profiles.
    // The transaction in create() still guarantees an atomic catalog receipt.
    this.db.prepare('INSERT INTO catalog_references VALUES(?,?,?,?)').run(profileId(id),receipt.id,receipt.sha256,receipt.version);
    if(receipt.windowSize!==undefined){
      validateDisplay({screen:'monitor',scale:null,size:receipt.windowSize,sizeMode:'custom'});
      this.db.prepare('INSERT INTO catalog_window_sizes(profile,size) VALUES(?,?)').run(id,receipt.windowSize);
    }
  }

  /** Update only the catalog reference and identity of a closed existing profile.
   * Existing cookies, userData, proxies and other settings remain untouched.
   * The two changes commit atomically. */
  replaceImportedCatalog(id:string,receipt:{id:string;sha256:string;version:string;windowSize?:string},identity:IdentitySettings){
    const profile=this.get(id);
    if(profile.engine!=='privacy160')throw Error('Fingerprint Studio exige Chromium 160.');
    const approved=validateIdentity(identity);
    this.db.exec('BEGIN IMMEDIATE');
    try{
      this.db.prepare('INSERT INTO catalog_references(profile,entry,digest,engine_version) VALUES(?,?,?,?) ON CONFLICT(profile) DO UPDATE SET entry=excluded.entry,digest=excluded.digest,engine_version=excluded.engine_version')
        .run(profile.id,receipt.id,receipt.sha256,receipt.version);
      this.db.prepare('DELETE FROM catalog_window_sizes WHERE profile=?').run(profile.id);
      if(receipt.windowSize!==undefined){
        validateDisplay({screen:'monitor',scale:null,size:receipt.windowSize,sizeMode:'custom'});
        this.db.prepare('INSERT INTO catalog_window_sizes(profile,size) VALUES(?,?)').run(profile.id,receipt.windowSize);
      }
      this.saveIdentity(profile.id,approved);
      this.db.exec('COMMIT');
    }catch(error){this.db.exec('ROLLBACK');throw error;}
  }

  /** Keep the legacy normal partition byte-for-byte compatible. */
  partition(input:unknown){return 'persist:perfil-'+(this.workspace==='advanced'?'advanced-':'')+profileId(input);}
  bindingId(input:unknown){return (this.workspace==='advanced'?'advanced:':'')+profileId(input);}
  sharedLockId(input:unknown){
    const id=profileId(input);
    if(this.workspace==='normal')return id;
    const bytes=createHash('sha256').update('studio:advanced:'+id).digest().subarray(0,16);
    bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
    const h=bytes.toString('hex');
    return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
  }
  compatibilityProfiles(release:string){
    return this.db.prepare('SELECT p.id,name,home,(SELECT entry FROM catalog_references WHERE profile=p.id) AS reference,(SELECT size FROM catalog_window_sizes WHERE profile=p.id) AS windowSize,g.id IS NOT NULL AS mask,u.id IS NOT NULL AS full,r.mode,r.source FROM compatibility_profiles p LEFT JOIN compatibility_rtc r ON r.id=p.id LEFT JOIN compatibility_gl_mask g ON g.id=p.id LEFT JOIN compatibility_full_ua u ON u.id=p.id WHERE release=? ORDER BY name,p.id').all(release)
      .map(row=>({id:String(row.id),name:String(row.name),home:String(row.home),windowSize:row.windowSize?String(row.windowSize):undefined,catalogReference:row.reference?String(row.reference):undefined,maskWebgl:!!row.mask,fullUserAgent:!!row.full,rtc:(row.mode==='proxyOnly'?{mode:'proxyOnly',source:String(row.source)}:{mode:row.mode??'inherit'}) as CompatibilityRtc}));
  }
  compatibilityRoutes(){
    return this.db.prepare('SELECT id,name FROM profiles WHERE deleting=0 AND proxy_scheme IS NOT NULL ORDER BY name,id').all()
      .map(row=>({id:String(row.id),name:String(row.name)}));
  }
  setCompatibilityRtc(id:string,rtc:CompatibilityRtc){
    if(rtc.mode==='inherit')this.db.prepare('DELETE FROM compatibility_rtc WHERE id=?').run(id);
    else this.db.prepare('INSERT INTO compatibility_rtc VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET mode=excluded.mode,source=excluded.source')
      .run(id,rtc.mode,rtc.mode==='proxyOnly'?rtc.source:null);
  }
  setCompatibilityMask(id:string,mask:boolean){
    if(mask)this.db.prepare('INSERT OR IGNORE INTO compatibility_gl_mask VALUES(?)').run(id);
    else this.db.prepare('DELETE FROM compatibility_gl_mask WHERE id=?').run(id);
  }
  setCompatibilityPrecision(id:string,full:boolean){
    if(full)this.db.prepare('INSERT OR IGNORE INTO compatibility_full_ua VALUES(?)').run(id);
    else this.db.prepare('DELETE FROM compatibility_full_ua WHERE id=?').run(id);
  }
  newCompatibilityProfile(name:unknown,home:unknown,release:string,full:boolean,mask=false,rtc:CompatibilityRtc={mode:'inherit'},receipt?:{id:string;sha256:string;version:string;windowSize?:string}){
    const validated=settings({name,home,group:''});
    const id=randomUUID();
    this.db.exec('SAVEPOINT create_compatibility_profile');
    try{
      this.db.prepare('INSERT INTO compatibility_profiles VALUES(?,?,?,?)').run(id,validated.name,validated.home,release);
      if(receipt)this.recordCatalog(id,receipt);
      this.setCompatibilityRtc(id,rtc);
      if(mask)this.setCompatibilityMask(id,true);
      if(full)this.setCompatibilityPrecision(id,true);
      this.db.exec('RELEASE create_compatibility_profile');
    }catch(error){this.db.exec('ROLLBACK TO create_compatibility_profile; RELEASE create_compatibility_profile');throw error;}
    return id;
  }
  extensionLibrary(profile?:unknown){
    const id=profile===undefined?'':this.get(profile).id;
    return this.db.prepare('SELECT l.id,l.name,p.id IS NOT NULL AS assigned FROM extension_library l LEFT JOIN profile_extension_links p ON p.extension=l.id AND p.id=? ORDER BY l.name,l.id')
      .all(id).map(row=>({id:String(row.id),name:String(row.name),assigned:!!row.assigned}));
  }
  registerExtension(id:unknown,name:unknown){
    if(typeof id!=='string'||!/^[a-p]{32}$/.test(id)||typeof name!=='string'||!name.trim()||name.trim().length>100)throw Error('Informe o ID de 32 letras da loja e um nome de até 100 caracteres.');
    this.db.prepare('INSERT INTO extension_library VALUES(?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name').run(id,name.trim());
  }
  forgetExtension(id:unknown){
    if(typeof id!=='string'||!/^[a-p]{32}$/.test(id))throw Error('ID de extensão inválido.');
    const result=this.db.prepare('DELETE FROM extension_library WHERE id=? AND NOT EXISTS (SELECT 1 FROM profile_extension_links WHERE extension=?)').run(id,id);
    if(!result.changes)throw Error('Referência ausente ou atribuída a um perfil. Remova as atribuições antes de excluir.');
  }
  assignExtensions(profile:unknown,ids:unknown){
    const row=this.get(profile);
    if(row.engine!=='privacy160')throw Error('Atribuição de extensões exige Chromium 160.');
    const id=row.id;
    if(!Array.isArray(ids)||ids.length>128||ids.some(value=>typeof value!=='string'||!/^[a-p]{32}$/.test(value)))throw Error('Seleção de extensões inválida.');
    this.db.exec('SAVEPOINT extension_selection');
    try{
      this.db.prepare('DELETE FROM profile_extension_links WHERE id=?').run(id);
      const put=this.db.prepare('INSERT INTO profile_extension_links VALUES(?,?)');
      for(const value of new Set(ids))put.run(id,value);
      this.db.exec('RELEASE extension_selection');
    }catch(error){this.db.exec('ROLLBACK TO extension_selection; RELEASE extension_selection');throw error;}
  }
  importEndpoints(endpoints:ProxyEndpoint[]){
    const insert=this.db.prepare('INSERT INTO proxy_library VALUES(?,?,?) ON CONFLICT DO NOTHING');
    this.db.exec('SAVEPOINT import_endpoints');
    try{
      for(const item of endpoints)insert.run(item.scheme,item.host,item.port);
      this.db.exec('RELEASE import_endpoints');
    }catch(error){this.db.exec('ROLLBACK TO import_endpoints; RELEASE import_endpoints');throw error;}
    return this.proxyLibrary();
  }
  proxyLibrary():ProxyEndpoint[] {
    return this.db.prepare('SELECT scheme,host,port FROM proxy_library ORDER BY host,port,scheme')
      .all().map(row=>({scheme:row.scheme as ProxyEndpoint['scheme'],host:String(row.host),port:Number(row.port)}));
  }
  changeProxyLibrary(endpoint:ProxyEndpoint, action:unknown) {
    if(action!=='remember' && action!=='forget') throw Error('Operação de biblioteca inválida.');
    const sql=action==='remember' ? 'INSERT INTO proxy_library VALUES(?,?,?) ON CONFLICT DO NOTHING'
      : 'DELETE FROM proxy_library WHERE scheme=? AND host=? AND port=?';
    this.db.prepare(sql).run(endpoint.scheme,endpoint.host,endpoint.port);
    return this.proxyLibrary();
  }

  previousReadback(id:string) {
    const row=this.db.prepare('SELECT observation FROM profiles WHERE id=? AND deleting=0').get(profileId(id));
    if (!row?.observation) return undefined;
    const previous:unknown=JSON.parse(String(row.observation));
    return validObservation(previous) ? previous.readback : undefined;
  }

  recordObservation(id: string, value: unknown) {
    if (!validObservation(value)) throw new Error('Leitura inválida.');
    this.db.prepare('UPDATE profiles SET observation=? WHERE id=? AND deleting=0').run(JSON.stringify(value),profileId(id));
  }

  list(): (Profile & { observation: Observation | null; catalogReference?:string })[] {
    return this.db.prepare("SELECT " + columns + ", tags, (SELECT entry FROM catalog_references WHERE profile=profiles.id) AS catalogReference, EXISTS(SELECT 1 FROM profile_shared_lock WHERE id=profiles.id) AS sharedLock, CASE WHEN EXISTS(SELECT 1 FROM profile_route_clock WHERE id=profiles.id) THEN 'hourly' ELSE COALESCE((SELECT mode FROM profile_route_at_start WHERE id=profiles.id),'manual') END AS startupRoute, (SELECT url FROM profile_ip_observer WHERE id=profiles.id) AS ipObserver" + ', observation FROM profiles WHERE deleting=0').all().map(row => ({
      ...row as unknown as Profile, catalogReference:typeof row.catalogReference==='string'?row.catalogReference:undefined,sharedLock:!!row.sharedLock, observation: row.observation ? JSON.parse(String(row.observation)) as Observation : null
    }));
  }
  get(input: unknown): Profile {
    const row = this.db.prepare('SELECT ' + columns + ', tags FROM profiles WHERE deleting=0 AND id=?').get(profileId(input));
    if (!row) throw new Error('Perfil indisponível.');
    return row as unknown as Profile;
  }
  create(input: unknown, configure?: (id:string)=>void): string {
    const { name, group, home, tags } = settings(input);
    const engine = (input as Settings).engine ?? 'privacy160';
    if (engine !== 'privacy160') throw new Error('Novos perfis exigem Chromium 160.0.8176.0.');
    const id = randomUUID();
    const time = Date.now();
    const pin = (input as Settings).requiredChromium;
    const identity = validateIdentity(pin === undefined ? {version:1,mode:'automatic'} : {
      version:1,mode:'manual',languages:[],webRTC:'inherit',referenceTimeZone:null,pinnedVersion:pin
    });
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('INSERT INTO profiles (' + columns + ', identity_json,tags) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(id,name,group,home,time,time,engine,JSON.stringify(identity),tags ?? '');
      configure?.(id);
      this.db.exec('COMMIT');
    } catch(error) { this.db.exec('ROLLBACK'); throw error; }
    return id;
  }
  /** Adds imported metadata in one transaction; never overwrites or reads existing sessions. */
  importIncogniton(rows:IncognitonImportRow[]):{created:number;skipped:number;ids:string[]}{
    if(this.workspace!=='normal')throw Error('A importação Incogniton está disponível somente no Modo Normal.');
    if(!Array.isArray(rows)||!rows.length||rows.length>500)throw Error('Importe de 1 a 500 perfis.');
    // Revalidate at trust boundary even when invoked only by the local main process.
    const validated=rows.map(row=>{
      const profile=settings({name:row.name,group:row.group,home:'',tags:''});
      const identity=validateIdentity(row.identity);
      // CSV rows with native defaults legitimately use automatic identity.

      return {profile,identity};
    });
    const known=new Set(this.db.prepare('SELECT name FROM profiles WHERE deleting=0').all()
      .map(r=>String(r.name).trim().toLocaleLowerCase('pt-BR')));
    const ids:string[]=[];
    let skipped=0;
    this.db.exec('BEGIN IMMEDIATE');
    try{
      const insert=this.db.prepare('INSERT INTO profiles ('+columns+', identity_json,tags) VALUES (?,?,?,?,?,?,?,?,?)');
      for(const row of validated){
        const key=row.profile.name.toLocaleLowerCase('pt-BR');
        if(known.has(key)){skipped++;continue;}
        known.add(key);
        const id=randomUUID(),now=Date.now();
        insert.run(id,row.profile.name,row.profile.group,'',now,now,'privacy160',
          JSON.stringify(row.identity),'');
        ids.push(id);
      }
      this.db.exec('COMMIT');
    }catch(error){this.db.exec('ROLLBACK');throw error;}
    return {created:ids.length,skipped,ids};
  }

  edit(id: unknown, value: unknown) {
    const current = this.get(id);
    if ((value as Settings)?.engine !== undefined && (value as Settings).engine !== current.engine)
      throw new Error('O motor é definido na criação do perfil.');
    const { name, group, home, tags } = settings(value);
    this.db.prepare('UPDATE profiles SET name=?, "group"=?, home=?, tags=COALESCE(?,tags), updated=? WHERE id=?')
      .run(name, group, home, tags ?? null, Date.now(), current.id);
  }
  duplicate(id: unknown): string {
    const source = this.get(id);
    if(this.db.prepare('SELECT profile FROM experimental_catalog_slot WHERE profile=?').get(source.id) ||
       this.db.prepare('SELECT profile FROM advanced_catalog_trials WHERE profile=?').get(source.id))
      throw Error('Não é possível duplicar um perfil com fingerprint ampliada.');
    if(source.engine!=='privacy160')throw Error('Dados de perfil legado preservados. Crie um novo perfil Chromium 160.');
    const copy = randomUUID();
    const now = Date.now();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare(`INSERT INTO profiles (id,name,"group",home,created,updated,proxy_scheme,proxy_host,proxy_port,identity_json,engine,tags)
      SELECT ?,?,"group",home,?,?,proxy_scheme,proxy_host,proxy_port,identity_json,engine,tags FROM profiles WHERE id=?`)
      .run(copy, source.name.slice(0, 112) + ' (cópia)', now, now, source.id);
      this.db.prepare('INSERT INTO profile_proxy_standby(id,scheme,host,port) SELECT ?,scheme,host,port FROM profile_proxy_standby WHERE id=?')
        .run(copy,source.id);
      this.db.prepare('INSERT INTO profile_ip_observer SELECT ?,url FROM profile_ip_observer WHERE id=?').run(copy,source.id);
      this.db.prepare('INSERT INTO profile_route_at_start SELECT ?,mode FROM profile_route_at_start WHERE id=?').run(copy,source.id);
      this.db.prepare('INSERT INTO profile_route_clock SELECT ?,? FROM profile_route_clock WHERE id=?').run(copy,now+3600000,source.id);
      this.db.prepare('INSERT INTO profile_shared_lock SELECT ? FROM profile_shared_lock WHERE id=?').run(copy,source.id);
      this.db.prepare('INSERT INTO profile_extension_links SELECT ?,extension FROM profile_extension_links WHERE id=?').run(copy,source.id);
      this.db.prepare('INSERT INTO catalog_references SELECT ?,entry,digest,engine_version FROM catalog_references WHERE profile=?').run(copy,source.id);
      this.db.prepare('INSERT INTO catalog_window_sizes SELECT ?,size FROM catalog_window_sizes WHERE profile=?').run(copy,source.id);
      this.db.prepare('INSERT INTO profile_media SELECT ?,camera,microphone FROM profile_media WHERE id=?').run(copy,source.id);
      this.db.exec('COMMIT');
    } catch(error){this.db.exec('ROLLBACK');throw error;}
    return copy;
  }
  media(id:unknown) {
    const profile=this.get(id);
    if(profile.engine!=='privacy160')throw Error('As permissões de mídia exigem um perfil Chromium 160.');
    return mediaPolicy(this.db.prepare('SELECT camera,microphone FROM profile_media WHERE id=?').get(profile.id)??nativeMedia);
  }
  saveMedia(id:string,input:unknown) {
    const next=mediaPolicy(input);
    this.media(id);
    this.db.prepare('INSERT INTO profile_media VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET camera=excluded.camera,microphone=excluded.microphone')
      .run(id,next.camera,next.microphone);
  }
  identity(id: unknown) {
    const row = this.db.prepare('SELECT identity_json, proxy_scheme FROM profiles WHERE id=? AND deleting=0').get(profileId(id));
    if (!row) throw new Error('Perfil indisponível.');
    try {
      return { requested: validateIdentity(JSON.parse(String(row.identity_json))), proxied: row.proxy_scheme !== null };
    } catch { throw new Error('Identidade salva inválida. Revise as preferências do perfil.'); }
  }
  saveIdentity(id: string, settings: IdentitySettings) {
    const result = this.db.prepare('UPDATE profiles SET observation=NULL,identity_json=?,updated=? WHERE id=? AND deleting=0')
      .run(JSON.stringify(settings), Date.now(), profileId(id));
    if (!result.changes) throw new Error('Perfil indisponível.');
  }
  proxyViews(): Map<string, ProxyView> {
    const rows = this.db.prepare(`SELECT id, proxy_scheme AS scheme, proxy_host AS host, proxy_port AS port,
      proxy_secret IS NOT NULL AS authenticated FROM profiles WHERE deleting=0 AND proxy_scheme IS NOT NULL`).all();
    return new Map(rows.map(row => [String(row.id), { scheme: row.scheme as ProxyView['scheme'],
      host: String(row.host), port: Number(row.port), authenticated: Boolean(row.authenticated) }]));
  }
  readProxy(id: string, route:'active'|'standby'='active') {
    const row = route==='standby'
      ? this.db.prepare('SELECT scheme,host,port,secret FROM profile_proxy_standby WHERE id=?').get(profileId(id))
      : this.db.prepare(`SELECT proxy_scheme AS scheme,proxy_host AS host,proxy_port AS port,
      proxy_secret AS secret FROM profiles WHERE id=? AND deleting=0`).get(profileId(id));
    if (!row && route==='standby')return null;
    if (!row) throw new Error('Perfil indisponível.');
    return row.scheme === null ? null : { endpoint: { scheme: row.scheme as ProxyEndpoint['scheme'], host: String(row.host), port: Number(row.port) },
      secret: row.secret === null ? null : Buffer.from(row.secret as Uint8Array) };
  }
  standby(id:string):ProxyView|null {
    const row=this.db.prepare('SELECT scheme,host,port,secret IS NOT NULL AS authenticated FROM profile_proxy_standby WHERE id=?').get(profileId(id));
    return row && {scheme:row.scheme as ProxyView['scheme'],host:String(row.host),port:Number(row.port),authenticated:!!row.authenticated} || null;
  }
  ipObserver(id:string):string|undefined {
    return this.db.prepare('SELECT url FROM profile_ip_observer WHERE id=?').get(profileId(id))?.url as string|undefined;
  }
  savedTabs(id:string):Buffer|undefined {
    const row=this.db.prepare('SELECT sealed FROM profile_https_tabs WHERE id=?').get(profileId(id));
    return row ? Buffer.from(row.sealed as Uint8Array) : undefined;
  }
  saveTabs(id:string,sealed:Buffer|null) {
    if(sealed===null) this.db.prepare('DELETE FROM profile_https_tabs WHERE id=?').run(profileId(id));
    else this.db.prepare('INSERT INTO profile_https_tabs VALUES(?,?) ON CONFLICT(id) DO UPDATE SET sealed=excluded.sealed').run(profileId(id),sealed);
  }
  sharedLock(id:string) {
    return !!this.db.prepare('SELECT 1 FROM profile_shared_lock WHERE id=?').get(profileId(id));
  }
  setSharedLock(id:string,enabled:boolean) {
    this.db.prepare(enabled?'INSERT OR IGNORE INTO profile_shared_lock VALUES(?)':'DELETE FROM profile_shared_lock WHERE id=?').run(profileId(id));
  }
  versionInventory(): VersionProfile[] {
    // Query only version information and the profile label; do not expose other preferences.
    return this.db.prepare(`SELECT p.name,p."group",p.engine,p.identity_json,h.engine AS recordedEngine,h.version AS recordedVersion
      FROM profiles p LEFT JOIN profile_engine_highwater h ON h.id=p.id WHERE p.deleting=0 ORDER BY p.name COLLATE NOCASE`).all().map(row=>{
      let pin:string|null=null, invalid=false;
      try {
        const identity=validateIdentity(JSON.parse(String(row.identity_json)));
        if(identity.mode==='manual')pin=identity.pinnedVersion??null;
      } catch {invalid=true;}
      return {name:String(row.name),group:String(row.group),engine:row.engine as VersionProfile['engine'],pin,invalid,
        recordedEngine:row.recordedEngine===null?null:String(row.recordedEngine),
        recordedVersion:row.recordedVersion===null?null:String(row.recordedVersion)};
    });
  }
  checkEngine(id:string,engine:string,current:string,lastVersion?:string) {
    const versionParts=(value:string)=>{
      if(!/^\d{1,7}(?:\.\d{1,7}){3}$/.test(value))throw Error('Versão: registro de versão inválido.');
      return value.split('.').map(Number);
    };
    const parts=versionParts(current);
    const highest=this.db.prepare('SELECT engine,version FROM profile_engine_highwater WHERE id=?').get(profileId(id));
    if(highest && highest.engine!==engine)throw Error('Versão: armazenamento vinculado a outro motor.');
    for(const previous of [highest?.version,lastVersion]){
      if(previous===undefined)continue;
      const stored=versionParts(String(previous));
      const first=stored.findIndex((v,i)=>v!==parts[i]);
      if(first>=0 && stored[first]>parts[first])
        throw Error('Versão: o armazenamento já foi usado com Chromium '+previous+'. Abertura com '+current+' recusada.');
    }
    if(highest?.version!==current)this.db.prepare('INSERT INTO profile_engine_highwater VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version').run(id,engine,current);
  }
  rotationOrigin(id:string) {
    return this.db.prepare('SELECT origin FROM profile_rotation_service WHERE id=?').get(profileId(id))?.origin as string|undefined;
  }
  rotationToken(id:string){
    const row=this.db.prepare('SELECT sealed FROM profile_rotation_tokens WHERE id=?').get(profileId(id));
    return row?Buffer.from(row.sealed as Uint8Array):null;
  }
  saveRotationToken(id:string,origin:string,token:Buffer|null){
    if(this.rotationOrigin(id)!==origin)throw Error('O endpoint mudou. Abra novamente a configuração.');
    if(!token)this.db.prepare('DELETE FROM profile_rotation_tokens WHERE id=?').run(id);
    else this.db.prepare('INSERT INTO profile_rotation_tokens VALUES(?,?) ON CONFLICT(id) DO UPDATE SET sealed=excluded.sealed').run(id,token);
  }
  rotationWait(id:string) {
    const row=this.db.prepare('SELECT until_ms FROM profile_rotation_backoff WHERE id=?').get(profileId(id));
    return row ? Math.max(0,Math.ceil((Number(row.until_ms)-Date.now())/1000)) : 0;
  }
  deferRotation(id:string,origin:string,until:number) {
    this.db.prepare(`INSERT INTO profile_rotation_backoff(id,until_ms)
      SELECT id,? FROM profile_rotation_service WHERE id=? AND origin=?
      ON CONFLICT(id) DO UPDATE SET until_ms=MAX(until_ms,excluded.until_ms)`).run(until,profileId(id),origin);
  }
  setRotationOrigin(id:string, origin:string|null) {
    if (origin===null) this.db.prepare('DELETE FROM profile_rotation_service WHERE id=?').run(profileId(id));
    else this.db.prepare('INSERT INTO profile_rotation_service VALUES(?,?) ON CONFLICT(id) DO UPDATE SET origin=excluded.origin').run(profileId(id),origin);
  }
  setIpObserver(id:string,url:string|null){
    if(url===null)this.db.prepare('DELETE FROM profile_ip_observer WHERE id=?').run(profileId(id));
    else this.db.prepare('INSERT INTO profile_ip_observer VALUES(?,?) ON CONFLICT(id) DO UPDATE SET url=excluded.url').run(profileId(id),url);
  }
  startupRoute(id:string):import('../shared/proxy').StartupRoute {
    if(this.rotationDeadline(id)!==undefined)return 'hourly';
    return this.db.prepare('SELECT mode FROM profile_route_at_start WHERE id=?').get(profileId(id))?.mode as 'alternate'|'failover'|undefined ?? 'manual';
  }
  rotationDeadline(id:string) {
    return this.db.prepare('SELECT due_ms FROM profile_route_clock WHERE id=?').get(profileId(id))?.due_ms as number|undefined;
  }
  setStartupRoute(id:string,mode:unknown) {
    if(mode==='manual'){
      this.db.prepare('DELETE FROM profile_route_at_start WHERE id=?').run(profileId(id));
      return;
    }
    if(mode!=='failover' && mode!=='alternate' && mode!=='hourly')throw Error('Política de rota desconhecida.');
    const active=this.readProxy(id)?.endpoint,reserve=this.standby(id);
    if(!active || !reserve || (active.scheme===reserve.scheme && active.host===reserve.host && active.port===reserve.port))
      throw Error('Configure duas rotas diferentes.');
    this.db.exec('SAVEPOINT startup_route');
    try {
      this.db.prepare('INSERT INTO profile_route_at_start VALUES(?,?) ON CONFLICT(id) DO UPDATE SET mode=excluded.mode').run(id,mode==='hourly'?'alternate':mode);
      if(mode==='hourly')this.db.prepare('INSERT OR IGNORE INTO profile_route_clock VALUES(?,?)').run(id,Date.now()+3600000);
      else this.db.prepare('DELETE FROM profile_route_clock WHERE id=?').run(id);
      this.db.exec('RELEASE startup_route');
    } catch(e){this.db.exec('ROLLBACK TO startup_route; RELEASE startup_route');throw e;}
  }
  writeStandby(id:string,endpoint:ProxyEndpoint,secret:Buffer|null){
    this.db.prepare('INSERT INTO profile_proxy_standby(id,scheme,host,port,secret) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET scheme=excluded.scheme,host=excluded.host,port=excluded.port,secret=excluded.secret')
          .run(id,endpoint.scheme,endpoint.host,endpoint.port,secret);
  }
  updateStandby(id:string,action:'remember'|'switch'|'forget') {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const current=this.readProxy(id);
      if(action==='forget') this.db.prepare('DELETE FROM profile_proxy_standby WHERE id=?').run(id);
      else {
        if(!current) throw Error('Configure um proxy ativo.');
        const saved=this.db.prepare('SELECT scheme,host,port,secret FROM profile_proxy_standby WHERE id=?').get(id);
        if(action==='switch' && (!saved || (saved.scheme===current.endpoint.scheme && saved.host===current.endpoint.host && saved.port===current.endpoint.port)))
          throw Error('Cadastre um endereço de reserva diferente da rota ativa.');
        if(action==='remember')this.setStartupRoute(id,'manual');
        this.writeStandby(id,current.endpoint,current.secret);
        if(action==='switch' && saved) this.writeProxy(id,
          {scheme:saved.scheme as ProxyEndpoint['scheme'],host:String(saved.host),port:Number(saved.port)},
          saved.secret===null?null:Buffer.from(saved.secret as Uint8Array));
        if(action==='switch')this.db.prepare('UPDATE profile_route_clock SET due_ms=? WHERE id=?').run(Date.now()+3600000,id);
      }
      this.db.exec('COMMIT');
    } catch(e){this.db.exec('ROLLBACK');throw e;}
    return this.standby(id);
  }
  writeProxy(id: string, endpoint: ProxyEndpoint | null, encrypted: Buffer | null) {
    const result = this.db.prepare(`UPDATE profiles SET observation=NULL,proxy_scheme=?,proxy_host=?,proxy_port=?,proxy_secret=?,updated=?
      WHERE id=? AND deleting=0`).run(endpoint?.scheme ?? null, endpoint?.host ?? null, endpoint?.port ?? null,
      encrypted, Date.now(), profileId(id));
    if (!result.changes) throw new Error('Perfil indisponível.');
  }
  markDeleting(id: string) {
    this.db.prepare('UPDATE profiles SET deleting=1 WHERE id=?').run(profileId(id));
  }
  deletingExternal(id: string) {
    return this.db.prepare('SELECT engine FROM profiles WHERE id=? AND deleting=1').get(profileId(id))?.engine === 'privacy160';
  }
  pending(): string[] {
    return this.db.prepare('SELECT id FROM profiles WHERE deleting=1').all().map(row => profileId(row.id));
  }
  finishDeletion(id: string) {
    this.db.prepare('DELETE FROM profiles WHERE deleting=1 AND id=?').run(profileId(id));
  }
  close() { this.db.close(); }
}

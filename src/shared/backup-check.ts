export interface BackupCheck {entries:number;checkedAt:string;}
/** Only the verifier's success count is returned. Paths, archive data and stderr are never returned. */
export function parseBackupVerification(stdout:string,checkedAt:string):BackupCheck{
 const lines=stdout.trim().split(/\r?\n/).filter(Boolean);
 if(lines.length!==1)throw Error('Resultado de verificação inesperado.');
 const match=lines[0].match(/^MN_BACKUP_VERIFIED:([0-9]{1,12})$/);
 if(!match)throw Error('A cópia não foi confirmada.');
 const entries=Number(match[1]);if(!Number.isSafeInteger(entries)||entries<1)throw Error('A cópia não contém entradas verificadas.');
 return {entries,checkedAt};
}

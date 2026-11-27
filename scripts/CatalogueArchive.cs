using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Collections.Generic;
using System.Security.Cryptography;

// Format 1. Every record is sealed by Windows for CurrentUser. Chaining the
// entropy to the preceding ciphertext binds the order, boundaries and final marker.
public static class CatalogueArchive {
    static readonly byte[] Magic = Encoding.ASCII.GetBytes("MNCAT01\n");
    const int Chunk = 1024 * 1024;
    static readonly string[] Roots = {
        "perfis.sqlite", "perfis.sqlite-wal", "perfis.sqlite-journal", "Local State",
        "Preferences", "Partitions", "chromium160-profiles", "compatibility-profiles",
        "workspaces", "workspace-view.json", "studio-gallery", "managed-engines"
    };
    static readonly UTF8Encoding Utf8 = new UTF8Encoding(false, true);

    static string Extended(string path) {
        path=Path.GetFullPath(path);
        return path.StartsWith(@"\\") ? @"\\?\UNC\"+path.Substring(2) : @"\\?\"+path;
    }

    public static void PlainPath(string path) {
        for (string current = Path.GetFullPath(path); current != null; current = Path.GetDirectoryName(current)) {
            try {
                if ((File.GetAttributes(current) & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("A operação exige pastas e arquivos locais sem redirecionamento.");
            } catch (FileNotFoundException) {} catch (DirectoryNotFoundException) {}
        }
    }

    sealed class Records : IDisposable {
        readonly Stream stream;
        readonly SHA256 hash = SHA256.Create();
        byte[] entropy;
        public Records(Stream stream, bool writing) {
            this.stream = stream;
            if (writing) {
                stream.Write(Magic, 0, Magic.Length);
                entropy = new byte[32];
                using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(entropy);
                stream.Write(entropy, 0, entropy.Length);
            } else {
                if (!ReadExactly(Magic.Length).SequenceEqual(Magic)) throw new InvalidDataException("Formato de cópia desconhecido.");
                entropy = ReadExactly(32);
            }
        }
        byte[] ReadExactly(int size) {
            byte[] buffer = new byte[size];
            for (int offset=0; offset<size;) {
                int read=stream.Read(buffer,offset,size-offset);
                if(read==0) throw new EndOfStreamException("Cópia incompleta.");
                offset+=read;
            }
            return buffer;
        }
        public void Write(byte kind, byte[] data, int length) {
            var plain = new byte[length+1];
            plain[0]=kind;
            if(length>0) Buffer.BlockCopy(data,0,plain,1,length);
            var cipher=ProtectedData.Protect(plain,entropy,DataProtectionScope.CurrentUser);
            Array.Clear(plain,0,plain.Length);
            stream.Write(BitConverter.GetBytes(cipher.Length),0,4);
            stream.Write(cipher,0,cipher.Length);
            entropy=hash.ComputeHash(cipher);
        }
        public byte[] Next() {
            int size=BitConverter.ToInt32(ReadExactly(4),0);
            if(size<1 || size>Chunk+65536) throw new InvalidDataException("Bloco inválido.");
            var cipher=ReadExactly(size);
            var plain=ProtectedData.Unprotect(cipher,entropy,DataProtectionScope.CurrentUser);
            entropy=hash.ComputeHash(cipher);
            if(plain.Length<1 || plain.Length>Chunk+1) throw new InvalidDataException("Bloco inválido.");
            return plain;
        }
        public void Dispose(){hash.Dispose();}
    }

    public static void Create(string catalog, string output) {
        PlainPath(catalog);
        catalog=Extended(catalog);
        output=Extended(output);
        if(!File.Exists(Path.Combine(catalog,"perfis.sqlite"))) throw new IOException("Catálogo de perfis ausente.");
        using(var file=new FileStream(output,FileMode.CreateNew,FileAccess.Write,FileShare.None))
        using(var records=new Records(file,true)) {
            byte[] buffer=new byte[Chunk];
            foreach(var name in Roots) {
                string path=Path.Combine(catalog,name);
                try { File.GetAttributes(path); }
                catch(FileNotFoundException){ continue; }
                catch(DirectoryNotFoundException){ continue; }
                WritePath(records,catalog,name,buffer);
            }
            records.Write(0,null,0);
            file.Flush(true);
        }
    }
    static void WritePath(Records records,string root,string relative,byte[] buffer) {
        string path=Path.Combine(root,relative);
        var attributes=File.GetAttributes(path);
        if((attributes&FileAttributes.ReparsePoint)!=0) throw new IOException("Um perfil contém um vínculo de arquivo. A cópia foi interrompida.");
        byte[] name=Utf8.GetBytes(relative);
        if((attributes&FileAttributes.Directory)!=0) {
            records.Write(1,name,name.Length);
            foreach(var child in Directory.EnumerateFileSystemEntries(path))
                WritePath(records,root,Path.Combine(relative,Path.GetFileName(child)),buffer);
        } else {
            records.Write(2,name,name.Length);
            using(var input=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read)) {
                int count;
                while((count=input.Read(buffer,0,buffer.Length))!=0) records.Write(3,buffer,count);
            }
            records.Write(4,null,0);
        }
    }
    static string Relative(byte[] record) {
        string path=Utf8.GetString(record,1,record.Length-1);
        var parts=path.Split('\\');
        if(!Roots.Contains(parts[0],StringComparer.OrdinalIgnoreCase) ||
           parts.Any(p=>p.Length==0 || p.EndsWith(".") || p.EndsWith(" ") ||
               p.IndexOfAny(Path.GetInvalidFileNameChars())>=0 ||
               System.Text.RegularExpressions.Regex.IsMatch(p,@"^(CON|PRN|AUX|NUL|COM[0-9¹²³]|LPT[0-9¹²³])(\.|$)",System.Text.RegularExpressions.RegexOptions.IgnoreCase)))
            throw new InvalidDataException("Caminho inválido na cópia.");
        return path;
    }
    // Destination, when supplied, must be an empty, newly created staging directory.
    public static int Read(string archive,string destination) {
        archive=Extended(archive);
        if(destination!=null) destination=Extended(destination);
        if(destination!=null && Directory.EnumerateFileSystemEntries(destination).Any()) throw new IOException("A preparação exige uma pasta vazia.");
        using(var file=new FileStream(archive,FileMode.Open,FileAccess.Read,FileShare.Read))
        using(var records=new Records(file,false)) {
            var names=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            bool inFile=false,hasDatabase=false;
            FileStream output=null;
            try {
                while(true) {
                    var record=records.Next();
                    byte kind=record[0];
                    if(kind==0 && !inFile && hasDatabase && record.Length==1 && file.Position==file.Length) return names.Count;
                    if(!inFile && (kind==1 || kind==2)) {
                        string relative=Relative(record);
                        if(!names.Add(relative)) throw new InvalidDataException("Entrada repetida.");
                        hasDatabase|=(kind==2 && relative=="perfis.sqlite");
                        inFile=kind==2;
                        if(destination!=null) {
                            string path=Path.Combine(destination,relative);
                            if(inFile) output=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None);
                            else Directory.CreateDirectory(path);
                        }
                    } else if(inFile && kind==3) {
                        if(output!=null) output.Write(record,1,record.Length-1);
                        Array.Clear(record,0,record.Length);
                    } else if(inFile && kind==4 && record.Length==1) {
                        if(output!=null){output.Flush(true);output.Dispose();output=null;}
                        inFile=false;
                    } else throw new InvalidDataException("Sequência inválida na cópia.");
                }
            } finally {if(output!=null)output.Dispose();}
        }
    }
}

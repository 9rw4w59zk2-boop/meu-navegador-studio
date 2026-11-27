"""Empacota a central Windows no laboratório sem redistribuir os motores instalados."""
import ctypes
import struct
from ctypes import wintypes
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import uuid

root = Path(__file__).resolve().parents[1]
brand = json.loads((root / 'resources/branding/windows.json').read_text(encoding='utf8'))
assets = root / 'dist'
package = json.loads((root / 'package.json').read_text(encoding='utf8'))


def verify_icon(exe, icon):
    data = icon.read_bytes()
    reserved, kind, count = struct.unpack_from('<HHH', data)
    if (reserved, kind) != (0, 1) or not count:
        raise ValueError('ICO inválido')
    api = ctypes.WinDLL('kernel32', use_last_error=True)
    api.LoadLibraryExW.argtypes = [wintypes.LPCWSTR, wintypes.HANDLE, wintypes.DWORD]
    api.LoadLibraryExW.restype = wintypes.HMODULE
    handle = api.LoadLibraryExW(str(exe), None, 2)
    if not handle:
        raise ctypes.WinError(ctypes.get_last_error())
    pointer = ctypes.c_void_p
    api.FindResourceW.argtypes = [pointer, pointer, pointer]
    api.FindResourceW.restype = pointer
    api.LoadResource.argtypes = [pointer, pointer]
    api.LoadResource.restype = pointer
    api.LockResource.argtypes = [pointer]
    api.LockResource.restype = pointer
    api.SizeofResource.argtypes = [pointer, pointer]
    api.SizeofResource.restype = wintypes.DWORD
    api.FreeLibrary.argtypes = [pointer]

    def resource(kind, index):
        found = api.FindResourceW(handle, index, kind)
        if not found:
            raise ValueError('Recurso de ícone ausente no executável')
        address = api.LockResource(api.LoadResource(handle, found))
        if not address:
            raise ctypes.WinError(ctypes.get_last_error())
        return ctypes.string_at(address, api.SizeofResource(handle, found))

    try:
        # Electron's main group icon is the first numeric RT_GROUP_ICON.
        names = []
        callback = ctypes.WINFUNCTYPE(wintypes.BOOL, pointer, pointer, pointer, ctypes.c_ssize_t)
        enumerate_name = callback(lambda module, kind, name, param: names.append(name) is None)
        api.EnumResourceNamesW.argtypes = [pointer, pointer, callback, ctypes.c_ssize_t]
        if not api.EnumResourceNamesW(handle, 14, enumerate_name, 0) or not names:
            raise ValueError('Grupo de ícones ausente')
        group = resource(14, names[0])
        if group[:6] != data[:6]:
            raise ValueError('O grupo do executável diverge do ICO')
        for i in range(count):
            size, offset = struct.unpack_from('<II', data, 6 + i*16 + 8)
            index, = struct.unpack_from('<H', group, 6 + i*14 + 12)
            if resource(3, index) != data[offset:offset+size]:
                raise ValueError('Uma resolução do ícone diverge do original')
        print(f'{count} imagens do ICO conferidas no executável.')
    finally:
        api.FreeLibrary(handle)


def main():
    cache = Path(os.environ['LOCALAPPDATA']) / 'electron-builder/Cache/winCodeSign'
    candidates = list(cache.glob('*/rcedit-x64.exe'))
    tool = next((p for p in candidates if hashlib.sha256(p.read_bytes()).hexdigest() ==
                 'ab53500d556fd824636621bca7dbecd8583ba181891c3e9efdcf16b72a28b0cd'), None)
    if not tool:
        raise SystemExit('Instale a ferramenta rcedit-x64 compatível do winCodeSign no cache do electron-builder.')
    release = root / 'release'
    release.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=release) as temp:
        stage = Path(temp) / 'bundle'
        shutil.copytree(root / 'node_modules/electron/dist', stage)
        exe = stage / brand['executable']
        (stage / 'electron.exe').rename(exe)
        subprocess.run([tool, exe, '--set-icon', assets / 'Meu-Navegador.ico',
                        '--set-version-string', 'ProductName', brand['name'],
                        '--set-version-string', 'FileDescription', brand['name'],
                        '--set-version-string', 'OriginalFilename', exe.name], check=True)
        verify_icon(exe, assets / 'Meu-Navegador.ico')
        app = stage / 'resources/app'
        app.mkdir()
        (app / 'package.json').write_text(json.dumps({k:package[k] for k in ('name','productName','version','main')}),
                                          encoding='utf8')
        names = ['main.cjs','preload.cjs','inspector-preload.cjs','credential-input.cjs','normal-agent.js',
                 'start.js','ui.js','inspector.js','frame.js','worker.js','Ahem.ttf','Meu-Navegador.ico',
                 'index.html','inspector.html','frame.html','credentials.html','start.html','style.css',
                 'workspace.css','inspector.css','compat-app.js','compat-index.html','compat-pintura.js']
        (app / 'dist').mkdir()
        for name in names + (['rtc-lab.exe'] if (assets / 'rtc-lab.exe').is_file() else []):
            shutil.copy2(assets / name, app / 'dist' / name)
        shutil.copytree(root / 'resources', app / 'resources')
        shutil.copytree(root / 'scripts', app / 'scripts', ignore=shutil.ignore_patterns('__pycache__'))
        shutil.copytree(root / 'node_modules/playwright-core', app / 'node_modules/playwright-core')
        # The four lab engine directories are independently verified by the manager.
        # Keep them outside the package and avoid copying profiles or checkpoint data.
        runtimes = app / 'runtime'
        runtimes.mkdir()
        for name in ('Privacy160','Privacy160-normal','Privacy160-normal-rg','Privacy160-normal-metadata','Privacy160-normal-clipped','Privacy160-native-info'):
            engine = root / 'runtime' / name
            if engine.is_dir():
                subprocess.run(['powershell.exe','-NoProfile','-NonInteractive','-Command',
                                '$ErrorActionPreference="Stop";New-Item -ItemType Junction -Path $env:MN_LINK -Target $env:MN_ENGINE | Out-Null'],
                               env={**os.environ,'MN_LINK':str(runtimes / name),'MN_ENGINE':str(engine)},check=True)
        dest = release / ('beta-' + uuid.uuid4().hex[:12])
        stage.rename(dest)
    print(dest / brand['executable'])


if __name__ == '__main__':
    main()

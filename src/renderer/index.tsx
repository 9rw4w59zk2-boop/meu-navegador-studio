import { useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { ProfileList } from './ProfileList';
import type { Desktop, Runtime } from '../shared/bridge';

declare global { interface Window { desktop: Desktop } }

function App() {
  const [runtime, setRuntime] = useState<Runtime>();
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    window.desktop.runtime().then(setRuntime).catch(() => {
      setMessage('Falha na comunicação com o aplicativo. Feche e abra a janela novamente.');
      setFailed(true);
    });
  }, []);

  async function navigate(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFailed(false);
    setMessage('Conectando ao site…');
    try {
      const result = await window.desktop.openHttps(address.trim());
      setMessage(result.ok ? 'Site aberto em uma nova janela.' : result.message);
      setFailed(!result.ok);
    } catch {
      setMessage('Falha na comunicação com o aplicativo.');
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return <div className="workspace">

    <main>
      <ProfileList runtime={runtime}>
      <><details className="temporary"><summary>Navegação temporária</summary>
      <form onSubmit={navigate}>
        <label htmlFor="address">Endereço do site</label>
        <div className="address-row"><input id="address" required autoComplete="off"
          placeholder="https://exemplo.com" spellCheck={false} value={address}
          onChange={event => setAddress(event.target.value)} />
          <button disabled={busy || !runtime}>{busy ? 'Abrindo…' : 'Abrir site'} <span aria-hidden="true">↗</span></button></div>
        <p role="status" className={failed ? 'error' : 'status'}>{message}</p>
      </form></details>
      <section className="runtime" aria-labelledby="runtime-title"><h2 id="runtime-title">Ambiente em execução</h2>
        <dl>{Object.entries({ Chromium: runtime?.chromium, Electron: runtime?.electron, 'Node.js': runtime?.node })
          .map(([name, version]) => <div key={name}><dt>{name}</dt><dd>{version ?? '…'}</dd></div>)}</dl>
      </section></></ProfileList>
    </main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<App />);

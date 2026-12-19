// TBINSTALLER-1: Desktop (Mac/Windows/Linux) installer screen, rebuilt.
// One job: connect to a TV, then install a .wgt/.tpk (file, drag and drop, or GitHub repo).
import { useContext, useState, useEffect } from 'preact/hooks';
import { GlobalStateContext } from '../components/ClientContext.jsx';
import { useTranslation } from 'react-i18next';
import { Events } from '../components/WebSocketClient.js';
import TBLogo from '../assets/tizenbrew.svg';

const LAST_IP_KEY = 'tbi.lastTvIp';
const SIGN_IN_URL = 'https://account.samsung.com/mobile/account/check.do?serviceID=v285zxnl3h&actionID=StartOAuth2&accessToken=Y&redirect_uri=http://localhost:4794/signin/callback';
const BUSY_STATES = ['installStatus.fetching', 'installStatus.resigning', 'installStatus.parsing', 'installStatus.installing'];

function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => resolve(String(e.target.result).split(',')[1]);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

function isPackage(name) {
    return /\.(wgt|tpk)$/i.test(name || '');
}

function Card({ title, children }) {
    return (
        <section className="rounded-2xl bg-slate-900/80 ring-1 ring-white/10 p-5 shadow-xl">
            {title && <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">{title}</h2>}
            {children}
        </section>
    );
}

function Button({ children, onClick, disabled, variant = 'primary', type = 'button' }) {
    const styles = variant === 'primary'
        ? 'bg-indigo-500 hover:bg-indigo-400 text-white'
        : 'bg-slate-800 hover:bg-slate-700 text-slate-100 ring-1 ring-white/10';
    return (
        <button
            type={type}
            onClick={onClick}
            disabled={disabled}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${styles}`}
        >
            {children}
        </button>
    );
}

export default function Desktop() {
    const { state, dispatch } = useContext(GlobalStateContext);
    const { t } = useTranslation();
    const { connectedToTV, qrCodeShow, error } = state.sharedData;
    const status = state.sharedData.state;
    const client = state.client;

    const [ip, setIp] = useState(() => localStorage.getItem(LAST_IP_KEY) || '');
    const [connecting, setConnecting] = useState(false);
    const [repo, setRepo] = useState('');
    const [dragging, setDragging] = useState(false);
    const [signInOpened, setSignInOpened] = useState(false);

    const busy = BUSY_STATES.indexOf(status) !== -1;
    const ready = client && client.socket && client.socket.readyState === WebSocket.OPEN;

    // Connection attempt finished (success or error) -> stop the spinner.
    useEffect(() => { setConnecting(false); }, [connectedToTV, error.message]);
    useEffect(() => { if (!qrCodeShow) setSignInOpened(false); }, [qrCodeShow]);

    function connect(e) {
        if (e) e.preventDefault();
        const target = ip.trim();
        if (!target || !ready) return;
        localStorage.setItem(LAST_IP_KEY, target);
        dispatch({ type: 'SET_ERROR', payload: { message: null, disappear: false } });
        setConnecting(true);
        client.send({ type: Events.ConnectToTV, payload: target });
    }

    function installRepo(name) {
        if (!name || !ready) return;
        client.send({ type: Events.InstallPackage, payload: { url: name } });
    }

    async function installFile(file) {
        if (!file || !ready) return;
        if (!isPackage(file.name)) {
            dispatch({ type: 'SET_ERROR', payload: { message: `"${file.name}" is not a .wgt or .tpk package.`, disappear: true } });
            return;
        }
        const base64 = await readFileAsBase64(file);
        client.send({ type: Events.InstallFile, payload: base64 });
    }

    function onPick(e) {
        const file = e.target.files && e.target.files[0];
        // Reset so picking the same file again (e.g. after Samsung sign-in) still fires.
        e.target.value = '';
        installFile(file);
    }

    function onDrop(e) {
        e.preventDefault();
        setDragging(false);
        installFile(e.dataTransfer.files && e.dataTransfer.files[0]);
    }

    function submitRepo(e) {
        e.preventDefault();
        installRepo(repo.trim());
    }

    return (
        <div className="min-h-screen bg-gradient-to-b from-slate-950 to-slate-900 text-slate-100 text-sm"
            onDragOver={(e) => { e.preventDefault(); if (connectedToTV) setDragging(true); }}
            onDragLeave={(e) => { if (e.target === e.currentTarget) setDragging(false); }}
            onDrop={(e) => { if (connectedToTV) onDrop(e); else e.preventDefault(); }}>

            <header className="flex items-center justify-between px-6 py-4 border-b border-white/5">
                <div className="flex items-center gap-3">
                    <img src={TBLogo} className="h-8 w-auto" />
                    <span className="font-semibold">TizenBrew Installer</span>
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-400">
                    <span className={`h-2 w-2 rounded-full ${connectedToTV ? 'bg-emerald-400' : ready ? 'bg-amber-400' : 'bg-red-500'}`} />
                    {connectedToTV ? `Connected to ${ip}` : ready ? 'Not connected' : 'Installer service offline'}
                </div>
            </header>

            <main className="max-w-xl mx-auto px-6 py-8 flex flex-col gap-5">
                {error.message && (
                    <div role="alert" className="flex items-start gap-3 rounded-xl bg-red-500/10 ring-1 ring-red-500/30 text-red-300 p-4">
                        <span className="flex-1 whitespace-pre-wrap">{t(error.message, error.args)}</span>
                        <button className="text-red-300/70 hover:text-red-200" aria-label="Dismiss"
                            onClick={() => dispatch({ type: 'SET_ERROR', payload: { message: null, disappear: false } })}>✕</button>
                    </div>
                )}

                {status && (
                    <div className={`flex items-center gap-3 rounded-xl p-4 ring-1 ${status === 'installStatus.installed' ? 'bg-emerald-500/10 ring-emerald-500/30 text-emerald-300' : 'bg-indigo-500/10 ring-indigo-500/30 text-indigo-200'}`}>
                        {busy && <span className="h-4 w-4 rounded-full border-2 border-current border-t-transparent animate-spin" />}
                        <span>{t(status)}</span>
                    </div>
                )}

                <Card title="1 · TV">
                    <form className="flex gap-2" onSubmit={connect}>
                        <input
                            type="text"
                            value={ip}
                            onInput={(e) => setIp(e.target.value)}
                            placeholder="TV IP address, e.g. 192.168.1.2"
                            className="flex-1 px-3 py-2 rounded-lg bg-slate-800 ring-1 ring-white/10 focus:ring-indigo-400 outline-none"
                        />
                        <Button type="submit" disabled={!ip.trim() || !ready || connecting} variant={connectedToTV ? 'secondary' : 'primary'}>
                            {connecting ? 'Connecting…' : connectedToTV ? 'Reconnect' : 'Connect'}
                        </Button>
                    </form>
                    <p className="mt-3 text-xs text-slate-500">
                        On the TV: Apps → type 12345 → Developer mode On, Host PC IP = this computer's IP, then restart the TV.
                    </p>
                </Card>

                <div className={connectedToTV ? '' : 'opacity-40 pointer-events-none select-none'}>
                    <Card title="2 · Install">
                        <label className={`flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed p-8 cursor-pointer transition-colors ${dragging ? 'border-indigo-400 bg-indigo-500/10' : 'border-white/10 hover:border-white/25'}`}>
                            <input type="file" accept=".wgt,.tpk" className="hidden" onChange={onPick} disabled={busy} />
                            <span className="font-semibold">Drop a .wgt or .tpk here</span>
                            <span className="text-xs text-slate-400">or click to choose a file</span>
                        </label>

                        <form className="flex gap-2 mt-4" onSubmit={submitRepo}>
                            <input
                                type="text"
                                value={repo}
                                onInput={(e) => setRepo(e.target.value)}
                                placeholder="GitHub repo, e.g. reisxd/TizenBrew"
                                className="flex-1 px-3 py-2 rounded-lg bg-slate-800 ring-1 ring-white/10 focus:ring-indigo-400 outline-none"
                            />
                            <Button type="submit" variant="secondary" disabled={!/^[^/\s]+\/[^/\s]+$/.test(repo.trim()) || busy}>Install</Button>
                        </form>

                        <div className="flex flex-wrap gap-2 mt-4">
                            <Button onClick={() => installRepo('reisxd/TizenBrew')} disabled={busy}>{t('installer.installTB')}</Button>
                            <Button variant="secondary" onClick={() => installRepo('reisxd/TizenBrewInstaller')} disabled={busy}>{t('installer.installTBI')}</Button>
                        </div>
                    </Card>
                </div>
            </main>

            {qrCodeShow && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-6">
                    <div className="max-w-md w-full rounded-2xl bg-slate-900 ring-1 ring-white/10 p-6 shadow-2xl">
                        <h3 className="text-lg font-bold mb-2">{t('resigning.resigningRequired')}</h3>
                        <p className="text-slate-300 mb-5 whitespace-pre-line">{t('resigning.resigningRequiredPCDesc')}</p>
                        {signInOpened && (
                            <p className="text-xs text-slate-400 mb-4 flex items-center gap-2">
                                <span className="h-3 w-3 rounded-full border-2 border-current border-t-transparent animate-spin" />
                                Waiting for sign-in. The install continues automatically once the certificate is created.
                            </p>
                        )}
                        <div className="flex gap-2 justify-end">
                            <Button variant="secondary" onClick={() => dispatch({ type: 'SET_QR_CODE', payload: false })}>Cancel</Button>
                            <Button onClick={() => { window.open(SIGN_IN_URL, '_blank'); setSignInOpened(true); }}>
                                {t('resigning.resigningRequiredOpenAuthButton')}
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

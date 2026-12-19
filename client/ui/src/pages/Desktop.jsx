// TBINSTALLER-1: the Mac app's only screen. Connect to a TV, then install a .wgt/.tpk.
import { useContext, useState, useEffect } from 'preact/hooks';
import { GlobalStateContext } from '../components/ClientContext.jsx';
import { useTranslation } from 'react-i18next';
import { Events } from '../components/WebSocketClient.js';

const LAST_IP_KEY = 'tbi.lastTvIp';
const SIGN_IN_URL = 'https://account.samsung.com/mobile/account/check.do?serviceID=v285zxnl3h&actionID=StartOAuth2&accessToken=Y&redirect_uri=http://localhost:4794/signin/callback';
const BUSY_STATES = ['installStatus.fetching', 'installStatus.resigning', 'installStatus.parsing', 'installStatus.installing'];
const IP_RE = /^\d{1,3}(\.\d{1,3}){3}$/;
const REPO_RE = /^[^/\s]+\/[^/\s]+$/;
const drag = { WebkitAppRegion: 'drag' };
const noDrag = { WebkitAppRegion: 'no-drag' };

function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => resolve(String(e.target.result).split(',')[1]);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

const isPackage = (name) => /\.(wgt|tpk)$/i.test(name || '');

function Spinner({ className = 'h-4 w-4' }) {
    return <span className={`${className} inline-block rounded-full border-2 border-current border-t-transparent animate-spin`} />;
}

function Button({ children, onClick, disabled, kind = 'primary', type = 'button' }) {
    const look = {
        primary: 'bg-white text-black hover:bg-white/90',
        quiet: 'bg-white/[0.06] text-white/90 hover:bg-white/[0.1]',
    }[kind];
    return (
        <button type={type} onClick={onClick} disabled={disabled} style={noDrag}
            className={`h-9 px-4 rounded-lg text-[13px] font-medium transition active:scale-[0.98] disabled:opacity-30 disabled:pointer-events-none ${look}`}>
            {children}
        </button>
    );
}

function Field(props) {
    return (
        <input {...props} spellcheck={false} autocomplete="off" style={noDrag}
            className="h-9 flex-1 min-w-0 px-3 rounded-lg bg-white/[0.05] ring-1 ring-white/10 focus:ring-white/40 outline-none text-[13px] placeholder:text-white/30 transition" />
    );
}

export default function Desktop() {
    const { state, dispatch } = useContext(GlobalStateContext);
    const { t } = useTranslation();
    const { connectedToTV, qrCodeShow, error } = state.sharedData;
    const status = state.sharedData.state;
    const client = state.client;

    const [ip, setIp] = useState(() => localStorage.getItem(LAST_IP_KEY) || '');
    const [connectedIp, setConnectedIp] = useState('');
    const [connecting, setConnecting] = useState(false);
    const [repo, setRepo] = useState('');
    const [dragging, setDragging] = useState(false);
    const [waitingForSignIn, setWaitingForSignIn] = useState(false);
    const [lastFile, setLastFile] = useState('');

    const busy = BUSY_STATES.indexOf(status) !== -1;
    const ready = !!(client && client.socket && client.socket.readyState === WebSocket.OPEN);
    const done = status === 'installStatus.installed';
    const canInstall = connectedToTV && !busy;

    // A connect attempt ends with either a result or an error.
    useEffect(() => { setConnecting(false); }, [connectedToTV, error.message]);
    useEffect(() => { if (!qrCodeShow) setWaitingForSignIn(false); }, [qrCodeShow]);
    useEffect(() => {
        if (window.tbiDesktop) window.tbiDesktop.onSignInClosed(() => setWaitingForSignIn(false));
    }, []);
    // Reconnect automatically to the last TV once the service is up.
    useEffect(() => { if (ready && IP_RE.test(ip.trim()) && !connectedToTV) connect(); }, [ready]);

    const clearError = () => dispatch({ type: 'SET_ERROR', payload: { message: null, disappear: false } });

    function connect(e) {
        if (e) e.preventDefault();
        const target = ip.trim();
        if (!target || !ready) return;
        localStorage.setItem(LAST_IP_KEY, target);
        clearError();
        setConnecting(true);
        setConnectedIp(target);
        client.send({ type: Events.ConnectToTV, payload: target });
    }

    function installRepo(name) {
        if (!name || !ready || !canInstall) return;
        clearError();
        setLastFile(name);
        client.send({ type: Events.InstallPackage, payload: { url: name } });
    }

    async function installFile(file) {
        if (!file || !ready || !canInstall) return;
        if (!isPackage(file.name)) {
            dispatch({ type: 'SET_ERROR', payload: { message: `“${file.name}” isn’t a .wgt or .tpk package.`, disappear: true } });
            return;
        }
        clearError();
        setLastFile(file.name);
        client.send({ type: Events.InstallFile, payload: await readFileAsBase64(file) });
    }

    function onPick(e) {
        const file = e.target.files && e.target.files[0];
        e.target.value = ''; // picking the same file again must still fire
        installFile(file);
    }

    function onDrop(e) {
        e.preventDefault();
        setDragging(false);
        if (canInstall) installFile(e.dataTransfer.files && e.dataTransfer.files[0]);
    }

    const dot = connectedToTV ? 'bg-emerald-400' : connecting ? 'bg-amber-400 animate-pulse' : 'bg-white/25';
    const label = connectedToTV ? connectedIp : connecting ? 'Connecting…' : ready ? 'No TV' : 'Starting…';

    return (
        <div className="h-screen flex flex-col bg-[#0b0d12] text-white antialiased select-none"
            style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif' }}
            onDragOver={(e) => { e.preventDefault(); if (canInstall) setDragging(true); }}
            onDragLeave={(e) => { if (!e.relatedTarget) setDragging(false); }}
            onDrop={onDrop}>

            {/* Title bar (traffic lights sit on the left) */}
            <header style={drag} className="relative h-[52px] shrink-0 flex items-center justify-end px-4 border-b border-white/[0.06]">
                <span className="absolute left-1/2 -translate-x-1/2 text-[13px] font-semibold text-white/80">TizenBrew Installer</span>
                <span className="flex items-center gap-2 text-[12px] text-white/50">
                    <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />{label}
                </span>
            </header>

            <main className="flex-1 overflow-auto px-6 py-6 flex flex-col gap-6">
                {/* TV */}
                <section>
                    <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/40 mb-2">Television</h2>
                    <form className="flex gap-2" onSubmit={connect}>
                        <Field value={ip} onInput={(e) => setIp(e.target.value)} placeholder="TV IP address  ·  192.168.1.20" />
                        <Button type="submit" kind={connectedToTV ? 'quiet' : 'primary'} disabled={!ip.trim() || !ready || connecting}>
                            {connecting ? <Spinner className="h-3.5 w-3.5" /> : connectedToTV ? 'Reconnect' : 'Connect'}
                        </Button>
                    </form>
                    {!connectedToTV && (
                        <p className="mt-2 text-[12px] leading-relaxed text-white/35">
                            On the TV: Apps → enter <span className="text-white/60">12345</span> → Developer mode On, Host PC IP = this Mac’s IP, then restart the TV.
                        </p>
                    )}
                </section>

                {/* Install */}
                <section className={`flex-1 flex flex-col transition-opacity ${connectedToTV ? '' : 'opacity-30 pointer-events-none'}`}>
                    <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/40 mb-2">Install</h2>

                    <label style={noDrag}
                        className={`relative flex-1 min-h-[180px] flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed cursor-pointer transition
                            ${dragging ? 'border-white/60 bg-white/[0.06]' : 'border-white/15 hover:border-white/30 hover:bg-white/[0.02]'}
                            ${busy ? 'pointer-events-none' : ''}`}>
                        <input type="file" accept=".wgt,.tpk" className="hidden" onChange={onPick} disabled={!canInstall} />
                        {busy ? (
                            <>
                                <Spinner className="h-6 w-6 text-white/70" />
                                <span className="text-[13px] font-medium mt-1">{t(status)}</span>
                                <span className="text-[12px] text-white/40 max-w-[80%] truncate">{lastFile}</span>
                            </>
                        ) : done ? (
                            <>
                                <span className="h-9 w-9 rounded-full bg-emerald-400/15 text-emerald-300 flex items-center justify-center text-lg">✓</span>
                                <span className="text-[13px] font-medium">Installed</span>
                                <span className="text-[12px] text-white/40 max-w-[80%] truncate">{lastFile} — drop another to continue</span>
                            </>
                        ) : (
                            <>
                                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-white/40">
                                    <path d="M12 16V4m0 0l-4 4m4-4l4 4M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2" strokeLinecap="round" strokeLinejoin="round" />
                                </svg>
                                <span className="text-[13px] font-medium">Drop a .wgt or .tpk</span>
                                <span className="text-[12px] text-white/40">or click to choose</span>
                            </>
                        )}
                    </label>

                    <form className="flex gap-2 mt-3" onSubmit={(e) => { e.preventDefault(); installRepo(repo.trim()); }}>
                        <Field value={repo} onInput={(e) => setRepo(e.target.value)} placeholder="Or a GitHub repo  ·  owner/name" />
                        <Button type="submit" kind="quiet" disabled={!REPO_RE.test(repo.trim()) || !canInstall}>Install</Button>
                    </form>

                    <div className="flex gap-2 mt-3">
                        <Button kind="quiet" onClick={() => installRepo('reisxd/TizenBrew')} disabled={!canInstall}>{t('installer.installTB')}</Button>
                        <Button kind="quiet" onClick={() => installRepo('reisxd/TizenBrewInstaller')} disabled={!canInstall}>{t('installer.installTBI')}</Button>
                    </div>
                </section>
            </main>

            {/* Errors */}
            {error.message && (
                <div role="alert" style={noDrag}
                    className="mx-6 mb-6 flex items-start gap-3 rounded-xl bg-red-500/10 ring-1 ring-red-400/25 px-4 py-3 text-[12.5px] text-red-200 select-text">
                    <span className="flex-1 whitespace-pre-wrap leading-relaxed">{t(error.message, error.args)}</span>
                    <button className="text-red-200/60 hover:text-red-100" aria-label="Dismiss" onClick={clearError}>✕</button>
                </div>
            )}

            {/* Samsung sign-in (Tizen 7+ needs a Samsung certificate, created once) */}
            {qrCodeShow && (
                <div style={noDrag} className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-6">
                    <div className="w-full max-w-sm rounded-2xl bg-[#16181f] ring-1 ring-white/10 p-6 shadow-2xl">
                        <h3 className="text-[15px] font-semibold mb-1.5">Sign in to Samsung</h3>
                        <p className="text-[12.5px] leading-relaxed text-white/55 mb-5">
                            Tizen 7 and newer TVs only run apps signed with your Samsung certificate. Sign in once and the install continues by itself.
                        </p>
                        {waitingForSignIn && (
                            <p className="mb-5 flex items-center gap-2 text-[12px] text-white/50">
                                <Spinner className="h-3 w-3" /> Waiting for sign-in…
                            </p>
                        )}
                        <div className="flex gap-2 justify-end">
                            <Button kind="quiet" onClick={() => dispatch({ type: 'SET_QR_CODE', payload: false })}>Cancel</Button>
                            <Button onClick={() => { window.open(SIGN_IN_URL, '_blank'); setWaitingForSignIn(true); }}>
                                {waitingForSignIn ? 'Reopen sign-in' : 'Sign in'}
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

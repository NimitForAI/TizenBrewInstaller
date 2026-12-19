// Next Installer — the Mac app's only screen.
// Three places: Install (connect + install), Set up TV (step-by-step guide), Help (fixes for common problems).
import { useContext, useState, useEffect, useRef } from 'preact/hooks';
import { GlobalStateContext } from '../components/ClientContext.jsx';
import { useTranslation } from 'react-i18next';
import { Events } from '../components/WebSocketClient.js';

const LAST_IP_KEY = 'next.lastTvIp';
const SEEN_GUIDE_KEY = 'next.seenGuide';
const SIGN_IN_URL = 'https://account.samsung.com/mobile/account/check.do?serviceID=v285zxnl3h&actionID=StartOAuth2&accessToken=Y&redirect_uri=http://localhost:4794/signin/callback';
const STAGES = ['installStatus.fetching', 'installStatus.resigning', 'installStatus.parsing', 'installStatus.installing'];
const STAGE_LABEL = { 'installStatus.fetching': 'Preparing', 'installStatus.resigning': 'Signing', 'installStatus.parsing': 'Reading package', 'installStatus.installing': 'Installing on TV' };
const IP_RE = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const REPO_RE = /^[\w.-]+\/[\w.-]+$/;
const drag = { WebkitAppRegion: 'drag' };
const noDrag = { WebkitAppRegion: 'no-drag' };
const isPackage = (name) => /\.(wgt|tpk)$/i.test(name || '');

function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = (e) => resolve(String(e.target.result).split(',')[1]);
        r.onerror = () => reject(r.error);
        r.readAsDataURL(file);
    });
}

/* ───────────── primitives ───────────── */

const Icon = {
    install: <path d="M12 3v12m0 0l-4.5-4.5M12 15l4.5-4.5M4.5 15.5v2A2.5 2.5 0 007 20h10a2.5 2.5 0 002.5-2.5v-2" />,
    tv: <><rect x="3" y="4.5" width="18" height="12" rx="2" /><path d="M8.5 20h7M12 16.5V20" /></>,
    help: <><circle cx="12" cy="12" r="8.5" /><path d="M9.6 9.4a2.5 2.5 0 014.8.9c0 1.7-2.4 2.2-2.4 3.7M12 17h.01" /></>,
    check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
    chevron: <path d="M9 6l6 6-6 6" />,
    box: <><path d="M3.5 7.5L12 3l8.5 4.5v9L12 21l-8.5-4.5z" /><path d="M3.5 7.5L12 12l8.5-4.5M12 12v9" /></>,
    github: <path d="M12 3a9 9 0 00-2.85 17.54c.45.08.62-.2.62-.43v-1.6c-2.5.54-3.03-1.06-3.03-1.06-.41-1.04-1-1.32-1-1.32-.82-.56.06-.55.06-.55.9.06 1.38.93 1.38.93.8 1.38 2.11.98 2.62.75.08-.58.32-.98.57-1.2-2-.23-4.1-1-4.1-4.45 0-.98.35-1.79.93-2.42-.1-.23-.4-1.14.08-2.38 0 0 .76-.24 2.48.93a8.6 8.6 0 014.5 0c1.72-1.17 2.48-.93 2.48-.93.49 1.24.18 2.15.09 2.38.58.63.92 1.44.92 2.42 0 3.46-2.1 4.22-4.11 4.44.32.28.61.83.61 1.67v2.48c0 .24.16.52.62.43A9 9 0 0012 3z" />,
    alert: <><path d="M12 8.5v4.5M12 16.5h.01" /><path d="M10.3 4.2L2.8 17.5A2 2 0 004.5 20.5h15a2 2 0 001.7-3L13.7 4.2a2 2 0 00-3.4 0z" /></>,
    x: <path d="M6.5 6.5l11 11m0-11l-11 11" />,
    key: <><circle cx="8" cy="15" r="3.5" /><path d="M10.5 12.5L20 3m-3 3l2.5 2.5M14.5 8.5L17 11" /></>,
};

function Svg({ name, size = 18, className = '', stroke = 1.6 }) {
    const fill = name === 'github';
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" className={className}
            fill={fill ? 'currentColor' : 'none'} stroke={fill ? 'none' : 'currentColor'}
            strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">{Icon[name]}</svg>
    );
}

function Spinner({ size = 16, className = '' }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" className={`animate-spin ${className}`}>
            <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.5" />
            <path d="M21 12a9 9 0 00-9-9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
    );
}

function Button({ children, onClick, disabled, kind = 'primary', type = 'button', className = '' }) {
    const look = {
        primary: 'text-white bg-gradient-to-b from-[#7c6cff] to-[#5b4ce6] shadow-[0_1px_0_0_rgba(255,255,255,0.25)_inset,0_6px_20px_-6px_rgba(110,90,255,0.7)] hover:brightness-110',
        quiet: 'text-white/85 bg-white/[0.06] ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.1]',
        ghost: 'text-white/60 hover:text-white hover:bg-white/[0.06]',
    }[kind];
    return (
        <button type={type} onClick={onClick} disabled={disabled} style={noDrag}
            className={`h-9 px-4 inline-flex items-center justify-center gap-2 rounded-[10px] text-[13px] font-medium transition-all duration-150 active:scale-[0.97] disabled:opacity-35 disabled:pointer-events-none ${look} ${className}`}>
            {children}
        </button>
    );
}

function Field({ icon, invalid, ...props }) {
    return (
        <div style={noDrag} className={`group h-10 flex-1 min-w-0 flex items-center gap-2.5 px-3 rounded-[10px] bg-black/25 ring-1 ring-inset transition
            ${invalid ? 'ring-red-400/50' : 'ring-white/[0.09] focus-within:ring-[#7c6cff]/70 focus-within:bg-black/35'}`}>
            {icon && <Svg name={icon} size={16} className="text-white/35 group-focus-within:text-white/70 shrink-0" />}
            <input {...props} spellcheck={false} autocomplete="off" autocapitalize="off"
                className="flex-1 min-w-0 bg-transparent outline-none text-[13px] text-white placeholder:text-white/30 font-[450]" />
        </div>
    );
}

function Card({ children, className = '' }) {
    return (
        <section className={`rounded-2xl bg-white/[0.035] ring-1 ring-inset ring-white/[0.07] shadow-[0_1px_0_0_rgba(255,255,255,0.04)_inset] ${className}`}>
            {children}
        </section>
    );
}

function Kbd({ children }) {
    return <span className="inline-flex items-center px-1.5 h-[18px] rounded-[5px] bg-white/[0.08] ring-1 ring-inset ring-white/10 text-[11px] font-semibold text-white/85 tabular-nums">{children}</span>;
}

/* ───────────── content ───────────── */

const GUIDE = [
    {
        title: 'Put the TV and this Mac on the same network',
        body: <>Both must be on the same Wi-Fi or router. Guest networks and VPNs on the Mac usually block the connection — turn them off while installing.</>,
    },
    {
        title: 'Find this Mac’s IP address',
        body: <>Open <b>System Settings → Wi-Fi</b>, click <b>Details…</b> next to your network, and note the <b>IP address</b> (for example <code>192.168.1.15</code>). On Ethernet, use <b>System Settings → Network → Ethernet</b>.</>,
    },
    {
        title: 'Turn on Developer Mode on the TV',
        body: <>Press <b>Home</b> on the remote and open <b>Apps</b>. On the Apps screen, type <Kbd>1</Kbd> <Kbd>2</Kbd> <Kbd>3</Kbd> <Kbd>4</Kbd> <Kbd>5</Kbd> with the remote’s number pad (on remotes without numbers, press the <b>123</b> button to show one). Switch <b>Developer mode</b> to <b>On</b>, enter the Mac’s IP from step 2 as <b>Host PC IP</b>, then press <b>OK</b>.</>,
    },
    {
        title: 'Restart the TV properly',
        body: <>Developer Mode only takes effect after a full restart. Hold the <b>Power</b> button on the remote until the Samsung logo appears (about 5 seconds) — a normal off/on is not enough. When it’s back, the Apps screen shows <b>Developer Mode</b> at the top.</>,
    },
    {
        title: 'Find the TV’s IP address',
        body: <>On the TV go to <b>Settings → General (or Connection) → Network → Network Status → IP Settings</b>. Copy the <b>IP address</b> into the Install tab and press <b>Connect</b>.</>,
    },
    {
        title: '2023 and newer TVs: sign in to Samsung once',
        body: <>Tizen 7+ TVs only run apps signed with your own Samsung certificate. The first time you install, Next Installer asks you to sign in to your Samsung account, creates the certificate, and finishes the install by itself. You won’t be asked again on this Mac.</>,
    },
];

const HELP = [
    {
        q: 'Connect does nothing or fails',
        a: <>Check that Developer Mode is On and the <b>Host PC IP</b> on the TV matches this Mac’s current IP — it changes when the Mac reconnects to Wi-Fi. Re-enter it, then hold <b>Power</b> to restart the TV. Also disable VPNs and make sure macOS didn’t block incoming connections (<b>System Settings → Network → Firewall</b>).</>,
    },
    {
        q: 'The 12345 code doesn’t open anything',
        a: <>You must be on the <b>Apps</b> screen itself, not a submenu. On some 2022+ models the panel appears only after selecting the Apps tile and waiting a second. If your TV is a Samsung Smart Monitor, the code is entered the same way from <b>Apps</b>.</>,
    },
    {
        q: 'Install failed with a signature or certificate error',
        a: <>Your TV needs a Samsung-signed package. Sign in when asked — if you cancelled, just install again. If you changed Samsung accounts or reset the TV, remove the saved certificate by reinstalling and signing in again.</>,
    },
    {
        q: 'Samsung sign-in window is blank or loops',
        a: <>Close the sign-in window and press <b>Sign in</b> again. If your account uses two-step verification, approve the prompt on your phone. Sign-in needs internet access on the Mac, not the TV.</>,
    },
    {
        q: 'Installed, but I can’t find the app',
        a: <>New apps appear at the end of the <b>Apps</b> row and under <b>Apps → Settings (gear) → Downloaded apps</b>. Some TVs need you to leave and reopen the Apps screen first.</>,
    },
    {
        q: 'Developer Mode turned itself off',
        a: <>Firmware updates and factory resets switch it off. Repeat steps 3–4 in <b>Set up TV</b>. Installed apps keep working.</>,
    },
    {
        q: 'Which files can I install?',
        a: <>Samsung packages: <code>.wgt</code> (web apps) and <code>.tpk</code> (native apps), or any GitHub repo that publishes a <code>.wgt</code> in its releases. LG <code>.ipk</code> files only work on LG webOS TVs.</>,
    },
];

/* ───────────── views ───────────── */

function GuideView({ onDone }) {
    return (
        <div className="max-w-[560px]">
            <ViewHeader title="Set up your TV" subtitle="About 3 minutes, once per TV. You’ll need the TV remote." />
            <ol className="relative mt-6 flex flex-col gap-3">
                <span className="absolute left-[15px] top-4 bottom-4 w-px bg-gradient-to-b from-[#7c6cff]/50 via-white/10 to-transparent" />
                {GUIDE.map((step, i) => (
                    <li key={i} className="relative flex gap-4">
                        <span className="relative z-10 mt-3 h-[31px] w-[31px] shrink-0 rounded-full bg-[#14151d] ring-1 ring-inset ring-white/15 flex items-center justify-center text-[12px] font-semibold text-white/80 tabular-nums">{i + 1}</span>
                        <Card className="flex-1 px-4 py-3.5">
                            <h3 className="text-[13.5px] font-semibold text-white/95">{step.title}</h3>
                            <p className="prose-next mt-1.5 text-[12.75px] leading-[1.65] text-white/60">{step.body}</p>
                        </Card>
                    </li>
                ))}
            </ol>
            <div className="mt-6 pl-[47px]"><Button onClick={onDone}>I’m ready — connect to TV <Svg name="chevron" size={14} stroke={2} /></Button></div>
        </div>
    );
}

function HelpView() {
    const [open, setOpen] = useState(0);
    return (
        <div className="max-w-[560px]">
            <ViewHeader title="Help" subtitle="Fixes for the problems people hit most." />
            <Card className="mt-6 divide-y divide-white/[0.06] overflow-hidden">
                {HELP.map((item, i) => (
                    <div key={i}>
                        <button style={noDrag} onClick={() => setOpen(open === i ? -1 : i)}
                            className="w-full flex items-center justify-between gap-4 px-4 py-3.5 text-left text-[13px] font-medium text-white/90 hover:bg-white/[0.03] transition">
                            {item.q}
                            <Svg name="chevron" size={14} stroke={2} className={`text-white/40 transition-transform duration-200 ${open === i ? 'rotate-90' : ''}`} />
                        </button>
                        <div className={`grid transition-all duration-200 ease-out ${open === i ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
                            <p className="prose-next overflow-hidden px-4 text-[12.75px] leading-[1.65] text-white/60"><span className="block pb-4">{item.a}</span></p>
                        </div>
                    </div>
                ))}
            </Card>
        </div>
    );
}

function ViewHeader({ title, subtitle, right }) {
    return (
        <div className="flex items-end justify-between gap-4">
            <div>
                <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-white">{title}</h1>
                {subtitle && <p className="mt-1 text-[13px] text-white/45">{subtitle}</p>}
            </div>
            {right}
        </div>
    );
}

/* ───────────── main ───────────── */

export default function Desktop() {
    const { state, dispatch } = useContext(GlobalStateContext);
    const { t } = useTranslation();
    const { connectedToTV, qrCodeShow, error } = state.sharedData;
    const status = state.sharedData.state;
    const client = state.client;

    const [view, setView] = useState(() => localStorage.getItem(SEEN_GUIDE_KEY) ? 'install' : 'guide');
    const [ip, setIp] = useState(() => localStorage.getItem(LAST_IP_KEY) || '');
    const [connectedIp, setConnectedIp] = useState('');
    const [connecting, setConnecting] = useState(false);
    const [repo, setRepo] = useState('');
    const [dragging, setDragging] = useState(false);
    const [waitingForSignIn, setWaitingForSignIn] = useState(false);
    const [lastItem, setLastItem] = useState('');
    const [history, setHistory] = useState([]);
    const dragDepth = useRef(0);
    const prevStatus = useRef(status);

    const busy = STAGES.indexOf(status) !== -1;
    const ready = !!(client && client.socket && client.socket.readyState === WebSocket.OPEN);
    const done = status === 'installStatus.installed';
    const canInstall = connectedToTV && !busy;
    const stageIndex = STAGES.indexOf(status);
    const ipTrim = ip.trim();

    useEffect(() => { setConnecting(false); }, [connectedToTV, error.message]);
    useEffect(() => { if (!qrCodeShow) setWaitingForSignIn(false); }, [qrCodeShow]);
    useEffect(() => { if (window.tbiDesktop) window.tbiDesktop.onSignInClosed(() => setWaitingForSignIn(false)); }, []);
    useEffect(() => { if (ready && IP_RE.test(ipTrim) && !connectedToTV) connect(); }, [ready]);
    // Keep a short list of what was installed this session.
    useEffect(() => {
        if (status === 'installStatus.installed' && prevStatus.current !== status && lastItem)
            setHistory((h) => [{ name: lastItem, at: new Date() }, ...h].slice(0, 5));
        prevStatus.current = status;
    }, [status]);

    const clearError = () => dispatch({ type: 'SET_ERROR', payload: { message: null, disappear: false } });
    const go = (v) => { setView(v); if (v !== 'guide') localStorage.setItem(SEEN_GUIDE_KEY, '1'); };

    function connect(e) {
        if (e) e.preventDefault();
        if (!IP_RE.test(ipTrim) || !ready) return;
        localStorage.setItem(LAST_IP_KEY, ipTrim);
        clearError();
        setConnecting(true);
        setConnectedIp(ipTrim);
        client.send({ type: Events.ConnectToTV, payload: ipTrim });
    }

    function installRepo(name) {
        if (!name || !ready || !canInstall) return;
        clearError();
        setLastItem(name);
        client.send({ type: Events.InstallPackage, payload: { url: name } });
    }

    async function installFile(file) {
        if (!file || !ready || !canInstall) return;
        if (!isPackage(file.name)) {
            dispatch({ type: 'SET_ERROR', payload: { message: `“${file.name}” isn’t a Samsung package. Choose a .wgt or .tpk file.`, disappear: true } });
            return;
        }
        clearError();
        setLastItem(file.name);
        client.send({ type: Events.InstallFile, payload: await readFileAsBase64(file) });
    }

    function onPick(e) {
        const file = e.target.files && e.target.files[0];
        e.target.value = ''; // the same file must be pickable again
        installFile(file);
    }

    function signIn() {
        if (window.tbiDesktop && window.tbiDesktop.openSignIn) window.tbiDesktop.openSignIn(SIGN_IN_URL);
        else window.open(SIGN_IN_URL, '_blank');
        setWaitingForSignIn(true);
    }

    const tvState = connectedToTV ? 'on' : connecting ? 'wait' : 'off';

    const nav = [
        { id: 'install', label: 'Install', icon: 'install' },
        { id: 'guide', label: 'Set up TV', icon: 'tv' },
        { id: 'help', label: 'Help', icon: 'help' },
    ];

    return (
        <div className="next-root h-screen flex text-white antialiased select-none overflow-hidden"
            onDragEnter={(e) => { e.preventDefault(); dragDepth.current++; if (canInstall) setDragging(true); }}
            onDragOver={(e) => e.preventDefault()}
            onDragLeave={() => { if (--dragDepth.current <= 0) { dragDepth.current = 0; setDragging(false); } }}
            onDrop={(e) => { e.preventDefault(); dragDepth.current = 0; setDragging(false); if (canInstall) { go('install'); installFile(e.dataTransfer.files && e.dataTransfer.files[0]); } }}>

            <style>{CSS}</style>

            {/* ── Sidebar ── */}
            <aside style={drag} className="w-[212px] shrink-0 flex flex-col bg-black/30 border-r border-white/[0.06] backdrop-blur-xl">
                <div className="h-[52px]" />
                <div className="px-4 pb-5 flex items-center gap-2.5">
                    <span className="h-8 w-8 rounded-[9px] bg-gradient-to-br from-[#8b7cff] via-[#6a5cff] to-[#2dd4bf] shadow-[0_6px_18px_-6px_rgba(124,108,255,0.9)] flex items-center justify-center">
                        <Svg name="box" size={17} stroke={1.8} className="text-white" />
                    </span>
                    <span>
                        <span className="block text-[14px] font-semibold tracking-[-0.01em] leading-tight">Next Installer</span>
                        <span className="block text-[11px] text-white/40 leading-tight">for Samsung TVs</span>
                    </span>
                </div>
                <nav className="px-2.5 flex flex-col gap-0.5">
                    {nav.map((n) => (
                        <button key={n.id} style={noDrag} onClick={() => go(n.id)}
                            className={`h-8 px-2.5 flex items-center gap-2.5 rounded-[8px] text-[13px] transition
                                ${view === n.id ? 'bg-white/[0.09] text-white font-medium' : 'text-white/55 hover:text-white/85 hover:bg-white/[0.04]'}`}>
                            <Svg name={n.icon} size={16} className={view === n.id ? 'text-[#a89dff]' : ''} />{n.label}
                        </button>
                    ))}
                </nav>

                <div className="mt-auto p-3">
                    <div className="rounded-xl bg-white/[0.04] ring-1 ring-inset ring-white/[0.06] px-3 py-2.5">
                        <div className="flex items-center gap-2 text-[12px] font-medium">
                            <span className="relative flex h-2 w-2">
                                {tvState !== 'off' && <span className={`absolute inset-0 rounded-full animate-ping opacity-60 ${tvState === 'on' ? 'bg-emerald-400' : 'bg-amber-400'}`} />}
                                <span className={`relative h-2 w-2 rounded-full ${tvState === 'on' ? 'bg-emerald-400' : tvState === 'wait' ? 'bg-amber-400' : 'bg-white/25'}`} />
                            </span>
                            {tvState === 'on' ? 'TV connected' : tvState === 'wait' ? 'Connecting…' : ready ? 'No TV connected' : 'Starting…'}
                        </div>
                        <div className="mt-0.5 pl-4 text-[11px] text-white/40 tabular-nums truncate">{connectedToTV ? connectedIp : 'Add your TV in Install'}</div>
                    </div>
                </div>
            </aside>

            {/* ── Content ── */}
            <main className="flex-1 min-w-0 flex flex-col">
                <div style={drag} className="h-[52px] shrink-0" />
                <div className="flex-1 overflow-y-auto px-9 pb-10 next-scroll">
                    <div key={view} className="next-fade">
                        {view === 'guide' && <GuideView onDone={() => go('install')} />}
                        {view === 'help' && <HelpView />}
                        {view === 'install' && (
                            <div className="max-w-[560px] flex flex-col gap-4">
                                <ViewHeader title="Install"
                                    subtitle={connectedToTV ? 'Drop a package anywhere in this window.' : 'Connect to your TV to get started.'}
                                    right={!connectedToTV && <Button kind="ghost" onClick={() => go('guide')}>First time? <span className="text-[#a89dff]">Set up TV</span></Button>} />

                                {/* TV */}
                                <Card className="p-4 mt-2">
                                    <div className="flex items-center justify-between mb-3">
                                        <span className="text-[11px] font-semibold uppercase tracking-[0.09em] text-white/40">Television</span>
                                        {connectedToTV && <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-emerald-300"><Svg name="check" size={13} stroke={2.4} />Connected</span>}
                                    </div>
                                    <form className="flex gap-2" onSubmit={connect}>
                                        <Field icon="tv" value={ip} onInput={(e) => setIp(e.target.value)} placeholder="TV IP address, e.g. 192.168.1.20"
                                            invalid={ipTrim && !IP_RE.test(ipTrim)} inputMode="decimal" />
                                        <Button type="submit" kind={connectedToTV ? 'quiet' : 'primary'} disabled={!IP_RE.test(ipTrim) || !ready || connecting} className="w-[112px]">
                                            {connecting ? <><Spinner size={14} />Connecting</> : connectedToTV ? 'Reconnect' : 'Connect'}
                                        </Button>
                                    </form>
                                    {!connectedToTV && (
                                        <p className="mt-2.5 text-[12px] leading-relaxed text-white/40">
                                            Find it on the TV under <span className="text-white/65">Settings → General → Network → Network Status → IP Settings</span>. Developer Mode must be on — <button style={noDrag} className="text-[#a89dff] hover:underline" onClick={() => go('guide')}>see how</button>.
                                        </p>
                                    )}
                                </Card>

                                {/* Drop zone */}
                                <label style={noDrag}
                                    className={`relative overflow-hidden h-[220px] flex flex-col items-center justify-center rounded-2xl cursor-pointer transition-all duration-200
                                        ${!connectedToTV ? 'opacity-40 pointer-events-none' : ''}
                                        ${busy ? 'pointer-events-none' : ''}
                                        ${dragging ? 'bg-[#7c6cff]/[0.12] ring-2 ring-[#7c6cff]/70 scale-[1.01]' : 'bg-white/[0.025] ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.04] hover:ring-white/[0.14]'}`}>
                                    <input type="file" accept=".wgt,.tpk" className="hidden" onChange={onPick} disabled={!canInstall} />
                                    <span className="next-dash absolute inset-[10px] rounded-xl pointer-events-none" />
                                    {busy ? (
                                        <div className="w-[70%] flex flex-col items-center next-fade">
                                            <Spinner size={26} className="text-[#a89dff]" />
                                            <span className="mt-3 text-[14px] font-medium">{STAGE_LABEL[status] || t(status)}…</span>
                                            <span className="mt-0.5 text-[12px] text-white/45 max-w-full truncate">{lastItem}</span>
                                            <div className="mt-4 w-full flex gap-1.5">
                                                {STAGES.map((s, i) => (
                                                    <span key={s} className={`h-1 flex-1 rounded-full transition-colors duration-300 ${i < stageIndex ? 'bg-[#7c6cff]' : i === stageIndex ? 'bg-[#7c6cff] next-pulse' : 'bg-white/10'}`} />
                                                ))}
                                            </div>
                                        </div>
                                    ) : done ? (
                                        <div className="flex flex-col items-center next-pop">
                                            <span className="h-12 w-12 rounded-full bg-emerald-400/15 ring-1 ring-inset ring-emerald-300/30 flex items-center justify-center text-emerald-300">
                                                <Svg name="check" size={24} stroke={2.2} />
                                            </span>
                                            <span className="mt-3 text-[14px] font-medium">Installed on your TV</span>
                                            <span className="mt-0.5 text-[12px] text-white/45 max-w-[80%] truncate">{lastItem} · find it in Apps</span>
                                            <span className="mt-3 text-[11.5px] text-white/35">Drop another package to keep going</span>
                                        </div>
                                    ) : (
                                        <div className="flex flex-col items-center">
                                            <span className={`h-12 w-12 rounded-2xl flex items-center justify-center transition ${dragging ? 'bg-[#7c6cff] text-white' : 'bg-white/[0.06] text-white/60'}`}>
                                                <Svg name="install" size={22} stroke={1.7} />
                                            </span>
                                            <span className="mt-3 text-[14px] font-medium">{dragging ? 'Release to install' : 'Drop a .wgt or .tpk'}</span>
                                            <span className="mt-0.5 text-[12px] text-white/45">or <span className="text-[#a89dff]">choose a file</span></span>
                                        </div>
                                    )}
                                </label>

                                {/* GitHub + quick installs */}
                                <Card className={`p-4 transition ${!connectedToTV ? 'opacity-40 pointer-events-none' : ''}`}>
                                    <span className="block mb-3 text-[11px] font-semibold uppercase tracking-[0.09em] text-white/40">From GitHub</span>
                                    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); installRepo(repo.trim()); }}>
                                        <Field icon="github" value={repo} onInput={(e) => setRepo(e.target.value)} placeholder="owner/repository" />
                                        <Button type="submit" kind="quiet" disabled={!REPO_RE.test(repo.trim()) || !canInstall} className="w-[112px]">Install</Button>
                                    </form>
                                    <div className="mt-3 flex flex-wrap gap-2">
                                        {[['reisxd/TizenBrew', 'TizenBrew'], ['reisxd/TizenBrewInstaller', 'TizenBrew Installer (TV)']].map(([r, name]) => (
                                            <button key={r} style={noDrag} disabled={!canInstall} onClick={() => installRepo(r)}
                                                className="h-7 px-3 rounded-full text-[12px] font-medium text-white/75 bg-white/[0.05] ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.1] hover:text-white transition disabled:opacity-40">
                                                + {name}
                                            </button>
                                        ))}
                                    </div>
                                </Card>

                                {history.length > 0 && (
                                    <div className="px-1">
                                        <span className="block mb-2 text-[11px] font-semibold uppercase tracking-[0.09em] text-white/35">This session</span>
                                        {history.map((h, i) => (
                                            <div key={i} className="flex items-center gap-2.5 py-1.5 text-[12.5px] text-white/65">
                                                <Svg name="check" size={13} stroke={2.4} className="text-emerald-300" />
                                                <span className="flex-1 truncate">{h.name}</span>
                                                <span className="text-white/30 tabular-nums">{h.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </main>

            {/* ── Error toast ── */}
            {error.message && (
                <div role="alert" style={noDrag} className="fixed bottom-5 left-[236px] right-6 z-40 next-rise">
                    <div className="max-w-[560px] flex items-start gap-3 rounded-xl bg-[#2a1517]/95 backdrop-blur-xl ring-1 ring-inset ring-red-400/25 px-4 py-3 shadow-2xl">
                        <Svg name="alert" size={17} className="text-red-300 mt-px shrink-0" />
                        <div className="flex-1 min-w-0">
                            <p className="text-[12.75px] leading-relaxed text-red-100 whitespace-pre-wrap select-text">{t(error.message, error.args)}</p>
                            <button className="mt-1 text-[12px] text-red-200/70 hover:text-red-100" onClick={() => { clearError(); go('help'); }}>Troubleshooting →</button>
                        </div>
                        <button className="text-red-200/50 hover:text-red-100" aria-label="Dismiss" onClick={clearError}><Svg name="x" size={15} stroke={2} /></button>
                    </div>
                </div>
            )}

            {/* ── Samsung sign-in sheet ── */}
            {qrCodeShow && (
                <div style={noDrag} className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[6px] p-6 next-fade">
                    <div className="w-full max-w-[380px] rounded-[18px] bg-[#17181f] ring-1 ring-inset ring-white/10 p-6 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)] next-pop">
                        <span className="h-11 w-11 rounded-xl bg-[#1428a0] flex items-center justify-center shadow-[0_8px_24px_-8px_rgba(20,40,160,0.9)]">
                            <Svg name="key" size={20} className="text-white" />
                        </span>
                        <h3 className="mt-4 text-[16px] font-semibold tracking-[-0.01em]">Sign in to Samsung</h3>
                        <p className="mt-1.5 text-[12.75px] leading-[1.6] text-white/55">
                            Your TV runs Tizen 7 or newer, so apps must be signed with your own Samsung certificate. Sign in once — Next Installer creates the certificate and finishes installing <span className="text-white/80">{lastItem || 'your app'}</span> automatically.
                        </p>
                        {waitingForSignIn && (
                            <div className="mt-4 flex items-center gap-2.5 rounded-lg bg-white/[0.04] px-3 py-2 text-[12px] text-white/60">
                                <Spinner size={13} className="text-[#a89dff]" />Waiting for you to finish signing in…
                            </div>
                        )}
                        <div className="mt-5 flex gap-2 justify-end">
                            <Button kind="ghost" onClick={() => dispatch({ type: 'SET_QR_CODE', payload: false })}>Cancel</Button>
                            <Button onClick={signIn}>{waitingForSignIn ? 'Open sign-in again' : 'Continue with Samsung'}</Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

const CSS = `
.next-root{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Inter",system-ui,sans-serif;font-size:13px;
  background:radial-gradient(1200px 600px at 85% -10%,rgba(124,108,255,.16),transparent 60%),radial-gradient(900px 500px at -10% 110%,rgba(45,212,191,.08),transparent 60%),#0b0c11;}
.prose-next b{color:rgba(255,255,255,.88);font-weight:600}
.prose-next code{font:500 11.5px ui-monospace,SFMono-Regular,Menlo,monospace;color:#c9c2ff;background:rgba(124,108,255,.12);padding:1px 5px;border-radius:5px}
.next-dash{background-image:url("data:image/svg+xml,%3csvg width='100%25' height='100%25' xmlns='http://www.w3.org/2000/svg'%3e%3crect width='100%25' height='100%25' fill='none' rx='12' ry='12' stroke='%23FFFFFF22' stroke-width='1.5' stroke-dasharray='6%2c 7' stroke-linecap='round'/%3e%3c/svg%3e")}
.next-fade{animation:nf .22s ease-out both}.next-pop{animation:np .32s cubic-bezier(.2,.9,.3,1.2) both}
.next-rise{animation:nr .26s cubic-bezier(.2,.8,.2,1) both}.next-pulse{animation:npl 1.2s ease-in-out infinite}
@keyframes nf{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
@keyframes np{from{opacity:0;transform:scale(.94)}to{opacity:1;transform:none}}
@keyframes nr{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
@keyframes npl{50%{opacity:.45}}
.next-scroll::-webkit-scrollbar{width:10px}.next-scroll::-webkit-scrollbar-thumb{background:rgba(255,255,255,.08);border-radius:10px;border:3px solid transparent;background-clip:content-box}
`;

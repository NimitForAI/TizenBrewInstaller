// Next Installer — the Mac app's only screen, built on the Next Workstation design language
// (same tokens, titlebar, sidebar cards, eyebrow + hero, stepper rail, pane + dock, kbd hints).
import { useContext, useState, useEffect, useRef } from 'preact/hooks';
import { GlobalStateContext } from '../components/ClientContext.jsx';
import { useTranslation } from 'react-i18next';
import { Events } from '../components/WebSocketClient.js';

const LAST_IP_KEY = 'next.lastTvIp';
const SEEN_GUIDE_KEY = 'next.seenGuide';
const SIGN_IN_URL = 'https://account.samsung.com/mobile/account/check.do?serviceID=v285zxnl3h&actionID=StartOAuth2&accessToken=Y&redirect_uri=http://localhost:4794/signin/callback';
const STAGES = ['installStatus.fetching', 'installStatus.resigning', 'installStatus.parsing', 'installStatus.installing'];
const STAGE_NAMES = ['Prepare', 'Sign', 'Read', 'Install'];
const IP_RE = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const REPO_RE = /^[\w.-]+\/[\w.-]+$/;
const isPackage = (name) => /\.(wgt|tpk)$/i.test(name || '');

function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = (e) => resolve(String(e.target.result).split(',')[1]);
        r.onerror = () => reject(r.error);
        r.readAsDataURL(file);
    });
}

/* The Next mark, turned into an installer: the double chevron points down into a tray. */
function Mark({ size = 18 }) {
    return (
        <svg width={size} height={size} viewBox="0 0 1024 1024" aria-hidden="true">
            <rect width="1024" height="1024" rx="228" fill="#f2f2f3" />
            <path d="M312 238 L512 430 L712 238 L768 296 L512 542 L256 296 Z" fill="#000" opacity="0.3" />
            <path d="M312 382 L512 574 L712 382 L768 440 L512 686 L256 440 Z" fill="#000" />
            <path d="M232 690 V770 Q232 800 262 800 H762 Q792 800 792 770 V690" fill="none" stroke="#000" strokeWidth="58" strokeLinecap="square" />
            <rect x="820" y="742" width="58" height="58" fill="#0a7a55" />
        </svg>
    );
}

const Kbd = ({ children }) => <kbd>{children}</kbd>;

/* ───────────── content ───────────── */

const GUIDE = [
    ['Same network', <>Put the TV and this Mac on the same Wi-Fi or router. Guest networks, client isolation and VPNs on the Mac block the connection — switch them off while installing.</>],
    ['This Mac’s IP', <><b>System Settings → Wi-Fi → Details…</b> next to your network shows the <b>IP address</b>, e.g. <code>192.168.1.15</code>. On Ethernet: <b>System Settings → Network → Ethernet</b>.</>],
    ['Developer Mode', <>On the TV press <b>Home</b> and open <b>Apps</b>. On that screen type <Kbd>1</Kbd><Kbd>2</Kbd><Kbd>3</Kbd><Kbd>4</Kbd><Kbd>5</Kbd> with the remote (no number pad? press <b>123</b> to show one). Switch <b>Developer mode</b> to <b>On</b>, enter this Mac’s IP as <b>Host PC IP</b>, press <b>OK</b>.</>],
    ['Cold restart', <>Hold <b>Power</b> on the remote until the Samsung logo appears (~5 s). A normal off/on is not enough. Afterwards the Apps screen shows <b>Developer Mode</b> along the top.</>],
    ['The TV’s IP', <><b>Settings → General (or Connection) → Network → Network Status → IP Settings</b>. Type it into <b>Television</b> on the left and press <b>Connect</b>.</>],
    ['Samsung certificate', <>2023 and newer TVs (Tizen 7+) only run apps signed with your own certificate. On the first install Next Installer asks you to sign in to Samsung, makes the certificate and finishes the install by itself. Once per Mac.</>],
];

const HELP = [
    ['Connect fails or hangs', <>Check Developer Mode is <b>On</b> and the <b>Host PC IP</b> on the TV is this Mac’s <i>current</i> IP — it changes when the Mac rejoins Wi-Fi. Fix it, hold <b>Power</b> to restart the TV, and turn off any VPN or macOS firewall block (<b>System Settings → Network → Firewall</b>).</>],
    ['12345 does nothing', <>You must be on the <b>Apps</b> screen itself, not inside an app or menu. On 2022+ models select the Apps tile, wait a second, then type the code.</>],
    ['Signature / certificate error', <>The TV wants a package signed with your Samsung certificate. Sign in when asked — if you cancelled, install again. After a TV factory reset or switching Samsung accounts, install again and sign in to refresh it.</>],
    ['Sign-in window is blank or loops', <>Close it and press <b>Continue with Samsung</b> again. Approve any two-step prompt on your phone. Sign-in needs internet on the Mac, not the TV.</>],
    ['Installed but can’t find it', <>New apps land at the end of the <b>Apps</b> row, and under <b>Apps → ⚙ → Downloaded apps</b>. Leave and reopen Apps if it isn’t there yet.</>],
    ['Developer Mode switched off', <>Firmware updates and resets turn it off. Redo <b>03 Developer Mode</b> and <b>04 Cold restart</b> in Set up TV. Installed apps keep working.</>],
    ['Which files work?', <>Samsung packages only: <code>.wgt</code> (web apps) and <code>.tpk</code> (native), or a GitHub repo that publishes a <code>.wgt</code> in its releases. LG <code>.ipk</code> files are for webOS TVs.</>],
];

/* ───────────── app ───────────── */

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
    const [openHelp, setOpenHelp] = useState(0);
    const dragDepth = useRef(0);
    const prevStatus = useRef(status);
    const picker = useRef(null);

    const busy = STAGES.indexOf(status) !== -1;
    const stage = STAGES.indexOf(status);
    const ready = !!(client && client.socket && client.socket.readyState === WebSocket.OPEN);
    const done = status === 'installStatus.installed';
    const canInstall = connectedToTV && !busy;
    const ipTrim = ip.trim();

    useEffect(() => { setConnecting(false); }, [connectedToTV, error.message]);
    useEffect(() => { if (!qrCodeShow) setWaitingForSignIn(false); }, [qrCodeShow]);
    useEffect(() => { if (window.tbiDesktop) window.tbiDesktop.onSignInClosed(() => setWaitingForSignIn(false)); }, []);
    useEffect(() => { if (ready && IP_RE.test(ipTrim) && !connectedToTV) connect(); }, [ready]);
    useEffect(() => {
        if (done && prevStatus.current !== status && lastItem)
            setHistory((h) => [{ name: lastItem, at: new Date() }, ...h].slice(0, 6));
        prevStatus.current = status;
    }, [status]);

    // Keyboard: ⌘O choose file · 1–4 switch view (like the Workstation's single-key hints).
    useEffect(() => {
        const onKey = (e) => {
            if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
            if (e.metaKey && e.key.toLowerCase() === 'o') { e.preventDefault(); if (canInstall) { go('install'); picker.current && picker.current.click(); } }
            else if (!e.metaKey && !e.ctrlKey && ['1', '2', '3', '4'].includes(e.key)) go(['install', 'guide', 'help', 'about'][+e.key - 1]);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [canInstall]);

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
            dispatch({ type: 'SET_ERROR', payload: { message: `“${file.name}” isn’t a Samsung package. Choose a .wgt or .tpk.`, disappear: true } });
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
        if (window.tbiDesktop && window.tbiDesktop.openSignIn) {
            // A rejected open_signin used to fail silently and leave "Waiting…" with no window.
            Promise.resolve(window.tbiDesktop.openSignIn(SIGN_IN_URL)).catch((err) => {
                setWaitingForSignIn(false);
                alert('Could not open Samsung sign-in: ' + err);
            });
        } else window.open(SIGN_IN_URL, '_blank');
        setWaitingForSignIn(true);
    }

    // Hero copy + mode per view/state (mode drives the eyebrow dot, same as the Workstation).
    let mode = 'idle', eyebrow = 'Status', title = 'Connect', soft = '', sub = 'Type your TV’s IP on the left.';
    if (view === 'guide') { eyebrow = 'Guide'; title = 'Set up'; soft = ' your TV'; sub = 'Once per TV · about 3 minutes · keep the remote handy.'; }
    else if (view === 'help') { eyebrow = 'Help'; title = 'Fix it'; sub = 'The problems people hit most, and what to do.'; }
    else if (view === 'about') { eyebrow = 'About'; title = 'Next Installer'; sub = 'v1.0.0 · built on TizenBrew Installer.'; }
    else if (qrCodeShow) { mode = 'run'; eyebrow = 'Samsung'; title = 'Sign in'; sub = 'Tizen 7+ needs your certificate. One time only.'; }
    else if (busy) { mode = 'run'; eyebrow = 'Installing'; title = STAGE_NAMES[stage]; soft = '…'; sub = lastItem; }
    else if (error.message && connectedToTV) { mode = 'stop'; eyebrow = 'Stopped'; title = 'Failed'; sub = 'See the message below.'; }
    else if (done) { mode = 'ok'; eyebrow = 'Done'; title = 'Installed'; sub = `${lastItem} · find it in Apps on the TV.`; }
    else if (connectedToTV) { mode = 'ok'; eyebrow = 'Ready'; title = 'Drop a package'; sub = `${connectedIp} · .wgt or .tpk · or a GitHub repo.`; }
    else if (connecting) { mode = 'run'; eyebrow = 'Connecting'; title = 'Connecting'; soft = '…'; sub = ipTrim; }

    const railStep = !connectedToTV ? 0 : qrCodeShow ? 2 : busy ? (stage <= 0 ? 1 : 3) : done ? 4 : 1;
    const rail = ['Connect', 'Package', 'Sign', 'Install'];

    return (
        <div className="ni" data-mode={mode}
            onDragEnter={(e) => { e.preventDefault(); dragDepth.current++; if (canInstall) setDragging(true); }}
            onDragOver={(e) => e.preventDefault()}
            onDragLeave={() => { if (--dragDepth.current <= 0) { dragDepth.current = 0; setDragging(false); } }}
            onDrop={(e) => { e.preventDefault(); dragDepth.current = 0; setDragging(false); if (canInstall) { go('install'); installFile(e.dataTransfer.files && e.dataTransfer.files[0]); } }}>
            <style>{CSS}</style>
            <input ref={picker} type="file" accept=".wgt,.tpk" hidden onChange={onPick} />

            {/* ── titlebar ── */}
            <header className="titlebar">
                <div className="brand"><Mark size={16} />Next Installer</div>
                <div className="lights">
                    <span className={ready ? 'on' : ''}><b />Service</span>
                    <span className={connectedToTV ? 'on' : connecting ? 'wait' : ''}><b />TV</span>
                    <span className={done ? 'on' : ''}><b />Installed</span>
                </div>
                <div className="spacer" />
                <div className="keys">
                    <span><Kbd>⌘O</Kbd>file</span><span><Kbd>1</Kbd>install</span><span><Kbd>2</Kbd>setup</span><span><Kbd>3</Kbd>help</span>
                </div>
            </header>

            {/* ── sidebar ── */}
            <aside className="side">
                <section className="card">
                    <div className="card-h"><span className={`tick ${connectedToTV ? 'on' : ''}`} />Television
                        {connectedToTV && <span className="h">{connectedIp}</span>}</div>
                    <form onSubmit={connect}>
                        <div className={`field ${ipTrim && !IP_RE.test(ipTrim) ? 'bad' : ''}`}>
                            <label>IP</label>
                            <input value={ip} onInput={(e) => setIp(e.target.value)} placeholder="192.168.1.20" spellcheck={false} autocomplete="off" inputMode="decimal" />
                        </div>
                        <button type="submit" className={`wide ${connectedToTV ? '' : 'primary'}`} disabled={!IP_RE.test(ipTrim) || !ready || connecting}>
                            {connecting ? <><i className="spin" />Connecting</> : connectedToTV ? 'Reconnect' : 'Connect'}
                        </button>
                    </form>
                    {connectedToTV
                        ? <p className="status"><span className="pill ok">Connected</span><code>{connectedIp}</code></p>
                        : <p className="note">Developer Mode must be on. <a onClick={() => go('guide')}>Set up TV →</a></p>}
                </section>

                <nav className="card navc">
                    {[['install', '01', 'Install'], ['guide', '02', 'Set up TV'], ['help', '03', 'Help'], ['about', '04', 'About']].map(([id, n, label]) => (
                        <a key={id} className={view === id ? 'now' : ''} onClick={() => go(id)}><span className="n">{n}</span>{label}</a>
                    ))}
                </nav>

                {history.length > 0 && (
                    <section className="card">
                        <div className="card-h">This session<span className="h">{history.length}</span></div>
                        {history.map((h, i) => (
                            <div key={i} className="hist"><b />{h.name}<span>{h.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div>
                        ))}
                    </section>
                )}

                <div className="side-foot">Powered by <a onClick={() => go('about')}>TizenBrew</a> · GPL-3.0</div>
            </aside>

            {/* ── main ── */}
            <main className="main">
                <div className="head">
                    <div className="head-t">
                        <div className="eyebrow">{eyebrow}</div>
                        <h1 key={title + soft}>{title}<span className="soft">{soft}</span><span className="dot">.</span></h1>
                        <p className="sub">{sub}</p>
                    </div>
                    {view === 'install' && (
                        <div className="rail">
                            {rail.map((r, i) => (
                                <a key={r} className={i < railStep ? 'done' : i === railStep ? 'now' : ''}><span className="n">0{i + 1}</span>{r}</a>
                            ))}
                        </div>
                    )}
                </div>

                <div className="pane" key={view}>
                    {view === 'install' && (
                        <div className={`drop ${dragging ? 'over' : ''} ${!connectedToTV ? 'off' : ''} ${busy ? 'busy' : ''}`}
                            onClick={() => canInstall && picker.current && picker.current.click()}>
                            {busy ? (
                                <div className="dz in"><i className="spin big" /><b>{STAGE_NAMES[stage]}…</b><span className="mono">{lastItem}</span></div>
                            ) : done ? (
                                <div className="dz in"><span className="okring">✓</span><b>Installed on your TV</b><span>Drop another to keep going · <Kbd>⌘O</Kbd></span></div>
                            ) : !connectedToTV ? (
                                <div className="dz"><b>Nothing to install yet.</b><span>Connect to your TV first.</span></div>
                            ) : (
                                <div className="dz">
                                    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"><path d="M7 5l5 5 5-5M7 10l5 5 5-5" opacity=".35" /><path d="M7 10l5 5 5-5" /><path d="M4 16v2.5A1.5 1.5 0 005.5 20h13a1.5 1.5 0 001.5-1.5V16" /></svg>
                                    <b>{dragging ? 'Release to install' : 'Drop a .wgt or .tpk'}</b>
                                    <span>or click to choose · <Kbd>⌘O</Kbd></span>
                                </div>
                            )}
                        </div>
                    )}

                    {view === 'guide' && (
                        <ol className="steps">
                            {GUIDE.map(([h, body], i) => (
                                <li key={i}><span className="n">{String(i + 1).padStart(2, '0')}</span><div><b>{h}</b><p>{body}</p></div></li>
                            ))}
                            <li className="cta"><span className="n" /><div><button className="primary" onClick={() => go('install')}>I’m set — connect <Kbd>1</Kbd></button></div></li>
                        </ol>
                    )}

                    {view === 'help' && (
                        <div className="faq">
                            {HELP.map(([q, a], i) => (
                                <details key={i} open={openHelp === i} onToggle={(e) => e.target.open && setOpenHelp(i)}>
                                    <summary onClick={(e) => { e.preventDefault(); setOpenHelp(openHelp === i ? -1 : i); }}>{q}</summary>
                                    <p>{a}</p>
                                </details>
                            ))}
                        </div>
                    )}

                    {view === 'about' && (
                        <div className="about">
                            <div className="logo"><Mark size={56} /><div><b>Next Installer</b><span>Install .wgt and .tpk packages on Samsung TVs.</span></div></div>
                            <div className="credit">
                                <span className="pill ok">Credits</span>
                                <p>Next Installer is built on <b>TizenBrew Installer</b> by <b>reisxd</b> — the sdb connection, Samsung certificate creation and package re-signing all come from that project. It installs <b>TizenBrew</b>, also by reisxd, in one click.</p>
                                <div className="links">
                                    <a href="https://github.com/reisxd/TizenBrewInstaller">github.com/reisxd/TizenBrewInstaller</a>
                                    <a href="https://github.com/reisxd/TizenBrew">github.com/reisxd/TizenBrew</a>
                                </div>
                            </div>
                            <div className="credit">
                                <span className="pill">License</span>
                                <p>Free software under the <b>GNU GPL v3.0</b>, the same licence as TizenBrew. Source for this fork: <a href="https://github.com/NimitForAI/TizenBrewInstaller">github.com/NimitForAI/TizenBrewInstaller</a>.</p>
                            </div>
                            <p className="note">Not affiliated with or endorsed by Samsung. Samsung and Tizen are trademarks of Samsung Electronics.</p>
                        </div>
                    )}
                </div>

                {/* dock: pipeline for install, nothing else for other views */}
                <div className="dock">
                    {view === 'install' ? (
                        <>
                            <form className="repo" onSubmit={(e) => { e.preventDefault(); installRepo(repo.trim()); }}>
                                <div className="field"><label>GitHub</label><input value={repo} onInput={(e) => setRepo(e.target.value)} placeholder="owner/repo" spellcheck={false} autocomplete="off" /></div>
                                <button type="submit" disabled={!REPO_RE.test(repo.trim()) || !canInstall}>Install</button>
                            </form>
                            <div className="pipe">
                                <span className="bar" style={{ width: busy ? `${(stage / 3) * 75}%` : done ? '75%' : '0%' }} />
                                {STAGE_NAMES.map((s, i) => (
                                    <div key={s} className={`node ${done || i < stage ? 'ok' : i === stage ? 'run' : ''}`}><span className="d" /><span className="k">{s}</span></div>
                                ))}
                            </div>
                            <div className="go">
                                <button disabled={!canInstall} onClick={() => installRepo('reisxd/TizenBrew')}>+ TizenBrew</button>
                                <button className="primary" disabled={!canInstall} onClick={() => picker.current && picker.current.click()}>Choose file <Kbd>⌘O</Kbd></button>
                            </div>
                        </>
                    ) : (
                        <p className="dock-note">Next Installer · built on TizenBrew Installer by reisxd · GPL-3.0</p>
                    )}
                </div>
            </main>

            {/* ── error ── */}
            {error.message && (
                <div className="toast" role="alert">
                    <div className="block">
                        <span className="pill bad">Error</span>
                        <span className="msg">{t(error.message, error.args)}</span>
                        <a onClick={() => { clearError(); go('help'); }}>Help →</a>
                        <button className="iconbtn" aria-label="Dismiss" onClick={clearError}>✕</button>
                    </div>
                </div>
            )}

            {/* ── Samsung sign-in sheet ── */}
            {qrCodeShow && (
                <div className="sheet open">
                    <div className="sheet-in">
                        <h3>Sign in to Samsung<span className="dot">.</span></h3>
                        <p>Your TV runs Tizen 7 or newer, so apps must be signed with your own Samsung certificate. Sign in once — Next Installer creates it and finishes installing <code>{lastItem || 'your app'}</code> by itself.</p>
                        {waitingForSignIn && <p className="status"><i className="spin" />Waiting for you to finish signing in…</p>}
                        <div className="actions">
                            <button onClick={() => dispatch({ type: 'SET_QR_CODE', payload: false })}>Cancel</button>
                            <button className="primary" onClick={signIn}>{waitingForSignIn ? 'Open sign-in again' : 'Continue with Samsung'}</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

/* Tokens and patterns copied from the Next Workstation (sharedmemory/hub/workstation/index.html). */
const CSS = `
.ni{--bg:#08080a;--pane:#0d0d10;--raise:#131317;--hover:#1a1a1f;--ink:#f2f2f3;--ink2:#a1a1a8;--ink3:#62626a;--ink4:#34343a;
  --line:#1b1b20;--line2:#26262c;--ok:#6ee7b7;--okbg:rgba(110,231,183,.10);--bad:#ff7a7a;--badbg:rgba(255,122,122,.09);--warn:#e8c66a;
  --mono:ui-monospace,"SF Mono","JetBrains Mono",Menlo,monospace;--sans:"Inter var","Inter",-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif;
  --ease:cubic-bezier(.2,.8,.2,1);--r:10px;
  height:100vh;display:grid;grid-template-rows:44px 1fr;grid-template-columns:272px 1fr;background:var(--bg);color:var(--ink);
  font:13px/1.55 var(--sans);-webkit-font-smoothing:antialiased;letter-spacing:-.006em;overflow:hidden;user-select:none;-webkit-user-select:none}
.ni *{box-sizing:border-box}
.ni input,.ni code,.ni .msg,.ni .sub{user-select:text;-webkit-user-select:text}
.ni ::selection{background:var(--ink);color:#000}
.ni a{cursor:pointer;color:var(--ink2);text-decoration:none;border-bottom:1px solid var(--ink4)}
.ni a:hover{color:var(--ink);border-bottom-color:var(--ink2)}
.ni :focus-visible{outline:1px solid var(--ink2);outline-offset:2px}
.ni code{font:11.5px var(--mono);color:var(--ink)}
.ni b{font-weight:600;color:var(--ink)}
.ni kbd{font:500 10px var(--mono);min-width:18px;height:18px;padding:0 5px;margin:0 1px;display:inline-grid;place-items:center;border:1px solid var(--line2);
  border-bottom-width:2px;border-radius:5px;color:var(--ink2);background:var(--pane);vertical-align:1px}

/* titlebar — 80px left pad clears the macOS traffic lights */
.titlebar{grid-column:1/-1;display:flex;align-items:center;gap:18px;padding:0 16px 0 84px;border-bottom:1px solid var(--line);background:var(--bg);-webkit-app-region:drag}
.brand{display:flex;align-items:center;gap:10px;font:600 12px var(--sans);letter-spacing:-.01em}
.lights{display:flex;gap:4px;margin-left:8px}
.lights span{display:flex;align-items:center;gap:7px;padding:3px 9px;border-radius:999px;font:500 11px var(--sans);color:var(--ink3);transition:color .3s}
.lights b{width:6px;height:6px;border-radius:50%;background:var(--ink4);display:block;transition:all .3s}
.lights .on{color:var(--ink2)} .lights .on b{background:var(--ok);box-shadow:0 0 8px rgba(110,231,183,.6)}
.lights .wait b{background:var(--warn);animation:pulse 1.2s ease-in-out infinite}
.spacer{flex:1}
.keys{display:flex;align-items:center;gap:12px;color:var(--ink3);font:11px var(--sans)}
.keys span{display:flex;align-items:center;gap:5px}

/* sidebar */
.side{border-right:1px solid var(--line);background:var(--pane);overflow:auto;padding:14px 12px 14px;display:flex;flex-direction:column;gap:10px}
.card{border:1px solid var(--line);border-radius:var(--r);background:var(--bg);padding:14px}
.card-h{display:flex;align-items:center;gap:8px;font:600 12px var(--sans);margin:0 0 12px}
.card-h .h{margin-left:auto;font:400 11px var(--mono);color:var(--ink3)}
.tick{width:14px;height:14px;border-radius:50%;border:1px solid var(--ink4);display:grid;place-items:center;transition:all .3s}
.tick.on{background:var(--ok);border-color:var(--ok)}
.tick.on::after{content:"";width:5px;height:3px;border-left:1.5px solid #000;border-bottom:1.5px solid #000;transform:rotate(-45deg) translate(1px,-1px)}
.field{display:flex;align-items:center;border:1px solid var(--line2);border-radius:8px;background:var(--pane);margin-bottom:8px;transition:border-color .2s}
.field:focus-within{border-color:var(--ink3)} .field.bad{border-color:rgba(255,122,122,.5)}
.field label{flex:none;width:54px;padding-left:10px;font:500 11px var(--sans);color:var(--ink3)}
.field input{flex:1;min-width:0;padding:8px 10px 8px 0;background:transparent;border:0;outline:none;font:12px var(--mono);color:var(--ink)}
.ni input::placeholder{color:var(--ink4)}
.ni button{appearance:none;background:var(--raise);color:var(--ink);border:1px solid var(--line2);border-radius:8px;padding:6px 12px;font:500 12px var(--sans);
  cursor:pointer;transition:background .15s,border-color .15s,box-shadow .2s,transform .1s;display:inline-flex;align-items:center;justify-content:center;gap:8px;white-space:nowrap}
.ni button:hover{background:var(--hover);border-color:var(--ink4)}
.ni button:active{transform:scale(.98)}
.ni button.primary{background:var(--ink);border-color:var(--ink);color:#000;font-weight:600}
.ni button.primary:hover{background:#fff;box-shadow:0 0 0 3px rgba(255,255,255,.07),0 0 22px rgba(255,255,255,.14)}
.ni button.primary kbd{background:transparent;border-color:rgba(0,0,0,.18);color:rgba(0,0,0,.55)}
.ni button.wide{width:100%;padding:8px 12px}
.ni button:disabled{opacity:.28;cursor:default;box-shadow:none!important;transform:none!important}
.ni button:disabled:hover{background:var(--raise);border-color:var(--line2)}
.ni button.primary:disabled:hover{background:var(--ink);border-color:var(--ink)}
.status{font-size:11.5px;color:var(--ink2);margin:10px 0 0;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.note{color:var(--ink3);font-size:11px;margin:10px 0 0;line-height:1.55}
.pill{display:inline-block;padding:1px 7px;border-radius:5px;font:600 9.5px var(--mono);letter-spacing:.1em;text-transform:uppercase;background:var(--raise);color:var(--ink2)}
.pill.ok{background:var(--okbg);color:var(--ok)} .pill.bad{background:var(--bad);color:#000}
.navc{padding:6px;display:flex;flex-direction:column;gap:2px}
.navc a{border:0;display:flex;align-items:center;gap:10px;padding:7px 10px;border-radius:7px;color:var(--ink3);font:500 12.5px var(--sans);transition:color .2s,background .2s}
.navc a .n{font:500 10px var(--mono);color:var(--ink4);transition:color .2s}
.navc a:hover{color:var(--ink);background:var(--pane)}
.navc a.now{color:var(--ink);background:var(--raise);box-shadow:inset 0 0 0 1px var(--line2)}
.navc a.now .n{color:var(--ok)}
.hist{display:flex;align-items:center;gap:8px;font:11.5px var(--mono);color:var(--ink2);padding:3px 0;white-space:nowrap;overflow:hidden}
.hist b{width:6px;height:6px;border-radius:50%;background:var(--ok);flex:none}
.hist span{margin-left:auto;color:var(--ink3);padding-left:8px}
.side-foot{margin-top:auto;padding:4px;color:var(--ink3);font-size:11px}

/* main */
.main{display:grid;grid-template-rows:auto 1fr auto;min-height:0;min-width:0}
.head{padding:26px 32px 18px;display:flex;align-items:flex-end;gap:24px}
.head-t{flex:1;min-width:0}
.eyebrow{font:500 11px var(--sans);color:var(--ink3);display:flex;align-items:center;gap:8px}
.eyebrow::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--ink4);transition:background .3s,box-shadow .3s}
.ni[data-mode="run"] .eyebrow::before{background:var(--ink);animation:pulse 1.2s ease-in-out infinite}
.ni[data-mode="ok"] .eyebrow::before{background:var(--ok);box-shadow:0 0 8px rgba(110,231,183,.6)}
.ni[data-mode="stop"] .eyebrow::before{background:var(--bad)}
.ni h1{margin:8px 0 0;font-size:34px;line-height:1.05;font-weight:600;letter-spacing:-.035em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;animation:in .25s var(--ease)}
.ni h1 .soft{color:var(--ink3)}
.dot{color:var(--ink3)} .ni[data-mode="ok"] h1 .dot{color:var(--ok)} .ni[data-mode="stop"] h1 .dot{color:var(--bad)}
.sub{margin:8px 0 0;font:12px/1.5 var(--mono);color:var(--ink2);min-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rail{display:flex;gap:2px;padding:3px;border:1px solid var(--line);border-radius:999px;background:var(--pane);flex:none}
.rail a{border:0;padding:5px 12px;border-radius:999px;color:var(--ink3);display:flex;gap:7px;align-items:center;font:500 12px var(--sans);cursor:default;transition:color .25s,background .25s}
.rail a .n{font:500 10px var(--mono)}
.rail a.done{color:var(--ink2)} .rail a.done .n{color:var(--ok)}
.rail a.now{color:var(--ink);background:var(--raise);box-shadow:inset 0 0 0 1px var(--line2)}
.rail a:hover{color:inherit;border:0}

.pane{margin:0 32px;border:1px solid var(--line);border-radius:12px 12px 0 0;border-bottom:0;background:var(--pane);overflow:auto;min-height:0;padding:18px 22px 24px;animation:in .22s var(--ease)}

/* drop zone */
.drop{height:100%;min-height:220px;border-radius:10px;display:grid;place-items:center;cursor:pointer;position:relative;transition:background .2s,box-shadow .2s;
  background-image:url("data:image/svg+xml,%3csvg width='100%25' height='100%25' xmlns='http://www.w3.org/2000/svg'%3e%3crect width='100%25' height='100%25' fill='none' rx='10' ry='10' stroke='%2334343a' stroke-width='1.5' stroke-dasharray='5%2c 7'/%3e%3c/svg%3e")}
.drop:hover{background-color:rgba(255,255,255,.015)}
.drop.over{background-color:var(--okbg);box-shadow:inset 0 0 0 1px var(--ok),0 0 40px rgba(110,231,183,.12)}
.drop.off,.drop.busy{cursor:default} .drop.off:hover{background-color:transparent}
.dz{display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center;color:var(--ink3);font-size:12.5px}
.dz svg{color:var(--ink2);margin-bottom:6px}
.drop.over .dz svg{color:var(--ok)}
.dz b{font-size:14px;font-weight:500;color:var(--ink)}
.dz .mono{font:11.5px var(--mono);color:var(--ink2);max-width:420px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dz.in{animation:pop .3s var(--ease)}
.okring{width:44px;height:44px;border-radius:50%;display:grid;place-items:center;background:var(--okbg);color:var(--ok);font-size:20px;box-shadow:0 0 0 1px rgba(110,231,183,.3),0 0 30px rgba(110,231,183,.2);margin-bottom:6px}
.spin{display:inline-block;width:12px;height:12px;border-radius:50%;border:1.5px solid var(--ink4);border-top-color:var(--ink);animation:spin .8s linear infinite}
.spin.big{width:28px;height:28px;border-width:2px;margin-bottom:8px}

/* guide */
.steps{list-style:none;margin:0;padding:0}
.steps li{display:grid;grid-template-columns:38px 1fr;gap:6px;padding:14px 0;border-bottom:1px solid var(--line)}
.steps li:last-child{border-bottom:0}
.steps .n{font:500 11px var(--mono);color:var(--ink3);padding-top:2px}
.steps b{font-size:13.5px;font-weight:600;letter-spacing:-.01em}
.steps p{margin:4px 0 0;color:var(--ink2);font-size:12.5px;line-height:1.65;max-width:620px}
.steps p b{font-size:inherit;font-weight:500}
.steps .cta{padding-top:18px}

/* help */
.faq details{border:1px solid var(--line);border-radius:8px;margin:0 0 8px;background:var(--bg);overflow:hidden}
.faq summary{list-style:none;cursor:pointer;padding:11px 14px;display:flex;gap:12px;align-items:center;font:500 12.5px var(--sans);transition:background .15s}
.faq summary:hover{background:var(--raise)}
.faq summary::-webkit-details-marker{display:none}
.faq summary::before{content:"";width:5px;height:5px;border-right:1px solid var(--ink3);border-bottom:1px solid var(--ink3);transform:rotate(-45deg);transition:transform .2s;flex:none}
.faq details[open] summary::before{transform:rotate(45deg)}
.faq p{margin:0;padding:0 14px 14px 31px;color:var(--ink2);font-size:12.5px;line-height:1.65}
.faq p b{font-weight:500}

/* about */
.about{max-width:620px}
.logo{display:flex;align-items:center;gap:16px;padding:4px 0 18px;border-bottom:1px solid var(--line)}
.logo b{display:block;font-size:18px;letter-spacing:-.02em}
.logo span{color:var(--ink3);font-size:12.5px}
.credit{padding:16px 0;border-bottom:1px solid var(--line)}
.credit p{margin:10px 0 0;color:var(--ink2);font-size:12.5px;line-height:1.65}
.credit p b{font-weight:500}
.links{display:flex;flex-direction:column;gap:6px;margin-top:10px}
.links a,.credit p a{font:12px var(--mono);color:var(--ink);align-self:flex-start}

/* dock */
.dock{margin:0 32px 16px;border:1px solid var(--line);border-radius:0 0 12px 12px;background:var(--raise);display:flex;align-items:center;gap:20px;padding:12px 14px 12px 14px;min-height:58px}
.repo{display:flex;gap:6px;align-items:center;width:250px;flex:none}
.repo .field{margin:0;flex:1;background:var(--bg)}
.pipe{flex:1;min-width:200px;display:grid;grid-template-columns:repeat(4,1fr);position:relative}
.pipe::before{content:"";position:absolute;left:12.5%;right:12.5%;top:6px;height:1px;background:var(--line2)}
.pipe .bar{position:absolute;left:12.5%;top:6px;height:1px;background:var(--ok);transition:width .6s var(--ease);box-shadow:0 0 10px rgba(110,231,183,.6)}
.node{position:relative;display:flex;flex-direction:column;align-items:center}
.node .d{width:13px;height:13px;border-radius:50%;border:1px solid var(--ink4);background:var(--raise);position:relative;z-index:1;transition:all .3s}
.node .k{margin-top:6px;font:500 11px var(--sans);color:var(--ink3);transition:color .3s}
.node.run .d{border-color:var(--ink);animation:pulse 1.2s ease-in-out infinite} .node.run .k{color:var(--ink)}
.node.ok .d{background:var(--ok);border-color:var(--ok);box-shadow:0 0 10px rgba(110,231,183,.5)} .node.ok .k{color:var(--ink2)}
.go{display:flex;gap:8px;align-items:center;flex:none}
.go .primary{padding:8px 16px}
.dock-note{margin:0;font-size:11px;color:var(--ink3)}

/* toast + sheet */
.toast{position:fixed;left:304px;right:32px;bottom:86px;z-index:15;animation:rise .25s var(--ease)}
.block{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:8px;background:#170d0e;box-shadow:inset 2px 0 0 var(--bad),0 0 0 1px rgba(255,122,122,.18),0 20px 50px rgba(0,0,0,.6);font-size:12.5px}
.block .msg{flex:1;min-width:0;color:var(--ink);white-space:pre-wrap}
.iconbtn{width:24px;height:24px;padding:0!important;background:transparent!important;border-color:transparent!important;color:var(--ink3)!important}
.iconbtn:hover{color:var(--ink)!important}
.sheet{position:fixed;inset:0;z-index:20;display:grid;place-items:center;background:rgba(0,0,0,.55);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);animation:fade .2s}
.sheet-in{width:min(460px,calc(100vw - 40px));background:var(--pane);border:1px solid var(--line2);border-radius:14px;padding:20px 22px 20px;box-shadow:0 30px 80px rgba(0,0,0,.6);animation:pop .25s var(--ease)}
.sheet h3{margin:0 0 6px;font-size:18px;font-weight:600;letter-spacing:-.02em}
.sheet p{margin:0 0 14px;color:var(--ink2);font-size:12.5px;line-height:1.6}
.actions{display:flex;justify-content:flex-end;gap:8px;margin-top:6px}

.ni ::-webkit-scrollbar{width:8px;height:8px} .ni ::-webkit-scrollbar-thumb{background:#222228;border-radius:8px;border:2px solid transparent;background-clip:padding-box}
@keyframes pulse{0%,100%{box-shadow:0 0 0 0 rgba(255,255,255,.3)}50%{box-shadow:0 0 0 6px rgba(255,255,255,0)}}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes in{from{opacity:0;transform:translateY(4px)}}
@keyframes pop{from{opacity:0;transform:scale(.96)}}
@keyframes rise{from{opacity:0;transform:translateY(10px)}}
@keyframes fade{from{opacity:0}}
@media (max-width:1000px){.keys{display:none}.repo{width:200px}}
@media (max-width:860px){.go button:first-child{display:none}.lights span:last-child{display:none}}
`;

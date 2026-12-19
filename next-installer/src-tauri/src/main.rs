// Next Installer — native Mac shell (Rust + Tauri).
//
// The proven TizenBrew installer service (sdb protocol, Samsung certificate creation, re-signing) runs as a
// bundled sidecar binary. This process owns it: quitting the app — Cmd+Q, closing the window, or even a crash —
// stops the service (it watches our stdin and exits when it closes). No terminal, no browser tab, nothing left behind.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::{SocketAddr, TcpStream};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

const UI_URL: &str = "http://127.0.0.1:8091/ui/dist/index.html/desktop";
const SERVICE_ADDR: &str = "127.0.0.1:8091";
const START_TIMEOUT: Duration = Duration::from_secs(25);

/// Injected into every page of the main window. The UI only ever needs these three calls.
const BRIDGE: &str = r#"
window.tbiDesktop = {
  openSignIn: (url) => window.__TAURI_INTERNALS__.invoke('open_signin', { url }),
  signInDone: () => window.__TAURI_INTERNALS__.invoke('signin_done'),
  onSignInClosed: (fn) => window.addEventListener('next-signin-closed', () => fn()),
};
"#;

struct Service(Mutex<Option<CommandChild>>);

fn is_samsung(url: &Url) -> bool {
    matches!(url.host_str(), Some(h) if h == "samsung.com" || h.ends_with(".samsung.com"))
}

fn is_local(url: &Url) -> bool {
    matches!(url.host_str(), Some("127.0.0.1") | Some("localhost"))
}

fn focus_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Opens Samsung sign-in in its own window, attached to the main one. Only Samsung's site and the local
/// callback page may load there; anything else opens in the default browser.
#[tauri::command]
async fn open_signin(app: AppHandle, url: String) -> Result<(), String> {
    let url = Url::parse(&url).map_err(|e| e.to_string())?;
    if url.host_str() != Some("account.samsung.com") {
        return Err("Only Samsung sign-in can be opened here.".into());
    }
    if let Some(w) = app.get_webview_window("signin") {
        let _ = w.set_focus();
        return Ok(());
    }

    let opener = app.clone();
    let mut builder = WebviewWindowBuilder::new(&app, "signin", WebviewUrl::External(url))
        .title("Sign in to Samsung")
        .inner_size(480.0, 720.0)
        .min_inner_size(420.0, 560.0)
        .minimizable(false)
        .center()
        .on_navigation(move |next| {
            if is_samsung(next) || is_local(next) || next.scheme() == "about" {
                true
            } else {
                let _ = opener.shell().open(next.as_str(), None);
                false
            }
        });
    if let Some(main) = app.get_webview_window("main") {
        builder = builder.parent(&main).map_err(|e| e.to_string())?;
    }
    let win = builder.build().map_err(|e| e.to_string())?;

    let handle = app.clone();
    win.on_window_event(move |e| {
        if let WindowEvent::Destroyed = e {
            if let Some(main) = handle.get_webview_window("main") {
                let _ = main.eval("window.dispatchEvent(new Event('next-signin-closed'))");
            }
        }
    });
    Ok(())
}

/// Called by the UI once the certificate is saved; the UI then retries the pending install by itself.
#[tauri::command]
async fn signin_done(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("signin") {
        let _ = w.close();
    }
    focus_main(&app);
    Ok(())
}

fn wait_for_service() -> bool {
    let addr: SocketAddr = SERVICE_ADDR.parse().unwrap();
    let start = Instant::now();
    while start.elapsed() < START_TIMEOUT {
        if TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(120));
    }
    false
}

fn show_failure(app: &AppHandle, message: &str) {
    if let Some(w) = app.get_webview_window("main") {
        let js = format!("window.nextFail && window.nextFail({})", serde_json_string(message));
        let _ = w.eval(&js);
    }
}

fn serde_json_string(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            c if (c as u32) < 0x20 => out.push(' '),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn stop_service(app: &AppHandle) {
    if let Some(state) = app.try_state::<Service>() {
        if let Some(child) = state.0.lock().unwrap().take() {
            let _ = child.kill();
        }
    }
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| focus_main(app)))
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![open_signin, signin_done])
        .setup(|app| {
            let handle = app.handle().clone();

            // Main window starts on the bundled splash and switches to the UI once the service answers.
            let nav_handle = handle.clone();
            let win = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Next Installer")
                .inner_size(920.0, 680.0)
                .min_inner_size(780.0, 560.0)
                .center()
                .title_bar_style(tauri::TitleBarStyle::Overlay)
                .hidden_title(true)
                .background_color(tauri::window::Color(11, 12, 17, 255))
                .initialization_script(BRIDGE)
                .on_navigation(move |url| {
                    if is_local(url) || url.scheme() == "tauri" {
                        true
                    } else {
                        let _ = nav_handle.shell().open(url.as_str(), None);
                        false
                    }
                })
                .build()?;

            // Start the installer service.
            let ui_dir = app.path().resource_dir()?.join("ui");
            let (mut events, child) = app
                .shell()
                .sidecar("next-installer-service")?
                .env("TBI_UI_DIR", ui_dir.to_string_lossy().to_string())
                .env("TBI_PARENT_PID", std::process::id().to_string())
                .spawn()?;
            app.manage(Service(Mutex::new(Some(child))));

            // Watch it: collect stderr so a startup failure can be shown, not swallowed.
            let watch = handle.clone();
            tauri::async_runtime::spawn(async move {
                let mut tail = String::new();
                while let Some(event) = events.recv().await {
                    match event {
                        // Keep the last output from both streams so a failure always says why.
                        CommandEvent::Stderr(line) | CommandEvent::Stdout(line) => {
                            tail.push_str(&String::from_utf8_lossy(&line));
                            tail.push('\n');
                            if tail.len() > 1500 {
                                let cut = tail.len() - 1500;
                                let cut = (cut..tail.len()).find(|i| tail.is_char_boundary(*i)).unwrap_or(0);
                                tail = tail.split_off(cut);
                            }
                        }
                        CommandEvent::Error(err) => {
                            tail.push_str(&err);
                            tail.push('\n');
                        }
                        CommandEvent::Terminated(payload) => {
                            let msg = if tail.contains("EADDRINUSE") {
                                "Another copy of the installer is already running (port 8091 or 4794 is busy). Quit it — or run `pkill -f tizenbrew-installer` in Terminal — then open Next Installer again.".to_string()
                            } else {
                                format!(
                                    "The installer service stopped unexpectedly (exit code {}, signal {}).\n\n{}",
                                    payload.code.map(|c| c.to_string()).unwrap_or_else(|| "none".into()),
                                    payload.signal.map(|s| s.to_string()).unwrap_or_else(|| "none".into()),
                                    tail.trim()
                                )
                            };
                            show_failure(&watch, &msg);
                            break;
                        }
                        _ => {}
                    }
                }
            });

            std::thread::spawn(move || {
                if wait_for_service() {
                    let _ = win.navigate(Url::parse(UI_URL).unwrap());
                } else {
                    show_failure(&handle, "The installer service didn’t start in time. Quit and open Next Installer again.");
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to build Next Installer");

    app.run(|app, event| match event {
        // Closing the main window quits the whole app (and the service with it).
        RunEvent::WindowEvent { label, event: WindowEvent::CloseRequested { .. }, .. } if label == "main" => {
            stop_service(app);
            app.exit(0);
        }
        RunEvent::ExitRequested { .. } | RunEvent::Exit => stop_service(app),
        _ => {}
    });
}

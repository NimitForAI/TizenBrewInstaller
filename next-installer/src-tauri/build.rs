fn main() {
    // The UI is served from the local service (http://127.0.0.1:8091), which Tauri treats as a remote
    // origin. Remote pages may only call app commands an ACL grants, so the two sign-in commands get
    // generated permissions (allow-open-signin, allow-signin-done) granted in capabilities/default.json.
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["open_signin", "signin_done"])),
    )
    .expect("failed to run tauri-build");
}

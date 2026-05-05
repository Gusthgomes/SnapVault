mod commands;

use tauri::{Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_sql::{Builder as SqlBuilder, Migration, MigrationKind};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let migrations = vec![Migration {
        version: 1,
        description: "create_screenshots_table",
        sql: "
            CREATE TABLE IF NOT EXISTS screenshots (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                name        TEXT,
                file_path   TEXT NOT NULL,
                width       INTEGER,
                height      INTEGER,
                created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
            );
        ",
        kind: MigrationKind::Up,
    }];

    tauri::Builder::default()
        .plugin(
            SqlBuilder::default()
                .add_migrations("sqlite:snapvault.db", migrations)
                .build(),
        )
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            commands::capture_screens,
            commands::save_screenshot,
            commands::delete_screenshot_file,
            commands::restore_window,
            commands::make_window_fullscreen,
            commands::get_app_data_dir,
            commands::copy_screenshot_to_clipboard,
        ])
        .setup(|app| {
            // Registra o atalho global Ctrl+Shift+S
            let handle = app.handle().clone();
            app.global_shortcut()
                .on_shortcut("CommandOrControl+Shift+S", move |_app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        let handle = handle.clone();
                        std::thread::spawn(move || {
                            // Captura a tela ANTES de modificar a janela
                            match commands::do_capture_screens() {
                                Ok(captures) => {
                                    if let Some(window) = handle.get_webview_window("main") {
                                        // Emite o evento com os dados das capturas
                                        let _ = window.emit("screenshot-ready", &captures);
                                        // Torna a janela fullscreen e sempre no topo
                                        std::thread::sleep(std::time::Duration::from_millis(100));
                                        let _ = window.set_always_on_top(true);
                                        let _ = window.set_fullscreen(true);
                                        let _ = window.set_focus();
                                    }
                                }
                                Err(e) => {
                                    eprintln!("[SnapVault] Erro na captura: {}", e);
                                }
                            }
                        });
                    }
                })?;

            // Configura o ícone da bandeja do sistema
            let mut tray_builder = tauri::tray::TrayIconBuilder::new()
                .tooltip("SnapVault — Ctrl+Shift+S para capturar");

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }

            let handle_tray = app.handle().clone();
            if let Ok(tray) = tray_builder.build(app) {
                tray.on_tray_icon_event(move |_tray, event| {
                    if let tauri::tray::TrayIconEvent::Click { .. } = event {
                        if let Some(window) = handle_tray.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                });
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Erro ao iniciar o SnapVault");
}

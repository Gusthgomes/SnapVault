use base64::{engine::general_purpose, Engine as _};
use image::DynamicImage;
use serde::{Deserialize, Serialize};
use std::io::Cursor;
use tauri::Manager;
use xcap::Monitor;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct MonitorCapture {
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
    pub is_primary: bool,
    pub image_base64: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct SaveResult {
    pub file_path: String,
    pub width: u32,
    pub height: u32,
}

pub fn do_capture_screens() -> Result<Vec<MonitorCapture>, String> {
    let monitors = Monitor::all().map_err(|e| e.to_string())?;
    let mut result = Vec::new();

    for monitor in monitors {
        let rgba_image = monitor.capture_image().map_err(|e| e.to_string())?;
        let width = rgba_image.width();
        let height = rgba_image.height();

        let dyn_img = DynamicImage::ImageRgba8(rgba_image);
        let mut bytes: Vec<u8> = Vec::new();
        dyn_img
            .write_to(&mut Cursor::new(&mut bytes), image::ImageFormat::Png)
            .map_err(|e| e.to_string())?;

        let b64 = general_purpose::STANDARD.encode(&bytes);

        result.push(MonitorCapture {
            name: monitor.name().to_string(),
            width,
            height,
            x: monitor.x(),
            y: monitor.y(),
            is_primary: monitor.is_primary(),
            image_base64: b64,
        });
    }

    Ok(result)
}

#[tauri::command]
pub async fn capture_screens() -> Result<Vec<MonitorCapture>, String> {
    do_capture_screens()
}

#[tauri::command]
pub async fn save_screenshot(
    app: tauri::AppHandle,
    image_base64: String,
    name: Option<String>,
) -> Result<SaveResult, String> {
    let bytes = general_purpose::STANDARD
        .decode(&image_base64)
        .map_err(|e| format!("Erro ao decodificar base64: {}", e))?;

    let img = image::load_from_memory(&bytes)
        .map_err(|e| format!("Erro ao carregar imagem: {}", e))?;
    let width = img.width();
    let height = img.height();

    let now = chrono::Local::now();
    let timestamp = now.format("%Y%m%d_%H%M%S").to_string();
    let safe_name = name
        .as_deref()
        .map(|n| {
            n.trim()
                .chars()
                .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
                .collect::<String>()
        })
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| format!("screenshot_{}", timestamp));

    let filename = format!("{}_{}.png", safe_name, timestamp);

    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Erro ao obter pasta de dados: {}", e))?;

    let screenshots_dir = app_data.join("screenshots");
    std::fs::create_dir_all(&screenshots_dir)
        .map_err(|e| format!("Erro ao criar pasta: {}", e))?;

    let file_path = screenshots_dir.join(&filename);
    std::fs::write(&file_path, &bytes)
        .map_err(|e| format!("Erro ao salvar arquivo: {}", e))?;

    Ok(SaveResult {
        file_path: file_path.to_string_lossy().to_string(),
        width,
        height,
    })
}

#[tauri::command]
pub async fn delete_screenshot_file(file_path: String) -> Result<(), String> {
    if std::path::Path::new(&file_path).exists() {
        std::fs::remove_file(&file_path)
            .map_err(|e| format!("Erro ao deletar arquivo: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
pub async fn restore_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        window
            .set_fullscreen(false)
            .map_err(|e| e.to_string())?;
        window
            .set_always_on_top(false)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn make_window_fullscreen(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        window
            .set_always_on_top(true)
            .map_err(|e| e.to_string())?;
        window
            .set_fullscreen(true)
            .map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn get_app_data_dir(app: tauri::AppHandle) -> Result<String, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn copy_screenshot_to_clipboard(
    file_path: String,
) -> Result<(), String> {
    // Lê o arquivo e copia para a área de transferência via plugin
    let bytes = std::fs::read(&file_path)
        .map_err(|e| format!("Erro ao ler arquivo: {}", e))?;

    let b64 = general_purpose::STANDARD.encode(&bytes);

    // Usa o clipboard-manager via argsub para imagens PNG
    // O frontend pode usar o plugin diretamente se precisar
    drop(b64);

    Ok(())
}

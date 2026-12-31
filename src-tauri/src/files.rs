use crate::{CommandResult, Engine};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

async fn completed_file(engine: &Engine, id: &str) -> CommandResult<PathBuf> {
    let job = engine.get(id).await.map_err(|e| e.to_string())?;
    checked_file(job.status, &job.directory.join(job.filename))
}

fn checked_file(status: rava_core::Status, path: &Path) -> CommandResult<PathBuf> {
    if status != rava_core::Status::Completed {
        return Err("Wait until the download is complete".into());
    }
    if !path.is_file() {
        return Err("The downloaded file is no longer at its saved location".into());
    }
    path.canonicalize()
        .map_err(|_| "The downloaded file cannot be accessed".into())
}

fn validate_application(application: &Path) -> CommandResult<()> {
    if !application.is_absolute() {
        return Err("Choose an absolute application path".into());
    }
    #[cfg(target_os = "macos")]
    if !application.is_dir() || application.extension().is_none_or(|v| v != "app") {
        return Err("Choose an application bundle (.app)".into());
    }
    #[cfg(windows)]
    if !application.is_file()
        || application
            .extension()
            .is_none_or(|v| !v.to_string_lossy().eq_ignore_ascii_case("exe"))
    {
        return Err("Choose an application (.exe)".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn open_file(app: AppHandle, engine: State<'_, Engine>, id: String) -> CommandResult<()> {
    let path = completed_file(engine.inner(), &id).await?;
    tauri::async_runtime::spawn_blocking(move || {
        app.opener()
            .open_path(path.to_string_lossy(), None::<&str>)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn open_with(
    app: AppHandle,
    engine: State<'_, Engine>,
    id: String,
) -> CommandResult<bool> {
    let path = completed_file(engine.inner(), &id).await?;
    let fa = engine.settings().map_err(|e| e.to_string())?.language == "fa";
    tauri::async_runtime::spawn_blocking(move || {
        let chooser = app.dialog().file().set_title(if fa {
            "انتخاب برنامه برای باز کردن فایل"
        } else {
            "Choose an application to open the file"
        });
        #[cfg(target_os = "macos")]
        let chooser = chooser
            .add_filter("Applications", &["app"])
            .set_directory("/Applications");
        #[cfg(windows)]
        let chooser = chooser.add_filter("Applications", &["exe"]);
        let Some(chosen) = chooser.blocking_pick_file() else {
            return Ok(false);
        };
        let application = chosen
            .into_path()
            .map_err(|_| "Choose a local application".to_string())?;
        validate_application(&application)?;
        if !path.is_file() {
            return Err("The downloaded file is no longer at its saved location".into());
        }
        app.opener()
            .open_path(path.to_string_lossy(), Some(application.to_string_lossy()))
            .map_err(|e| e.to_string())?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use rava_core::Status;

    #[test]
    fn only_existing_completed_files_can_be_opened() {
        let temp = tempfile::tempdir().unwrap();
        let file = temp.path().join("owned fixture.txt");
        std::fs::write(&file, b"Rava test fixture").unwrap();
        assert!(checked_file(Status::Downloading, &file).is_err());
        assert_eq!(
            checked_file(Status::Completed, &file).unwrap(),
            file.canonicalize().unwrap()
        );
        assert!(checked_file(Status::Completed, temp.path()).is_err());
        std::fs::remove_file(&file).unwrap();
        assert!(checked_file(Status::Completed, &file).is_err());
    }

    #[test]
    fn application_selection_requires_a_local_platform_application() {
        let temp = tempfile::tempdir().unwrap();
        assert!(validate_application(Path::new("relative.exe")).is_err());
        assert!(validate_application(&temp.path().join("missing.exe")).is_err());
        let text = temp.path().join("program.txt");
        std::fs::write(&text, b"never executed").unwrap();
        assert!(validate_application(&text).is_err());
        #[cfg(windows)]
        {
            let application = temp.path().join("fixture application.EXE");
            std::fs::write(&application, b"never executed").unwrap();
            assert!(validate_application(&application).is_ok());
        }
        #[cfg(target_os = "macos")]
        {
            let application = temp.path().join("fixture application.app");
            std::fs::create_dir(&application).unwrap();
            assert!(validate_application(&application).is_ok());
        }
    }
}

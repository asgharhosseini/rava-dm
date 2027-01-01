use crate::{CommandResult, Engine};
use rava_core::{EndAction, EndEvent};
use serde::Serialize;
use std::{collections::HashSet, sync::Arc, time::Duration};
use tauri::{AppHandle, Manager as _, State, WebviewUrl, WebviewWindowBuilder};

#[derive(Debug, Clone, Serialize)]
pub struct EndNotice {
    pub event: EndEvent,
    pub execute_at: Option<u64>,
    pub error: Option<String>,
}

#[derive(Default)]
struct Planner {
    current: Option<EndNotice>,
    suppressed: HashSet<String>,
}
impl Planner {
    fn update(&mut self, events: Vec<EndEvent>, busy: bool, time: u64, delay: u64) -> bool {
        if self.current.as_ref().is_some_and(|p| p.error.is_some()) {
            return false;
        }
        let next = events
            .into_iter()
            .rfind(|e| !self.suppressed.contains(&e.id));
        let Some(next) = next else {
            self.current = None;
            return false;
        };
        if self.current.as_ref().is_none_or(|p| p.event.id != next.id) {
            self.current = Some(EndNotice {
                event: next,
                execute_at: None,
                error: None,
            });
        }
        let Some(current) = self.current.as_mut() else {
            return false;
        };
        if busy {
            current.execute_at = None;
            return false;
        }
        time >= *current.execute_at.get_or_insert(time.saturating_add(delay))
    }
}

#[derive(Default)]
pub struct PostActions {
    inner: tokio::sync::Mutex<Planner>,
    gate: tokio::sync::Mutex<()>,
}
struct EndGuard<'a>(&'a Engine);
impl Drop for EndGuard<'_> {
    fn drop(&mut self) {
        self.0.finish_end_action();
    }
}
impl PostActions {
    pub async fn notice(&self) -> Option<EndNotice> {
        self.inner.lock().await.current.clone()
    }
}

async fn cancel(app: &AppHandle, engine: &Engine) -> CommandResult<()> {
    let state = app.state::<PostActions>();
    let _gate = state.gate.lock().await;
    let mut planner = state.inner.lock().await;
    if let Some(current) = planner.current.take() {
        planner.suppressed.insert(current.event.id);
    }
    let events = engine.pending_end_actions().map_err(|e| e.to_string())?;
    planner.suppressed.extend(events.into_iter().map(|e| e.id));
    engine.clear_end_actions().map_err(|e| e.to_string())?;
    engine.finish_end_action();
    if let Some(window) = app.get_webview_window("end-action") {
        window.destroy().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn cancel_end_action(app: AppHandle, engine: State<'_, Engine>) -> CommandResult<()> {
    cancel(&app, engine.inner()).await
}

pub fn cancel_from_close(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let engine = app.state::<Engine>().inner().clone();
        if let Err(error) = cancel(&app, &engine).await {
            eprintln!("Cannot cancel end action: {error}");
        }
    });
}

fn warning(app: &AppHandle) -> CommandResult<()> {
    if app.get_webview_window("end-action").is_none() {
        WebviewWindowBuilder::new(
            app,
            "end-action",
            WebviewUrl::App("index.html?end-action=1".into()),
        )
        .title("Rava")
        .inner_size(440.0, 280.0)
        .min_inner_size(360.0, 240.0)
        .always_on_top(true)
        .focused(false)
        .build()
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[derive(Debug, PartialEq, Eq)]
struct PowerCommand {
    program: String,
    args: Vec<String>,
}
fn power_command(
    action: EndAction,
    platform: &str,
    system_root: &str,
) -> CommandResult<PowerCommand> {
    let (program,args): (String,Vec<String>) = match (platform,action) {
        ("windows",EndAction::Shutdown) => (format!("{system_root}\\System32\\shutdown.exe"),vec!["/s".into(),"/t".into(),"0".into()]),
        ("windows",EndAction::Sleep) => (format!("{system_root}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"), vec!["-NoProfile".into(),"-NonInteractive".into(),"-Command".into(),"Add-Type -AssemblyName System.Windows.Forms; if (-not [System.Windows.Forms.Application]::SetSuspendState([System.Windows.Forms.PowerState]::Suspend, $false, $false)) { throw 'Windows could not enter Sleep' }".into()]),
        ("macos",EndAction::Sleep) => ("/usr/bin/osascript".into(),vec!["-e".into(),"tell application \"System Events\" to sleep".into()]),
        ("macos",EndAction::Shutdown) => ("/usr/bin/osascript".into(),vec!["-e".into(),"tell application \"System Events\" to shut down".into()]),
        _ => return Err("This action is not supported on this platform".into()),
    };
    Ok(PowerCommand { program, args })
}

#[cfg(not(test))]
fn execute_power(action: EndAction) -> CommandResult<()> {
    let system_root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
    let spec = power_command(action, std::env::consts::OS, &system_root)?;
    let mut command = std::process::Command::new(spec.program);
    command.args(spec.args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let result = command.output().map_err(|e| e.to_string())?;
    if !result.status.success() {
        return Err(format!(
            "The operating system declined the action: {}",
            String::from_utf8_lossy(&result.stderr).trim()
        ));
    }
    Ok(())
}
#[cfg(test)]
fn execute_power(_action: EndAction) -> CommandResult<()> {
    Err("Real power actions are disabled in test builds".into())
}

pub fn monitor(app: AppHandle, engine: &Engine) {
    let weak = Arc::downgrade(engine);
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_millis(400)).await;
            let Some(engine) = weak.upgrade() else {
                break;
            };
            if let Err(error) = tick(&app, &engine).await {
                eprintln!("End action: {error}");
            }
        }
    });
}

async fn tick(app: &AppHandle, engine: &Engine) -> CommandResult<()> {
    let state = app.state::<PostActions>();
    let _gate = state.gate.lock().await;
    let settings = engine.settings().map_err(|e| e.to_string())?;
    let jobs = engine.list().await;
    let events = engine
        .pending_end_actions()
        .map_err(|e| e.to_string())?
        .into_iter()
        .filter(|e| e.still_applies(&jobs, &settings))
        .collect();
    let busy = engine.end_action_busy().await.map_err(|e| e.to_string())?
        || app.state::<crate::updater::Updates>().is_running();
    let mut planner = state.inner.lock().await;
    let due = planner.update(events, busy, rava_core::now(), settings.end_action_delay);
    let Some(notice) = planner.current.clone() else {
        if let Some(window) = app.get_webview_window("end-action") {
            let _ = window.destroy();
        }
        return Ok(());
    };
    if notice.execute_at.is_some() || notice.error.is_some() {
        if let Err(error) = warning(app) {
            if let Some(current) = &mut planner.current {
                current.error = Some(error);
            }
            return Ok(());
        }
    }
    if !due {
        return Ok(());
    }
    drop(planner);
    if !engine.begin_end_action().await.map_err(|e| e.to_string())? {
        if let Some(current) = state.inner.lock().await.current.as_mut() {
            current.execute_at = None;
        }
        return Ok(());
    }
    let _freeze = EndGuard(engine);
    if app.state::<crate::updater::Updates>().is_running()
        || !notice.event.still_applies(
            &engine.list().await,
            &engine.settings().map_err(|e| e.to_string())?,
        )
    {
        engine.finish_end_action();
        state.inner.lock().await.current = None;
        return Ok(());
    }
    if let Err(error) = engine.clear_end_actions() {
        engine.finish_end_action();
        return Err(error.to_string());
    }
    if let Some(window) = app.get_webview_window("end-action") {
        let _ = window.destroy();
    }
    if notice.event.action == EndAction::Quit {
        app.exit(0);
        return Ok(());
    }
    let result = tauri::async_runtime::spawn_blocking(move || execute_power(notice.event.action))
        .await
        .map_err(|e| e.to_string())
        .and_then(|result| result);
    engine.finish_end_action();
    match result {
        Ok(()) => state.inner.lock().await.current = None,
        Err(error) => {
            let mut p = state.inner.lock().await;
            if let Some(current) = &mut p.current {
                current.error = Some(error);
                current.execute_at = None;
            }
            warning(app)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn event() -> EndEvent {
        EndEvent {
            id: "fixture".into(),
            download_id: "owned".into(),
            queue: "Work".into(),
            name: "Owned fixture".into(),
            source: rava_core::EndSource::Queue,
            action: EndAction::Shutdown,
        }
    }
    #[test]
    fn countdown_waits_for_idle_restarts_on_new_work_and_cancel_suppresses_the_batch() {
        let mut planner = Planner::default();
        assert!(!planner.update(vec![event()], true, 100, 60));
        assert_eq!(planner.current.as_ref().unwrap().execute_at, None);
        assert!(!planner.update(vec![event()], false, 120, 60));
        assert_eq!(planner.current.as_ref().unwrap().execute_at, Some(180));
        assert!(!planner.update(vec![event()], true, 150, 60));
        assert!(!planner.update(vec![event()], false, 160, 60));
        assert_eq!(planner.current.as_ref().unwrap().execute_at, Some(220));
        assert!(!planner.update(vec![event()], false, 219, 60));
        assert!(planner.update(vec![event()], false, 220, 60));
        planner.suppressed.insert(event().id);
        planner.current = None;
        assert!(!planner.update(vec![event()], false, 300, 60));
        assert!(planner.current.is_none());
    }
    #[test]
    fn operating_system_commands_are_fixed_nonforcing_and_never_executed_by_tests() {
        let shutdown = power_command(EndAction::Shutdown, "windows", "C:\\Windows").unwrap();
        assert_eq!(shutdown.args, vec!["/s", "/t", "0"]);
        assert!(!shutdown.args.iter().any(|v| v == "/f"));
        let sleep = power_command(EndAction::Sleep, "windows", "C:\\Windows").unwrap();
        assert!(sleep.args.last().unwrap().contains("$false, $false"));
        assert_eq!(
            power_command(EndAction::Shutdown, "macos", "")
                .unwrap()
                .args[1],
            "tell application \"System Events\" to shut down"
        );
        assert!(power_command(EndAction::None, "windows", "").is_err());
        assert!(execute_power(EndAction::Shutdown).is_err());
    }
}

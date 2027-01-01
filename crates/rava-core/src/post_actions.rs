use crate::{Download, EndAction, Intake, IntakeState, Settings, Status, Store};
use anyhow::Result;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EndSource {
    Download,
    Queue,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndEvent {
    pub id: String,
    pub download_id: String,
    pub queue: String,
    pub name: String,
    pub source: EndSource,
    pub action: EndAction,
}

fn downloads(conn: &Connection) -> Result<Vec<Download>> {
    let mut query = conn.prepare("SELECT payload FROM downloads")?;
    let rows = query.query_map([], |row| row.get::<_, String>(0))?;
    rows.map(|row| Ok(serde_json::from_str(&row?)?)).collect()
}

pub(crate) fn record(conn: &Connection, job: &Download, settings: &Settings) -> Result<()> {
    let queue_action = settings
        .queue_options
        .get(&job.queue)
        .map(|o| o.end_action)
        .unwrap_or_default();
    let action = job
        .end_action
        .unwrap_or(if queue_action == EndAction::None {
            settings.download_end_action
        } else {
            EndAction::None
        });
    let mut event = EndEvent {
        id: format!("download:{}", job.id),
        download_id: job.id.clone(),
        queue: job.queue.clone(),
        name: job.filename.clone(),
        source: EndSource::Download,
        action,
    };
    if action != EndAction::None {
        conn.execute(
            "INSERT OR IGNORE INTO end_actions(id,payload) VALUES(?1,?2)",
            params![event.id, serde_json::to_string(&event)?],
        )?;
    }
    if queue_action != EndAction::None
        && downloads(conn)?
            .iter()
            .filter(|j| j.queue == job.queue)
            .all(|j| j.status == Status::Completed)
    {
        event.id = format!("queue:{}", job.id);
        event.name = job.queue.clone();
        event.source = EndSource::Queue;
        event.action = queue_action;
        conn.execute(
            "INSERT OR IGNORE INTO end_actions(id,payload) VALUES(?1,?2)",
            params![event.id, serde_json::to_string(&event)?],
        )?;
    }
    Ok(())
}

impl Store {
    pub fn pending_end_actions(&self) -> Result<Vec<EndEvent>> {
        let conn = self
            .connection
            .lock()
            .map_err(|_| anyhow::anyhow!("Storage lock failed"))?;
        let mut query = conn.prepare("SELECT payload FROM end_actions ORDER BY rowid")?;
        let rows = query.query_map([], |row| row.get::<_, String>(0))?;
        rows.map(|row| Ok(serde_json::from_str(&row?)?)).collect()
    }
    pub fn clear_end_actions(&self) -> Result<()> {
        let conn = self
            .connection
            .lock()
            .map_err(|_| anyhow::anyhow!("Storage lock failed"))?;
        conn.execute("DELETE FROM end_actions", [])?;
        Ok(())
    }
    pub(crate) fn has_pending_intakes(&self) -> Result<bool> {
        let conn = self
            .connection
            .lock()
            .map_err(|_| anyhow::anyhow!("Storage lock failed"))?;
        let mut query = conn.prepare("SELECT payload FROM intake")?;
        let rows = query.query_map([], |row| row.get::<_, String>(0))?;
        for row in rows {
            let item: Intake = serde_json::from_str(&row?)?;
            if item.state == IntakeState::Committed
                || (matches!(item.state, IntakeState::Awaiting | IntakeState::Ready)
                    && item.expires_at > crate::now())
            {
                return Ok(true);
            }
        }
        Ok(false)
    }
}

impl EndEvent {
    pub fn still_applies(&self, jobs: &[Download], settings: &Settings) -> bool {
        let Some(job) = jobs
            .iter()
            .find(|j| j.id == self.download_id && j.status == Status::Completed)
        else {
            return false;
        };
        let queue_action = settings
            .queue_options
            .get(&job.queue)
            .map(|o| o.end_action)
            .unwrap_or_default();
        match self.source {
            EndSource::Download => {
                job.end_action
                    .unwrap_or(if queue_action == EndAction::None {
                        settings.download_end_action
                    } else {
                        EndAction::None
                    })
                    == self.action
            }
            EndSource::Queue => {
                job.queue == self.queue
                    && queue_action == self.action
                    && jobs
                        .iter()
                        .filter(|j| j.queue == self.queue)
                        .all(|j| j.status == Status::Completed)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{AddRequest, Manager, QueueOptions};
    fn add(store: &Store, action: Option<EndAction>) -> Download {
        store
            .enqueue(AddRequest {
                url: format!("https://example.test/owned.bin?id={}", uuid::Uuid::new_v4()),
                paused: Some(true),
                end_action: action,
                ..Default::default()
            })
            .unwrap()
    }
    fn complete(store: &Store, job: &mut Download) {
        job.status = Status::Completed;
        store.save_result(job).unwrap();
    }
    #[test]
    fn defaults_and_explicit_none_never_trigger_and_global_action_tracks_live_settings() {
        let root = tempfile::tempdir().unwrap();
        let store = Store::open(root.path()).unwrap();
        assert_eq!(
            store.settings().unwrap().download_end_action,
            EndAction::None
        );
        let mut job = add(&store, None);
        complete(&store, &mut job);
        assert!(store.pending_end_actions().unwrap().is_empty());
        store
            .update_settings(|s| s.download_end_action = EndAction::Sleep)
            .unwrap();
        let mut disabled = add(&store, Some(EndAction::None));
        complete(&store, &mut disabled);
        assert!(store.pending_end_actions().unwrap().is_empty());
        let mut inherited = add(&store, None);
        complete(&store, &mut inherited);
        let events = store.pending_end_actions().unwrap();
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].action, EndAction::Sleep);
        assert!(events[0].still_applies(&store.list().unwrap(), &store.settings().unwrap()));
        store
            .update_settings(|s| s.download_end_action = EndAction::None)
            .unwrap();
        assert!(!events[0].still_applies(&store.list().unwrap(), &store.settings().unwrap()));
        // Saving a preference after an old completion does not create an event.
        store.clear_end_actions().unwrap();
        store
            .update_settings(|s| s.download_end_action = EndAction::Shutdown)
            .unwrap();
        assert!(store.pending_end_actions().unwrap().is_empty());
    }
    #[test]
    fn queue_action_requires_all_successful_and_overrides_the_inherited_download_action() {
        let root = tempfile::tempdir().unwrap();
        let store = Store::open(root.path()).unwrap();
        store
            .update_settings(|s| {
                s.download_end_action = EndAction::Shutdown;
                s.queue_options.insert(
                    "Main queue".into(),
                    QueueOptions {
                        end_action: EndAction::Sleep,
                        ..Default::default()
                    },
                );
            })
            .unwrap();
        let mut first = add(&store, None);
        let mut last = add(&store, None);
        complete(&store, &mut first);
        assert!(store.pending_end_actions().unwrap().is_empty());
        last.status = Status::Failed;
        store.save_result(&last).unwrap();
        assert!(store.pending_end_actions().unwrap().is_empty());
        complete(&store, &mut last);
        complete(&store, &mut last); // Idempotent final persistence.
        let events = store.pending_end_actions().unwrap();
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].source, EndSource::Queue);
        assert_eq!(events[0].action, EndAction::Sleep);
        assert!(events[0].still_applies(&store.list().unwrap(), &store.settings().unwrap()));
        let _new_work = add(&store, None);
        assert!(!events[0].still_applies(&store.list().unwrap(), &store.settings().unwrap()));
    }
    #[tokio::test]
    async fn restart_discards_old_actions_intakes_block_execution_and_overrides_persist() {
        let root = tempfile::tempdir().unwrap();
        let store = Store::open(root.path()).unwrap();
        let mut job = add(&store, Some(EndAction::Quit));
        complete(&store, &mut job);
        assert_eq!(store.pending_end_actions().unwrap().len(), 1);
        let manager = Manager::open(root.path()).unwrap();
        assert!(store.pending_end_actions().unwrap().is_empty());
        assert!(manager
            .set_download_end_action(&job.id, Some(EndAction::Sleep))
            .await
            .is_err());
        assert!(manager.begin_end_action().await.unwrap());
        manager.finish_end_action();
        let intake = manager
            .prepare(AddRequest {
                url: "https://example.test/test.bin".into(),
                ..Default::default()
            })
            .unwrap();
        assert!(!manager.begin_end_action().await.unwrap());
        manager.decline(&intake.id).unwrap();
        assert!(manager.begin_end_action().await.unwrap());
        manager.finish_end_action();
        let paused = manager
            .add(AddRequest {
                url: "https://example.test/other.bin".into(),
                paused: Some(true),
                ..Default::default()
            })
            .await
            .unwrap();
        manager
            .set_download_end_action(&paused.id, Some(EndAction::None))
            .await
            .unwrap();
        assert_eq!(
            store
                .list()
                .unwrap()
                .iter()
                .find(|j| j.id == paused.id)
                .unwrap()
                .end_action,
            Some(EndAction::None)
        );
        let mut settings = manager.settings().unwrap();
        settings.end_action_delay = 0;
        assert!(manager.save_settings(&settings).is_err());
    }
}

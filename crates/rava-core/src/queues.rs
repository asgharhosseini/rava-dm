use crate::{
    queue_name, storage::read_settings, Download, Intake, IntakeState, QueueEdit, Settings, Store,
};
use anyhow::{bail, Result};
use rusqlite::{params, Connection};

fn jobs(conn: &Connection) -> Result<Vec<Download>> {
    let mut query = conn.prepare("SELECT payload FROM downloads ORDER BY rowid")?;
    let result = query
        .query_map([], |row| row.get::<_, String>(0))?
        .map(|row| Ok(serde_json::from_str(&row?)?))
        .collect::<Result<Vec<_>>>()?;
    Ok(result)
}

fn pending(conn: &Connection) -> Result<Vec<Intake>> {
    let mut query = conn.prepare("SELECT payload FROM intake ORDER BY rowid")?;
    let result = query
        .query_map([], |row| row.get::<_, String>(0))?
        .map(|row| Ok(serde_json::from_str(&row?)?))
        .collect::<Result<Vec<Intake>>>()?;
    Ok(result
        .into_iter()
        .filter(|item| {
            matches!(
                item.state,
                IntakeState::Awaiting | IntakeState::Ready | IntakeState::Committed
            )
        })
        .collect())
}

fn names(settings: &Settings, jobs: &[Download], pending: &[Intake]) -> Vec<String> {
    let mut names = vec!["Main queue".to_string()];
    for name in settings
        .saved_queues
        .iter()
        .chain(jobs.iter().map(|j| &j.queue))
        .chain(
            pending
                .iter()
                .filter_map(|item| item.request.queue.as_ref()),
        )
    {
        if !names.iter().any(|q| q == name) {
            names.push(name.clone());
        }
    }
    names
}

impl Store {
    pub fn queue_names(&self) -> Result<Vec<String>> {
        let conn = self
            .connection
            .lock()
            .map_err(|_| anyhow::anyhow!("Storage lock failed"))?;
        Ok(names(
            &read_settings(&conn)?,
            &jobs(&conn)?,
            &pending(&conn)?,
        ))
    }

    pub(crate) fn edit_queue(&self, edit: &QueueEdit) -> Result<Vec<Download>> {
        self.edit_queue_inner(edit, false)
    }

    pub(crate) fn validate_queue_edit(&self, edit: &QueueEdit) -> Result<()> {
        self.edit_queue_inner(edit, true).map(|_| ())
    }

    fn edit_queue_inner(&self, edit: &QueueEdit, validate_only: bool) -> Result<Vec<Download>> {
        let mut conn = self
            .connection
            .lock()
            .map_err(|_| anyhow::anyhow!("Storage lock failed"))?;
        let tx = conn.transaction()?;
        let mut settings = read_settings(&tx)?;
        let mut jobs = jobs(&tx)?;
        let mut pending = pending(&tx)?;
        let mut catalog = names(&settings, &jobs, &pending);
        let (old, replacement) = match edit {
            QueueEdit::Create { name } => {
                let name = queue_name(name)?;
                if catalog
                    .iter()
                    .any(|q| q.to_lowercase() == name.to_lowercase())
                {
                    bail!("A queue with this name already exists");
                }
                if catalog.len() >= 1000 {
                    bail!("The queue limit has been reached");
                }
                catalog.push(name);
                (None, None)
            }
            QueueEdit::Rename { name, new_name } => {
                if name == "Main queue" {
                    bail!("The main queue cannot be renamed");
                }
                if !catalog.contains(name) {
                    bail!("Queue not found");
                }
                let new_name = queue_name(new_name)?;
                if catalog
                    .iter()
                    .any(|q| q != name && q.to_lowercase() == new_name.to_lowercase())
                {
                    bail!("A queue with this name already exists");
                }
                for entry in &mut catalog {
                    if entry == name {
                        *entry = new_name.clone();
                    }
                }
                for entry in &mut settings.paused_queues {
                    if entry == name {
                        *entry = new_name.clone();
                    }
                }
                if let Some(options) = settings.queue_options.remove(name) {
                    settings.queue_options.insert(new_name.clone(), options);
                }
                (Some(name.as_str()), Some(new_name))
            }
            QueueEdit::Delete { name, target } => {
                if name == "Main queue" {
                    bail!("The main queue cannot be deleted");
                }
                if !catalog.contains(name) {
                    bail!("Queue not found");
                }
                let occupied = jobs.iter().any(|job| job.queue == *name)
                    || pending
                        .iter()
                        .any(|item| item.request.queue.as_deref() == Some(name));
                if occupied && target.is_none() {
                    bail!("Choose a destination queue before removing a populated queue");
                }
                let target = target.as_deref().unwrap_or("Main queue");
                if target == name || !catalog.iter().any(|q| q == target) {
                    bail!("Choose an existing destination queue");
                }
                catalog.retain(|q| q != name);
                settings.paused_queues.retain(|q| q != name);
                settings.queue_options.remove(name);
                (Some(name.as_str()), Some(target.to_string()))
            }
        };
        if validate_only {
            return Ok(jobs);
        }
        if let (Some(old), Some(new)) = (old, replacement.as_deref()) {
            for job in &mut jobs {
                if job.queue == old {
                    job.queue = new.to_string();
                    tx.execute(
                        "UPDATE downloads SET payload=?1 WHERE id=?2",
                        params![serde_json::to_string(job)?, job.id],
                    )?;
                }
            }
            for item in &mut pending {
                if item.request.queue.as_deref() == Some(old) {
                    if !item.queue_redirects.iter().any(|q| q == old) {
                        item.queue_redirects.push(old.to_string());
                    }
                    item.request.queue = Some(new.to_string());
                    tx.execute(
                        "UPDATE intake SET payload=?1 WHERE id=?2",
                        params![serde_json::to_string(item)?, item.id],
                    )?;
                }
            }
            if settings.last_queue == old {
                settings.last_queue = new.to_string();
            }
            if settings.default_queue == old {
                settings.default_queue = new.to_string();
            }
        }
        settings.saved_queues = catalog;
        settings.validate()?;
        tx.execute("INSERT INTO settings(id,payload) VALUES(1,?1) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload", [serde_json::to_string(&settings)?])?;
        tx.commit()?;
        Ok(jobs)
    }
}

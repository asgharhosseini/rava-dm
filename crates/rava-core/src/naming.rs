use crate::{safe_filename, AddRequest, Download, NamingMode, Settings};
use anyhow::{bail, Result};
use std::path::Path;

fn url_name(value: &str) -> Option<String> {
    url::Url::parse(value)
        .ok()?
        .path_segments()?
        .next_back()
        .filter(|v| !v.is_empty())
        .map(|v| {
            percent_encoding::percent_decode_str(v)
                .decode_utf8_lossy()
                .into_owned()
        })
}

fn extension(value: &str) -> Option<String> {
    let ext = Path::new(value).extension()?.to_str()?;
    (ext.len() <= 10 && !ext.is_empty() && ext.chars().all(|c| c.is_ascii_alphanumeric()))
        .then(|| ext.to_lowercase())
}

fn mime_extension(mime: Option<&str>) -> Option<&'static str> {
    Some(
        match mime?
            .split(';')
            .next()?
            .trim()
            .to_ascii_lowercase()
            .as_str()
        {
            "video/mp4" => "mp4",
            "video/webm" => "webm",
            "video/ogg" => "ogv",
            "video/quicktime" => "mov",
            "video/x-matroska" => "mkv",
            "audio/mpeg" => "mp3",
            "audio/mp4" => "m4a",
            "audio/ogg" => "ogg",
            "audio/flac" => "flac",
            "application/pdf" => "pdf",
            "application/zip" => "zip",
            "image/jpeg" => "jpg",
            "image/png" => "png",
            "text/plain" => "txt",
            _ => return None,
        },
    )
}

pub fn meaningful_filename(name: &str) -> bool {
    let stem = Path::new(name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    let lower = stem.to_lowercase();
    if stem.chars().count() < 3
        || [
            "download",
            "file",
            "video",
            "audio",
            "videoplayback",
            "index",
            "blob",
            "media",
            "stream",
            "playlist",
            "master",
            "output",
            "attachment",
        ]
        .contains(&lower.as_str())
    {
        return false;
    }
    let compact: String = stem.chars().filter(|c| !matches!(c, '-' | '_')).collect();
    if compact.chars().all(|c| c.is_ascii_digit())
        || (compact.len() >= 12 && compact.chars().all(|c| c.is_ascii_hexdigit()))
    {
        return false;
    }
    // Long opaque IDs generally mix letters and digits without word separators.
    !(compact.len() >= 20
        && !stem.contains([' ', '.'])
        && compact.chars().all(|c| c.is_ascii_alphanumeric())
        && compact.chars().any(|c| c.is_ascii_digit()))
}

fn titled(title: &str, ext: &str) -> String {
    let clean = safe_filename(&title.split_whitespace().collect::<Vec<_>>().join(" "));
    let suffix = format!(".{ext}");
    let stem = if clean.to_lowercase().ends_with(&suffix) {
        &clean[..clean.len() - suffix.len()]
    } else {
        &clean
    };
    let mut remaining = 180usize.saturating_sub(suffix.len());
    let bounded: String = stem
        .chars()
        .take_while(|c| {
            if c.len_utf8() > remaining {
                false
            } else {
                remaining -= c.len_utf8();
                true
            }
        })
        .collect();
    safe_filename(&format!(
        "{}{}",
        bounded.trim_end_matches([' ', '.']),
        suffix
    ))
}

pub fn suggest_filename(
    request: &AddRequest,
    settings: &Settings,
    server: Option<&str>,
    mime: Option<&str>,
) -> String {
    if !request.filename_is_suggestion {
        if let Some(name) = request.filename.as_deref().filter(|s| !s.trim().is_empty()) {
            return safe_filename(name);
        }
    }
    let url = url_name(&request.url);
    let original = server
        .filter(|s| !s.trim().is_empty())
        .or(if request.media.is_some() {
            request.filename.as_deref()
        } else {
            url.as_deref()
        })
        .or(request.filename.as_deref())
        .unwrap_or("download.bin");
    let ext = if request.media.is_some() {
        request
            .filename
            .as_deref()
            .and_then(extension)
            .filter(|e| matches!(e.as_str(), "mkv" | "mp4"))
            .unwrap_or_else(|| "mkv".into())
    } else {
        mime_extension(mime)
            .map(str::to_string)
            .or_else(|| extension(original))
            .or_else(|| request.filename.as_deref().and_then(extension))
            .or_else(|| url.as_deref().and_then(extension))
            .unwrap_or_else(|| "bin".into())
    };
    let title = request
        .media_title
        .as_deref()
        .filter(|v| !v.trim().is_empty())
        .or(request
            .page_title
            .as_deref()
            .filter(|v| !v.trim().is_empty()));
    if settings.naming_mode == NamingMode::PageTitle
        || (settings.naming_mode == NamingMode::Smart && !meaningful_filename(original))
    {
        if let Some(title) = title {
            return titled(title, &ext);
        }
    }
    if request.media.is_some()
        || extension(original).is_none()
        || mime_extension(mime).is_some_and(|e| extension(original).is_some_and(|old| old != e))
    {
        let stem = Path::new(original)
            .file_stem()
            .and_then(|v| v.to_str())
            .unwrap_or("download");
        return titled(stem, &ext);
    }
    safe_filename(original)
}

pub fn available_filename(
    directory: &Path,
    filename: &str,
    reserved: &[Download],
) -> Result<String> {
    let path = Path::new(filename);
    let stem = path
        .file_stem()
        .and_then(|v| v.to_str())
        .unwrap_or("download");
    let ext = path.extension().and_then(|v| v.to_str());
    for index in 0..10000 {
        let name = if index == 0 {
            filename.to_string()
        } else {
            let counter = format!(" ({index})");
            let suffix = ext.map(|e| format!(".{e}")).unwrap_or_default();
            let mut budget = 180usize.saturating_sub(counter.len() + suffix.len());
            let base: String = stem
                .chars()
                .take_while(|c| {
                    if c.len_utf8() > budget {
                        false
                    } else {
                        budget -= c.len_utf8();
                        true
                    }
                })
                .collect();
            safe_filename(&format!("{base}{counter}{suffix}"))
        };
        if !directory.join(&name).exists()
            && !reserved.iter().any(|j| {
                j.directory == directory && j.filename.to_lowercase() == name.to_lowercase()
            })
        {
            return Ok(name);
        }
    }
    bail!("Cannot find an available filename")
}

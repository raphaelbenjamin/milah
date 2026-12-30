use std::path::PathBuf;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut data_dir: Option<PathBuf> = None;
    let mut ids: Vec<i64> = Vec::new();
    let mut i = 0;
    while i < args.len() {
        if args[i] == "--data-dir" && i + 1 < args.len() {
            data_dir = Some(PathBuf::from(&args[i + 1]));
            i += 2;
        } else if let Ok(id) = args[i].parse::<i64>() {
            ids.push(id);
            i += 1;
        } else {
            eprintln!("Unknown argument: {}", args[i]);
            std::process::exit(2);
        }
    }
    if ids.is_empty() {
        eprintln!("Usage: milah-preload [--data-dir PATH] <lesson_id>...");
        std::process::exit(2);
    }
    let dir = data_dir.unwrap_or_else(|| {
        let home = std::env::var_os("HOME").expect("HOME not set");
        PathBuf::from(home).join("Library/Application Support/com.raphaelbenjamin.milah")
    });
    let rt = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .expect("tokio runtime");
    match rt.block_on(milah_lib::preload_lessons_headless(&dir, &ids)) {
        Ok(rows) => {
            for (id, title, done, total) in rows {
                println!("DONE id={id} {done}/{total} | {title}");
            }
        }
        Err(err) => {
            eprintln!("ERROR: {err:#}");
            std::process::exit(1);
        }
    }
}

use std::process::Command;

const COMMIT: &str = "604e5b5a";

fn main() {
    println!("cargo:rerun-if-env-changed=WOLVERSON_REPO");
    let repo = std::env::var("WOLVERSON_REPO").expect(
        "set WOLVERSON_REPO to a checkout of https://github.com/thebracket/roguelike-celebration-2020 at 604e5b5a",
    );
    let head = Command::new("git").args(["-C", &repo, "rev-parse", "HEAD"]).output().expect("git");
    let head = String::from_utf8_lossy(&head.stdout).trim().to_string();
    assert!(head.starts_with(COMMIT), "WOLVERSON_REPO is at {}, not {}", head, COMMIT);
    let dirty = Command::new("git").args(["-C", &repo, "status", "--porcelain", "--untracked-files=no"]).output().expect("git");
    assert!(dirty.stdout.is_empty(), "WOLVERSON_REPO has local changes");
    println!("cargo:rerun-if-changed=Cargo.lock");
    let ours = talk_crates(&std::fs::read_to_string("Cargo.lock").expect("Cargo.lock"));
    let talks = talk_crates(&std::fs::read_to_string(format!("{repo}/Cargo.lock")).expect("the talk's Cargo.lock"));
    assert!(!ours.is_empty() && ours == talks, "Cargo.lock's bracket-*, rand and rand_xorshift must be the talk's versions: ours {:?}, the talk's {:?}", ours, talks);
    println!("cargo:rustc-env=WOLVERSON_COMMIT={head}");
}

fn talk_crates(lock: &str) -> Vec<(String, String)> {
    let mut found: Vec<(String, String)> = lock
        .split("[[package]]")
        .filter_map(|block| {
            let field = |key: &str| block.lines().find_map(|l| l.strip_prefix(key)).map(|v| v.trim_matches('"').to_string());
            let name = field("name = ")?;
            let pinned = name.starts_with("bracket-") || name == "rand" || name == "rand_xorshift";
            pinned.then(|| (name, field("version = ").unwrap_or_default()))
        })
        .collect();
    found.sort();
    found
}

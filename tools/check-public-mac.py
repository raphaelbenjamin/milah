"""Reject unexpected files and embedded home paths before sharing a Mac build."""
from pathlib import Path
import argparse
import plistlib
import subprocess
import sys


def check(app):
    root = Path(__file__).resolve().parents[1]
    contents = app / "Contents"
    binaries = {"MacOS/milah", "MacOS/milah-preload", "MacOS/milah-whisper"}
    expected = binaries | {
        "Info.plist", "_CodeSignature/CodeResources", "Resources/icon.icns",
        "Resources/en.lproj/InfoPlist.strings", "Resources/fr.lproj/InfoPlist.strings",
    }
    dictionaries = root / "src-tauri/resources/dicts"
    for resource in dictionaries.iterdir():
        if resource.name.endswith((".db.gz", "-LICENSE.txt")):
            expected.add("Resources/dicts/" + resource.name)
    actual = set()
    for path in app.rglob("*"):
        if path.is_symlink() or (not path.is_dir() and not path.is_file()):
            sys.exit("Unexpected link or special file in app.")
        if path.is_file():
            actual.add(path.relative_to(app).as_posix())
    if actual != {"Contents/" + name for name in expected}:
        sys.exit("Unexpected or missing bundle files. Review the bundle privately.")
    info = plistlib.loads((contents / "Info.plist").read_bytes())
    if info.get("CFBundleIdentifier") != "com.raphaelbenjamin.milah":
        sys.exit("Unexpected bundle identifier.")
    for name in sorted(expected):
        data = (contents / name).read_bytes()
        if name.startswith("Resources/dicts/"):
            if data != (dictionaries / Path(name).name).read_bytes():
                sys.exit("Bundled dictionary differs from source.")
        if b"/Users/" in data or b"/home/" in data:
            sys.exit("Home directory path found in " + name + ". Rebuild in isolation.")
    subprocess.run(["codesign", "--verify", "--deep", "--strict", str(app)], check=True)
    print("Passed bundle inventory, dictionary, home path and signature checks.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("app", type=Path)
    check(parser.parse_args().app)

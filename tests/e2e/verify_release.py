"""Package the local build, install the extracted bytes in each clean profile and verify them."""
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import os
import subprocess
import sys


def verify():
    root = Path(__file__).resolve().parents[2]
    dist = root / "dist"
    files = sorted(p for p in dist.rglob("*") if p.is_file())
    assert (dist/"manifest.json").is_file()
    suites = ["priority_fixes", "second_batch", "third_batch", "interface", "design", "privacy_cache", "dubbing", "whisper"]
    with TemporaryDirectory() as directory:
        archive = Path(directory) / "internal.zip"
        with ZipFile(archive, "w") as out:
            for p in files:
                entry = ZipInfo(p.relative_to(dist).as_posix())
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                out.writestr(entry, p.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
        folder = Path(directory) / "package"
        with ZipFile(archive) as z:
            z.extractall(folder)
        for p in files:
            assert p.read_bytes() == (folder / p.relative_to(dist)).read_bytes()
        for suite in suites:
            print("Running", suite, flush=True)
            subprocess.run([sys.executable, "-B", "-u", str(Path(__file__).with_name(suite+".py"))],
                           cwd=root, check=True, timeout=300,
                           env=dict(os.environ, POLYSUB_TEST_DIST=str(folder), PYTHONUTF8="1"))
        digest = sha256(archive.read_bytes()).hexdigest()
        artifact = root / ("polysub-internal-" + digest[:12] + ".zip")
        artifact.write_bytes(archive.read_bytes())
        print(artifact.name, len(files), "files", "SHA-256", digest)


if __name__ == "__main__":
    verify()

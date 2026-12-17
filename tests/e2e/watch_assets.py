"""Compare incremental static updates with a clean development build in a disposable project."""
from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib
import shutil
import subprocess
import time


def hashes(folder):
    return {p.relative_to(folder):hashlib.sha256(p.read_bytes()).hexdigest()
            for p in folder.rglob("*") if p.is_file()}


def check():
    root = Path(__file__).resolve().parents[2]
    with TemporaryDirectory(dir=root) as tmp:
        project = Path(tmp)
        for name in ["scripts","src","icons","assets","docs/licenses"]:
            shutil.copytree(root/name, project/name)
        for name in ["package.json","manifest.json","popup.html","options.html","styles.css","options.css",
                     "popup.css","PRIVACY.txt","LICENSE","THIRD_PARTY_NOTICES.txt"]:
            shutil.copyfile(root/name, project/name)
        build = ["node","scripts/build.mjs"]
        watcher = subprocess.Popen([*build,"--watch"],cwd=tmp,stdout=subprocess.PIPE,text=True)
        try:
            assert "watching" in watcher.stdout.readline()
            dist = project / "dist"
            for src,target,extra in [
                ("popup.html","popup.html",b"\n<!-- test -->"),
                ("options.html","options.html",b"\n<!-- test -->"),
                ("manifest.json","manifest.json",b""),
                ("icons/icon16.png","icons/icon16.png",b"x"),
                ("assets/ipa/ipa-en.tsv.gz","data/ipa-en.tsv.gz",b"x"),
                ("PRIVACY.txt","PRIVACY.txt",b"\nwatch test")]:
                path = project/src
                before = (dist/target).read_bytes()
                data = path.read_bytes()
                path.write_bytes(data + extra if extra else data.replace(b'"PolySub"',b'"PolySub test"'))
                until = time.monotonic()+6
                while (dist/target).read_bytes()==before and time.monotonic()<until:
                    time.sleep(.08)
                assert (dist/target).read_bytes()!=before,src
            incremental=hashes(dist)
        finally:
            watcher.terminate()
            watcher.wait(timeout=5)
        subprocess.run(build,cwd=tmp,check=True,stdout=subprocess.DEVNULL)
        assert hashes(dist)==incremental
        print("A30 static watch matches clean build",len(incremental),"files")


if __name__=="__main__":
    check()

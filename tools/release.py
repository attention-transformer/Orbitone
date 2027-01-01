"""Create byte-verified standalone and source packages using a strict allowlist."""
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
import hashlib, json, sys

ROOT=Path(__file__).resolve().parents[1]
DIST=ROOT / "dist"
WEB=DIST / "Orbitone"
SOURCES=("src","tests","tools","assets","licenses","docs")
ROOT_FILES=("package.json","package-lock.json","tsconfig.json","index.html","README.md","HANDOVER.md","THIRD-PARTY.md","使用说明.txt",".gitignore",".gitattributes","CHANGELOG.md","OFFLINE.md")
SUFFIXES={".mjs",".md",".py",".css",".ts",".svg",".woff2",".json",".webp",".mp3",".ico",".html",".txt",".ps1",".png"}

def hash_file(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f,"sha256").hexdigest()

def package(name, prefix, base, files):
    final_path=DIST/name
    zip_path=final_path.with_suffix('.zip.partial')
    files=sorted(set(files))
    expected={}
    print("Archiving",name,flush=True)
    with ZipFile(zip_path,"w",ZIP_DEFLATED,compresslevel=5) as out:
        for fn in files:
            if not fn.is_file() or not fn.resolve().is_relative_to(base.resolve()):
                raise RuntimeError(str(fn))
            entry=prefix+"/"+fn.relative_to(base).as_posix()
            expected[entry]=hash_file(fn)
            out.write(fn,entry)
    print("Verifying",len(files),"files",flush=True)
    with ZipFile(zip_path,"r") as z:
        assert sorted(z.namelist())==sorted(expected)
        for entry,sha in expected.items():
            with z.open(entry) as f:
                if hashlib.file_digest(f,"sha256").hexdigest()!=sha:
                    raise RuntimeError("Bad ZIP entry "+entry)
    zip_path.replace(final_path)
    print(name,round(final_path.stat().st_size/1048576,2),"MiB",flush=True)
    return final_path

if __name__=="__main__":
    # Model bundles and notices are mandatory for a complete release.
    web=[WEB/f for f in ("index.html","Orbitone.ico","使用说明.txt","README.md","THIRD-PARTY.md","licenses/INDEX.txt")]
    web.extend((WEB/"licenses").glob("*.txt"))
    packs=json.loads((DIST/".orbit-packs.json").read_text(encoding="utf-8"))
    quartet=[m['key'] for m in json.loads((ROOT/"tools/quartet.json").read_text("utf8"))]
    for name in ("decoder","runtime","apollo","vocals","accompaniment",*quartet):
        entries=packs[name]["files"]
        if not entries: raise RuntimeError("Empty model "+name)
        for i,entry in enumerate(entries):
            path=WEB/"models"/(name+("-"+str(i) if i else "")+".js")
            if entry["name"]!=path.name or path.stat().st_size!=entry["size"] or hash_file(path)!=entry["sha256"]:
                raise RuntimeError("Incomplete model component "+str(path))
            web.append(path)
    src=[ROOT/f for f in ROOT_FILES]
    src.extend(ROOT.glob("*.css"))
    for folder in SOURCES:
        for p in (ROOT/folder).rglob("*"):
            if p.is_file() and p.name!="models2.json" and (p.name=="LICENSE" or p.suffix in SUFFIXES) and "__pycache__" not in p.parts:
                src.append(p)
    source=package("Orbitone-源码.zip","Orbitone-source",ROOT,src)
    app=package("Orbitone-离线完整版.zip","Orbitone",WEB,web)
    (DIST/"SHA256SUMS.txt").write_text("".join(hash_file(path)+"  "+path.name+"\n" for path in (app,source)),encoding="utf-8")
    if "--test-copy" in sys.argv:
        # Only the allowlisted members created above are unpacked in this test directory.
        target=ROOT/"qa"/"offline-copy"/"换个文件夹 试用"
        target.mkdir(parents=True,exist_ok=True)
        with ZipFile(app,"r") as archive:
            archive.extractall(target)
        print((target/"Orbitone"/"index.html").as_uri())

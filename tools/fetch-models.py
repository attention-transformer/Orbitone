"""Build dependency bootstrap. Orbitone itself never downloads models or music."""
from __future__ import annotations
import argparse
import hashlib
import json
from pathlib import Path
import os
import subprocess
import sys
import tempfile
from urllib.request import Request, urlopen

ROOT=Path(__file__).resolve().parents[1]
SP="https://huggingface.co/csukuangfj/sherpa-onnx-spleeter-2stems-fp16/resolve/93ba771920ade509f8cbd6825b1a90856c797e08"
AP="https://huggingface.co/JusperLee/Apollo/resolve/c68bd80fdd9c0d93d2f4a833cb154624f660a561"
models=[
   ("work/models/vocals.onnx", SP+"/vocals.fp16.onnx", "24cef84aedcd1fe87c0b743ef3370ad34dc1fabf6c9014d6128a75a538c7b668"),
   ("work/models/accompaniment.onnx", SP+"/accompaniment.fp16.onnx", "d14cea55793cc531a5875f5f4da08207d1c5ab9292e8e0099a104eecb014fcc0"),
   ("work/models/apollo.bin", AP+"/pytorch_model.bin", "99d9af7f1ff20e63c393035513a655392818d66b4d7fc23d658175c1f15e8d76")
]
models.extend((item['filename'],item['url'],item['sha']) for item in json.loads((ROOT/'tools/quartet.json').read_text('utf8')))
kemar=("work/diffuse.zip","https://sound.media.mit.edu/resources/KEMAR/diffuse.zip","a48e73137390626ef1e45d1de6a4d98530c6aa570e71b40f7c4442241ed5fa22")

def digest(path: Path):
    with path.open("rb") as data:
        return hashlib.file_digest(data, "sha256").hexdigest()

def ensure(name: str, url: str, want: str, offline: bool):
    path=ROOT/name
    if path.exists():
        if digest(path)==want:
            print("Verified",name,flush=True)
            return
        raise RuntimeError("Local file differs from the pinned input: "+name)
    if offline:
        raise FileNotFoundError(path)
    path.parent.mkdir(exist_ok=True,parents=True)
    print("Fetching",name,flush=True)
    fd,temp=tempfile.mkstemp(dir=path.parent)
    tmp=Path(temp)
    try:
        with os.fdopen(fd,"wb") as out, urlopen(Request(url,headers={"User-Agent":"OrbitoneBuild/1"}),timeout=180) as src:
            while block:=src.read(1024*1024):
                out.write(block)
        if digest(tmp)!=want:
            raise RuntimeError("Unexpected content: "+name)
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)

def main():
    opt=argparse.ArgumentParser()
    opt.add_argument("--hrtf",action="store_true",help="Also regenerate the included MIT KEMAR filter bank")
    opt.add_argument("--offline",action="store_true",help="Use local sources only")
    args=opt.parse_args()
    for name,url,sha in models+([kemar] if args.hrtf else []):
        ensure(name,url,sha,args.offline)
    subprocess.run([sys.executable,"tools/prepare-apollo.py"],check=True,cwd=ROOT)
    if args.hrtf:
        subprocess.run([sys.executable,"tools/prepare-hrtf.py",kemar[0],"assets/hrtf.json"],check=True,cwd=ROOT)

if __name__=="__main__":
    main()

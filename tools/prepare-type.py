"""Subset the OFL-licensed Noto Sans SC UI glyphs; all personal metadata
uses installed fonts if a glyph isn't in this small offline subset."""
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools import subset
root=Path("node_modules/@fontsource-variable/noto-sans-sc/files")
target=Path("assets/orbit-cjk.woff2")
chars=set("".join(p.read_text("utf8") for p in [Path("index.html"),*Path("src").glob("*.ts")]))
wanted={ord(c) for c in chars if 0x3000<=ord(c)<=0x9fff or 0xff00<=ord(c)<=0xffef}
path=root/"noto-sans-sc-chinese-simplified-wght-normal.woff2"
font=TTFont(path)
missing=wanted-set(font.getBestCmap())
options=subset.Options()
options.flavor="woff2"
options.layout_features=["kern","locl","ccmp"]
s=subset.Subsetter(options)
s.populate(unicodes=wanted)
s.subset(font)
for idx,name in [(1,"Orbitone UI SC"),(4,"Orbitone UI SC Regular"),(6,"OrbitoneUI-SC")]:
    font["name"].setName(name,idx,3,1,1033)
font.flavor="woff2"
font.save(target)
print(len(wanted),"UI characters,",target.stat().st_size,"bytes; fallback:",str(sorted(missing)))

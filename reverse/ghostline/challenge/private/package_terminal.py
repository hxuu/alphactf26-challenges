"""Package the native Godot export with its runtime configuration and credits."""
from pathlib import Path
from shutil import copyfile
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
out = root/"dist/ghostline-terminal-linux"
lic = out/"licenses"
lic.mkdir(exist_ok=True)
copyfile(root/"terminal/server-url.txt",out/"server-url.txt")
copyfile(root/"terminal/PLAY.txt",out/"PLAY.txt")
for item in [*(root/"terminal/licenses").glob("*.txt"), *(root/"terminal/game/art").glob("*.txt")]:
    copyfile(item,lic/item.name)
files = [out/name for name in ("ghostline","ghostline.pck","libmeridian.so","server-url.txt","PLAY.txt")]
archive = out.with_suffix(".zip")
temp = archive.with_suffix(".tmp")
with ZipFile(temp,"w",ZIP_DEFLATED,compresslevel=6) as bundle:
    for file in [*files,*sorted(lic.glob("*.txt"))]:
        bundle.write(file,file.relative_to(out.parent))
temp.replace(archive)

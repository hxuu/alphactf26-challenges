"""Package the Linux player and its redistribution notices."""
from pathlib import Path
from shutil import copyfile
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
out = root / "dist/ghostline-revenge-linux"
licenses = out / "licenses"
licenses.mkdir(exist_ok=True)
files = [out / name for name in ("ghostline-revenge", "ghostline-revenge.pck", "libmeridian.so")]
for source in (
    root / "terminal/licenses/Godot.txt",
    root / "terminal/licenses/Godot-third-party.txt",
    root / "terminal/licenses/godot-cpp.txt",
    root / "terminal/game/art/BARLOW-LICENSE.txt",
    root / "terminal/game/art/FONT-LICENSE.txt",
    root / "terminal/game/art/SCENE-CREDITS.txt",
):
    files.append(copyfile(source, licenses / source.name))

archive = out.with_suffix(".zip")
temp = archive.with_suffix(".tmp")
with ZipFile(temp, "w", ZIP_DEFLATED, compresslevel=6) as bundle:
    for file in files:
        bundle.write(file, file.relative_to(out.parent))
temp.replace(archive)

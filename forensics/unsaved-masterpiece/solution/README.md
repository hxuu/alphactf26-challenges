# Unsaved Masterpiece — solution

**Flag:** `Alphactf{brr_whoosh_badum}` (hand-drawn in the dump; not present as text)

1. `vol -f memory.dmp windows.pslist | grep -i paint` → `mspaint.exe` (PID 5600), parent `explorer.exe`.
2. `vol -f memory.dmp -o out windows.memmap --pid 5600 --dump` → ~333 MB process dump.
3. Open the dump in **GIMP** as *raw image data*: **RGB**, **width 2100**, **offset 18284544** (`0x1170000`).
   The canvas is stored bottom-up → *Image → Flip Vertically* to read it.
4. Alt route: 32-bit window surface, **RGB Alpha width 2106**, offset `204472320`.

Anti-shortcut: the flag is drawn (not typed), so `strings` finds nothing (ASCII+UTF-16 = 0 hits).
Canvas is 2100×907, so no row padding (GIMP width == canvas width).

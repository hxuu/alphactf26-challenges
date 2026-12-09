// Minimal, dependency-free EXIF reader for the /contribute preview (JPEG APP1).
// The server re-validates everything; this is UI-only so authors can sanity
// check their camera pin before uploading.

export interface ExifGps {
  lat: number;
  lng: number;
}

export interface ExifData {
  gps?: ExifGps;
  dateTaken?: string;
  make?: string;
  model?: string;
  orientation?: number;
}

export interface ImageMeta {
  width: number;
  height: number;
  longEdge: number;
  exif: ExifData;
  type: string;
}

const TAG_EXIF_IFD = 0x8769;
const TAG_GPS_IFD = 0x8825;
const TAG_ORIENTATION = 0x0112;
const TAG_MAKE = 0x010f;
const TAG_MODEL = 0x0110;
const TAG_DATETIME_ORIGINAL = 0x9003;
const TAG_GPS_LAT_REF = 0x0001;
const TAG_GPS_LAT = 0x0002;
const TAG_GPS_LNG_REF = 0x0003;
const TAG_GPS_LNG = 0x0004;

interface IfdEntry {
  tag: number;
  type: number;
  count: number;
  /** Parsed value field for out-of-line data. */
  valueOffset: number;
  /** TIFF-relative byte position of the 12-byte entry's 4-byte value slot. */
  slotOffset: number;
  inline: boolean;
}

class TiffReader {
  private view: DataView;
  private little: boolean;
  private start: number;
  private length: number;

  constructor(view: DataView, start: number, length: number) {
    this.view = view;
    this.start = start;
    this.length = length;
    this.little = view.getUint16(start) === 0x4949; // "II"
  }

  u16(offset: number): number {
    if (offset < 0 || offset + 2 > this.length) return 0;
    return this.view.getUint16(this.start + offset, this.little);
  }

  u32(offset: number): number {
    if (offset < 0 || offset + 4 > this.length) return 0;
    return this.view.getUint32(this.start + offset, this.little);
  }

  readIfd(offset: number): IfdEntry[] {
    const count = this.u16(offset);
    const entries: IfdEntry[] = [];
    for (let i = 0; i < count; i += 1) {
      const entryOffset = offset + 2 + i * 12;
      if (entryOffset + 12 > this.length) break;
      const tag = this.u16(entryOffset);
      const type = this.u16(entryOffset + 2);
      const entryCount = this.u32(entryOffset + 4);
      const slotOffset = entryOffset + 8;
      const valueOffset = this.u32(slotOffset);
      const size = typeSize(type) * entryCount;
      entries.push({ tag, type, count: entryCount, valueOffset, slotOffset, inline: size <= 4 });
    }
    return entries;
  }

  ascii(entry: IfdEntry): string {
    const offset = entry.inline ? entry.slotOffset : entry.valueOffset;
    const limit = Math.min(entry.count, 256);
    let out = "";
    for (let i = 0; i < limit; i += 1) {
      const position = offset + i;
      if (position < 0 || position >= this.length) break;
      const char = this.view.getUint8(this.start + position);
      if (char === 0) break;
      out += String.fromCharCode(char);
    }
    return out;
  }

  /** 3 rationals (degrees, minutes, seconds) for GPS coordinates. */
  rationals(entry: IfdEntry): number[] {
    const values: number[] = [];
    const count = Math.min(entry.count, 8);
    const base = entry.inline ? entry.slotOffset : entry.valueOffset;
    for (let i = 0; i < count; i += 1) {
      const offset = base + i * 8;
      if (offset + 8 > this.length) break;
      const numerator = this.u32(offset);
      const denominator = this.u32(offset + 4);
      values.push(denominator === 0 ? 0 : numerator / denominator);
    }
    return values;
  }

  u16Value(entry: IfdEntry): number {
    return this.u16(entry.inline ? entry.slotOffset : entry.valueOffset);
  }

  pointerValue(entry: IfdEntry): number {
    return this.u32(entry.inline ? entry.slotOffset : entry.valueOffset);
  }
}

function typeSize(type: number): number {
  switch (type) {
    case 1:
    case 2:
    case 6:
    case 7:
      return 1;
    case 3:
    case 8:
      return 2;
    case 4:
    case 9:
    case 11:
      return 4;
    case 5:
    case 10:
    case 12:
      return 8;
    default:
      return 1;
  }
}

function parseExif(view: DataView, tiffStart: number, tiffLength: number): ExifData {
  const exif: ExifData = {};
  if (tiffStart + 8 > view.byteLength) return exif;
  const reader = new TiffReader(view, tiffStart, tiffLength);
  const ifd0 = reader.readIfd(reader.u32(4));
  let exifIfdOffset = 0;
  let gpsIfdOffset = 0;

  for (const entry of ifd0) {
    if (entry.tag === TAG_ORIENTATION) exif.orientation = reader.u16Value(entry);
    if (entry.tag === TAG_MAKE) exif.make = reader.ascii(entry).trim();
    if (entry.tag === TAG_MODEL) exif.model = reader.ascii(entry).trim();
    if (entry.tag === TAG_EXIF_IFD) exifIfdOffset = reader.pointerValue(entry);
    if (entry.tag === TAG_GPS_IFD) gpsIfdOffset = reader.pointerValue(entry);
  }

  if (exifIfdOffset) {
    for (const entry of reader.readIfd(exifIfdOffset)) {
      if (entry.tag !== TAG_DATETIME_ORIGINAL) continue;
      const raw = reader.ascii(entry).trim();
      if (raw) exif.dateTaken = raw.replace(/^(\d{4}):(\d{2}):(\d{2})/, "$1-$2-$3");
    }
  }

  if (gpsIfdOffset) {
    let latRef = "";
    let lngRef = "";
    let lat: number | null = null;
    let lng: number | null = null;
    for (const entry of reader.readIfd(gpsIfdOffset)) {
      if (entry.tag === TAG_GPS_LAT_REF) latRef = reader.ascii(entry).trim().toUpperCase();
      else if (entry.tag === TAG_GPS_LNG_REF) lngRef = reader.ascii(entry).trim().toUpperCase();
      else if (entry.tag === TAG_GPS_LAT) {
        const values = reader.rationals(entry);
        if (values.length >= 3) lat = values[0] + values[1] / 60 + values[2] / 3600;
      } else if (entry.tag === TAG_GPS_LNG) {
        const values = reader.rationals(entry);
        if (values.length >= 3) lng = values[0] + values[1] / 60 + values[2] / 3600;
      }
    }
    if (lat !== null && lng !== null) {
      if (latRef === "S") lat = -lat;
      if (lngRef === "W") lng = -lng;
      if (Number.isFinite(lat) && Number.isFinite(lng)) exif.gps = { lat, lng };
    }
  }

  return exif;
}

function findExifSegment(view: DataView): { start: number; length: number } | null {
  if (view.byteLength < 4) return null;
  if (view.getUint16(0) !== 0xffd8) return null;
  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = view.getUint8(offset + 1);
    if (marker === 0xda || marker === 0xd9) break;
    if (marker >= 0xd0 && marker <= 0xd7) {
      offset += 2;
      continue;
    }
    const length = view.getUint16(offset + 2);
    if (length < 2) break;
    if (marker === 0xe1 && offset + 10 <= view.byteLength) {
      const signature = String.fromCharCode(
        view.getUint8(offset + 4),
        view.getUint8(offset + 5),
        view.getUint8(offset + 6),
        view.getUint8(offset + 7),
      );
      if (signature === "Exif") {
        const tiffStart = offset + 10;
        return { start: tiffStart, length: Math.min(length - 8, view.byteLength - tiffStart) };
      }
    }
    offset += 2 + length;
  }
  return null;
}

export async function readExif(file: File): Promise<ExifData> {
  if (!/jpe?g/i.test(file.type) && !/\.jpe?g$/i.test(file.name)) return {};
  try {
    const slice = await file.slice(0, Math.min(file.size, 768 * 1024)).arrayBuffer();
    const view = new DataView(slice);
    const segment = findExifSegment(view);
    if (!segment) return {};
    return parseExif(view, segment.start, segment.length);
  } catch {
    return {};
  }
}

export async function readImageMeta(file: File): Promise<ImageMeta> {
  const [exif, dimensions] = await Promise.all([readExif(file), readDimensions(file)]);
  return {
    width: dimensions.width,
    height: dimensions.height,
    longEdge: Math.max(dimensions.width, dimensions.height),
    exif,
    type: file.type,
  };
}

async function readDimensions(file: File): Promise<{ width: number; height: number }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      const size = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
      return size;
    } catch {
      // fall through to <img>
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
      URL.revokeObjectURL(url);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read the image"));
    };
    image.src = url;
  });
}

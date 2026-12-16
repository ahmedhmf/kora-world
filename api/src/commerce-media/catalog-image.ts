import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
export const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
export const MAX_IMAGES = 12;
const MAX_INPUT_PIXELS = 20_000_000;
const formatMime: Record<string,string> = { jpeg:'image/jpeg', png:'image/png', webp:'image/webp' };
export interface CatalogUpload { originalname: string; mimetype: string; buffer: Buffer; size: number; }
export interface SanitaryImage { data: Buffer; width: number; height: number; contentType:'image/webp'; }

export async function sanitizeImage(file: CatalogUpload | undefined): Promise<SanitaryImage> {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length < 1 || file.buffer.length > MAX_UPLOAD_BYTES ||
      file.size !== file.buffer.length) throw new BadRequestException('Upload a JPEG, PNG or WebP image up to 8 MB.');
  const ext = /\.([a-z0-9]+)$/i.exec(file.originalname)?.[1]?.toLowerCase();
  const expected = ext === 'jpg' || ext === 'jpeg' ? 'jpeg' : ext === 'png' || ext === 'webp' ? ext : null;
  if (!expected || file.mimetype !== formatMime[expected]) throw new BadRequestException('Only JPEG, PNG and WebP files are accepted.');
  try {
    const source = sharp(file.buffer, { failOn:'warning', limitInputPixels:MAX_INPUT_PIXELS, sequentialRead:true });
    const m = await source.metadata();
    if (m.format !== expected || !m.width || !m.height || m.width < 64 || m.height < 64 || m.width > 6000 || m.height > 6000 ||
        m.width*m.height > MAX_INPUT_PIXELS || (m.pages ?? 1) !== 1)
      throw new Error('Unsupported or invalid image dimensions/format');
    // Decode and re-encode; no original filename, metadata, scripts or trailing bytes are retained.
    const {data,info} = await source.rotate().resize({width:2400,height:2400,fit:'inside',withoutEnlargement:true})
      .webp({quality:90,effort:4}).toBuffer({resolveWithObject:true});
    if (info.width < 64 || info.height < 64 || data.length > MAX_OUTPUT_BYTES)
      throw new Error('Image output too large or narrow');
    return { data, width:info.width, height:info.height, contentType:'image/webp' };
  } catch {
    throw new BadRequestException('Invalid or unsupported image. Use a single-frame JPEG, PNG or WebP, 64–6000 px per side and at most 20 megapixels.');
  }
}

import multer from 'multer';
import { ApiError } from '../utils/validate.js';

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const DOCUMENT_TYPES = [...IMAGE_TYPES, 'application/pdf'];

/** Identify a file by its leading bytes; the browser-supplied MIME type is not trusted. */
export const detectType = (buf) => {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (['GIF87a', 'GIF89a'].includes(buf.toString('ascii', 0, 6))) return 'image/gif';
  if (buf.toString('ascii', 0, 5) === '%PDF-') return 'application/pdf';
  return null;
};

const build = (allowed) => {
  const parser = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 8 * 1024 * 1024, files: 4, fields: 30, fieldSize: 100 * 1024 },
  });

  const verify = (req, _res, next) => {
    const files = [req.file, ...Object.values(req.files || {}).flat()].filter(Boolean);
    for (const file of files) {
      const type = detectType(file.buffer);
      if (!type || !allowed.includes(type)) {
        return next(
          new ApiError(400, allowed.includes('application/pdf')
            ? 'Only JPG, PNG, WEBP, GIF images or PDF documents are permitted.'
            : 'Only JPG, PNG, WEBP or GIF images are permitted.')
        );
      }
      file.mimetype = type;
    }
    next();
  };

  return {
    single: (name) => [parser.single(name), verify],
    fields: (spec) => [parser.fields(spec), verify],
  };
};

export const imageUpload = build(IMAGE_TYPES);
export const documentUpload = build(DOCUMENT_TYPES);

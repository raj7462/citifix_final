import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { v2 as cloudinary } from 'cloudinary';
import { env } from '../config/env.js';
import { ApiError } from '../utils/validate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const UPLOAD_ROOT = path.resolve(__dirname, '../../uploads');
export const PUBLIC_DIR = path.join(UPLOAD_ROOT, 'public');
const PRIVATE_DIR = path.join(UPLOAD_ROOT, 'private');

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'application/pdf': 'pdf' };

const configure = () => {
  const c = env.cloudinary;
  cloudinary.config({ cloud_name: c.cloudName, api_key: c.apiKey, api_secret: c.apiSecret, secure: true });
};

/**
 * Store an uploaded file.
 * Public files return a URL. Private files (ID badges, certificates) return only an
 * opaque reference; they are readable through a short-lived link issued to admins.
 * Local disk is used only in development when Cloudinary is not configured.
 */
export const saveFile = async (file, { folder, isPrivate = false }) => {
  if (env.hasCloudinary) {
    configure();
    const isPdf = file.mimetype === 'application/pdf';
    try {
      const result = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          {
            folder: `${env.cloudinary.folder}/${folder}`,
            resource_type: 'image',
            type: isPrivate ? 'authenticated' : 'upload',
            // Resize large photos and strip camera metadata from stored originals.
            transformation: isPdf || isPrivate ? undefined : [{ width: 1920, height: 1920, crop: 'limit' }],
          },
          (err, out) => (err ? reject(err) : resolve(out))
        );
        stream.end(file.buffer);
      });
      return isPrivate
        ? { url: '', ref: `cld:${result.public_id}:${result.format}` }
        : { url: result.secure_url, ref: `cld:${result.public_id}:${result.format}` };
    } catch (err) {
      console.error('[Storage] Cloudinary upload failed:', err.message);
      const failure = new ApiError(502, 'The file could not be uploaded right now. Please try again.');
      failure.expose = true;
      throw failure;
    }
  }

  if (env.isProd) throw new ApiError(500, 'Cloud storage is not configured.');

  const name = `${Date.now()}-${crypto.randomBytes(12).toString('hex')}.${EXT[file.mimetype]}`;
  const dir = isPrivate ? PRIVATE_DIR : PUBLIC_DIR;
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), file.buffer);
  return { url: isPrivate ? '' : `/uploads/${name}`, ref: `local:${isPrivate ? 'private' : 'public'}:${name}` };
};

export const removeFile = async (ref) => {
  if (!ref) return;
  try {
    const [kind, a, b] = ref.split(':');
    if (kind === 'cld') {
      configure();
      for (const type of ['upload', 'authenticated']) {
        await cloudinary.uploader.destroy(a, { type, resource_type: 'image', invalidate: true });
      }
    } else if (kind === 'local') {
      await fs.unlink(path.join(a === 'private' ? PRIVATE_DIR : PUBLIC_DIR, path.basename(b)));
    }
  } catch (err) {
    console.warn('[Storage] Cleanup failed:', err.message);
  }
};

/** Returns either { url } (expiring Cloudinary link) or { filePath } for development. */
export const resolvePrivateFile = (ref) => {
  const [kind, a, b] = String(ref || '').split(':');
  if (kind === 'cld') {
    configure();
    return {
      url: cloudinary.utils.private_download_url(a, b, {
        type: 'authenticated',
        resource_type: 'image',
        expires_at: Math.floor(Date.now() / 1000) + 300,
      }),
    };
  }
  if (kind === 'local' && a === 'private') return { filePath: path.join(PRIVATE_DIR, path.basename(b)) };
  return null;
};

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Accept only strings (blocks operator objects), trimmed and length-limited. */
export const str = (value, { max = 200, name = 'Field', required = false, min = 0 } = {}) => {
  if (value === undefined || value === null || value === '') {
    if (required) throw new ApiError(400, `${name} is required.`);
    return '';
  }
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new ApiError(400, `${name} is invalid.`);
  }
  const out = String(value).trim();
  if (required && !out) throw new ApiError(400, `${name} is required.`);
  if (out && out.length < min) throw new ApiError(400, `${name} must be at least ${min} characters.`);
  if (out.length > max) throw new ApiError(400, `${name} must be at most ${max} characters.`);
  return out;
};

export const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const exactInsensitive = (s) => new RegExp(`^${escapeRegex(s)}$`, 'i');

export const coordinate = (value, limit) => {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || Math.abs(n) > limit) throw new ApiError(400, 'Location coordinates are invalid.');
  return n;
};

export const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

export const password = (value) => {
  if (typeof value !== 'string' || value.length < 8 || value.length > 72 || !/[A-Za-z]/.test(value) || !/\d/.test(value)) {
    throw new ApiError(400, 'Password must be 8 to 72 characters and include a letter and a number.');
  }
  return value;
};

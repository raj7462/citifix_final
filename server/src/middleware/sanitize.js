/** Strip MongoDB operator keys and prototype keys from request bodies. */
const BLOCKED = new Set(['__proto__', 'constructor', 'prototype']);

const clean = (value, depth = 0) => {
  if (!value || typeof value !== 'object' || depth > 6) return value;
  for (const key of Object.keys(value)) {
    if (key.startsWith('$') || key.includes('.') || BLOCKED.has(key)) delete value[key];
    else clean(value[key], depth + 1);
  }
  return value;
};

export const sanitize = (req, _res, next) => {
  clean(req.body);
  clean(req.params);
  next();
};

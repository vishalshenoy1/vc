export function normalizeYaw(value) { return ((value % 360) + 360) % 360; }
export function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }
export function slugify(value) { return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'tour'; }

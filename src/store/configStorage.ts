import { parse } from '@iarna/toml';

// Only the browser's private snapshots use this encoding. A stored theme was
// previously always an object, so legacy themes never pass through the reviver.
export function serializeTheme<T extends object>(theme: T): T | string {
  let needsEncoding = false;
  const encoded = JSON.stringify(theme, function (this: Record<string, unknown>, key, value: unknown) {
    const original = this[key]; // Dates have already called toJSON on value.
    if (original instanceof Date) {
      needsEncoding = true;
      return `~date:${original.toISOString()}`;
    }
    if (original instanceof Uint8Array) {
      needsEncoding = true;
      return `~bytes:${original.join(',')}`;
    }
    if (typeof value === 'number' && (!Number.isFinite(value) || Object.is(value, -0))) {
      needsEncoding = true;
      return `~number:${Object.is(value, -0) ? '-0' : value}`;
    }
    return typeof value === 'string' && value.startsWith('~') ? `~${value}` : value;
  });
  return needsEncoding ? encoded : theme;
}

export function restoreTheme<T extends object>(stored: T | string): T {
  if (typeof stored !== 'string') return stored;
  return JSON.parse(stored, (_key, value: unknown) => {
    if (typeof value !== 'string' || !value.startsWith('~')) return value;
    if (value.startsWith('~~')) return value.slice(1);
    if (value.startsWith('~date:')) {
      const iso = value.slice(6);
      return iso.endsWith('Z') ? new Date(iso) : parse(`date = ${iso}`).date;
    }
    if (value.startsWith('~bytes:')) {
      const bytes = value.slice(7);
      return Uint8Array.from(bytes ? bytes.split(',').map(Number) : []);
    }
    if (value.startsWith('~number:')) return Number(value.slice(8));
    return value;
  }) as T;
}

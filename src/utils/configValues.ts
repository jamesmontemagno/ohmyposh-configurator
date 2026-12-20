export function isConfigRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && !(value instanceof Date) && !(value instanceof Uint8Array);
}

export function cloneConfigValue(value: unknown, omitNulls = false): unknown {
  if (value instanceof Date) {
    // structuredClone turns TOML local dates, times and floating timestamps into UTC dates.
    const DateType = value.constructor as DateConstructor;
    return new DateType(value.toISOString());
  }
  if (value instanceof Uint8Array) return value.slice();
  if (Array.isArray(value)) {
    const items = omitNulls ? value.filter(item => item != null) : value;
    return items.map(item => cloneConfigValue(item ?? null, omitNulls));
  }
  if (isConfigRecord(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined && (!omitNulls || item !== null))
        .map(([key, item]) => [key, cloneConfigValue(item, omitNulls)])
    );
  }
  return value;
}

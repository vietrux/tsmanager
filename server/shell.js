export const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

export function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

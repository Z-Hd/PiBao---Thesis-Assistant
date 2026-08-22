import { randomBytes } from "node:crypto";

/** Repository 共享的 row 取值与基础工具。所有领域 repository 都应复用这里的实现。 */

export type Row = Record<string, unknown>;

const shortIdLength = 6;
const shortIdAlphabet = "0123456789abcdefghijklmnopqrstuvwxyz";

export function createId(prefix: string): string {
  return `${prefix}_${randomShortIdSegment()}`;
}

function randomShortIdSegment(): string {
  return Array.from(randomBytes(shortIdLength), (byte) => {
    return shortIdAlphabet[byte % shortIdAlphabet.length];
  }).join("");
}

export function nowMillis(): number {
  return Date.now();
}

export function jsonOrNull(value: unknown): string | null {
  return value === undefined ? null : JSON.stringify(value);
}

export function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string" || value.length === 0) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function toIso(value: number): string {
  return new Date(value).toISOString();
}

export function optionalIso(value: unknown): string | undefined {
  return typeof value === "number" ? toIso(value) : undefined;
}

export function millisFromIso(value: string | undefined): number | undefined {
  return value !== undefined ? new Date(value).getTime() : undefined;
}

export function stringValue(row: Row, key: string): string {
  const value = row[key];
  return typeof value === "string" ? value : "";
}

export function optionalString(row: Row, key: string): string | undefined {
  const value = row[key];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function numberValue(row: Row, key: string): number {
  const value = row[key];
  return typeof value === "number" ? value : 0;
}

export function optionalNumber(row: Row, key: string): number | undefined {
  const value = row[key];
  return typeof value === "number" ? value : undefined;
}

export function booleanValue(row: Row, key: string): boolean {
  return numberValue(row, key) !== 0;
}

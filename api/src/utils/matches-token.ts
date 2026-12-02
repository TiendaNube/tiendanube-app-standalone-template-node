import { timingSafeEqual } from "node:crypto";

export const matchesToken = (value: unknown, expected?: string): boolean => {
  if (typeof value !== "string" || !expected ||
    !/^[a-f0-9]{64}$/.test(value) || value.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(Buffer.from(value), Buffer.from(expected));
};

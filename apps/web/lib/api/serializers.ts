type TimestampValue = Date | string;

export function toIsoString(value: TimestampValue) {
  return value instanceof Date ? value.toISOString() : value;
}

import { NextResponse } from 'next/server';
import type { ApiError, ApiResponse, PaginatedApiSuccess } from '@se-platform/shared-types';

export function jsonSuccess<T>(data: T, init?: ResponseInit) {
  const body: ApiResponse<T> = {
    data,
    error: null,
  };

  return NextResponse.json(body, init);
}

export function jsonPaginatedSuccess<T>(
  data: T[],
  meta: PaginatedApiSuccess<T>['meta'],
  init?: ResponseInit,
) {
  const body: PaginatedApiSuccess<T> = {
    data,
    meta,
    error: null,
  };

  return NextResponse.json(body, init);
}

export function jsonError(message: string, code: string, status: number) {
  const body: ApiError = {
    data: null,
    error: {
      message,
      code,
    },
  };

  return NextResponse.json(body, { status });
}

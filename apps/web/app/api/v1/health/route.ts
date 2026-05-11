import { NextResponse } from 'next/server';
import type { ApiResponse } from '@se-platform/shared-types';
import { loadRuntimeHealthState } from '@/lib/server/runtime-health';

type HealthPayload = {
  status: 'ok';
  service: 'web';
  timestamp: string;
  runtime: Awaited<ReturnType<typeof loadRuntimeHealthState>>;
};

export async function GET() {
  const body: ApiResponse<HealthPayload> = {
    data: {
      status: 'ok',
      service: 'web',
      timestamp: new Date().toISOString(),
      runtime: await loadRuntimeHealthState(),
    },
    error: null,
  };

  return NextResponse.json(body);
}

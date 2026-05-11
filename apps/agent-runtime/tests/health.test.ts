import assert from 'node:assert/strict';
import test from 'node:test';
import { createHealthResponse } from '../src/orchestrator/health.js';

test('health response returns ok status', async () => {
  const response = await createHealthResponse();
  assert.equal(response.data.status, 'ok');
  assert.equal(response.error, null);
});

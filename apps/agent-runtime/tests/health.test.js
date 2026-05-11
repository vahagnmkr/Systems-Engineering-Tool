import assert from 'node:assert/strict';
import test from 'node:test';
import { createHealthResponse } from '../src/orchestrator/health.js';
test('health response returns ok status', () => {
    const response = createHealthResponse();
    assert.equal(response.data.status, 'ok');
    assert.equal(response.error, null);
});

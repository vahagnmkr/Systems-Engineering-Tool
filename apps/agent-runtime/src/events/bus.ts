import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { RuntimeEvent } from './types';

const runtimeEventEmitter = new EventEmitter();
runtimeEventEmitter.setMaxListeners(200);

const RUNTIME_EVENT_NAME = 'runtime-event';

export function publishRuntimeEvent(event: Omit<RuntimeEvent, 'eventId' | 'timestamp'>) {
  const hydrated: RuntimeEvent = {
    eventId: randomUUID(),
    timestamp: new Date().toISOString(),
    ...event,
  };

  runtimeEventEmitter.emit(RUNTIME_EVENT_NAME, hydrated);
  return hydrated;
}

export function subscribeToRuntimeEvents(listener: (event: RuntimeEvent) => void) {
  runtimeEventEmitter.on(RUNTIME_EVENT_NAME, listener);
  return () => {
    runtimeEventEmitter.off(RUNTIME_EVENT_NAME, listener);
  };
}

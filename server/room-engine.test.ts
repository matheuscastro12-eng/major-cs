// O motor empacotado precisa ser o do código: mexeu no motor, gere de novo com `node scripts/build-room-engine.ts`.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { ROOM_ENGINE, roomEngineCode } from '../scripts/build-room-engine.ts';
import * as host from '../src/v3/engine/career/room/host.ts';
import * as bundle from './room-engine.js';

test('server/room-engine.js é o motor deste commit', async () => {
  expect(readFileSync(ROOM_ENGINE, 'utf8') === await roomEngineCode(), 'motor empacotado velho: rode node scripts/build-room-engine.ts').toBe(true);
});

test('a declaração escrita à mão tem os nomes do motor', () => {
  expect(Object.keys(bundle).sort()).toEqual(Object.keys(host).sort());
  const declared = [...readFileSync(ROOM_ENGINE.replace('.js', '.d.ts'), 'utf8').matchAll(/export declare (?:function|const) (\w+)/g)].map((m) => m[1]);
  expect(declared.sort()).toEqual(Object.keys(host).sort());
});

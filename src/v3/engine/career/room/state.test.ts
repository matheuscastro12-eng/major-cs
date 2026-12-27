// Mundo ou mesa: todo campo da carreira tem de estar de um lado. Campo novo no save quebra este teste de propósito.
import { expect, test } from 'vitest';
import { advanceRoomWeek, createRoom } from './turn.ts';
import { deskOf, viewFor, viewsOf, WORLD_KEYS, worldOf } from './state.ts';

test('dividir e juntar devolve a mesma carreira', () => {
  let room = createRoom('partes', ['furia', 'mouz']);
  for (let i = 0; i < 5; i++) room = advanceRoomWeek(room).room;
  for (const v of viewsOf(room)) expect(viewFor(worldOf(v), deskOf(v))).toEqual(v);
});

test('nenhum campo novo entra na mesa sem alguém decidir', () => {
  let room = createRoom('campos', ['furia', 'mouz']);
  const keys = new Set<string>();
  for (let i = 0; i < 8; i++) {
    for (const seat of room.seats) for (const k of Object.keys(seat.desk)) keys.add(k);
    room = advanceRoomWeek(room).room;
  }
  expect([...keys].filter((k) => (WORLD_KEYS as readonly string[]).includes(k))).toEqual([]);
  expect([...keys].sort()).toMatchInlineSnapshot(`
    [
      "academy",
      "activeVenuePreview",
      "aliveIn",
      "board",
      "boardroom",
      "brazilMilestones",
      "chemistry",
      "comms",
      "cupRuns",
      "demoReview",
      "demoRoom",
      "depth",
      "diary",
      "entry",
      "europeBootcamp",
      "finances",
      "grown",
      "hltv",
      "immersion",
      "inbox",
      "lastMatchAbsWeek",
      "legacy",
      "liveMatch",
      "majorRun",
      "majorSpot",
      "majorStickers",
      "matchHistory",
      "meta",
      "negotiations",
      "news",
      "nextOpponentId",
      "nextSerial",
      "quickMatch",
      "scoutingMissions",
      "selectedMapId",
      "series",
      "shownRates",
      "staff",
      "told",
      "userClubId",
      "veto",
      "weeklyPlan",
    ]
  `);
});

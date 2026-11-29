import assert from "node:assert/strict";
import {
  onRequestDelete,
  onRequestGet,
  onRequestPatch,
  onRequestPost,
} from "@worker/api/connections";
import type { Env, Json } from "@worker/lib/env";
import * as z from "zod/mini";
import { call } from "@worker/test/helpers/api";
import { makeEnv } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

const Created = z.object({ id: z.number() });

const create = async (env: Env, name: string) =>
  (
    await expectJson(
      call(onRequestPost, env, "POST /api/connections", { body: { name } }),
      201,
      Created,
    )
  ).id;

const detail = async (env: Env, id: number) =>
  (await expectJson(call(onRequestGet, env, `GET /api/connections/${id}`))).item;

test("a yearly date may have no year", async () => {
  const env = makeEnv();
  const id = await create(env, "Sam");
  const dates = [{ label: "Birthday", date: "--11-20", yearly: true }];

  assert.equal(
    (await call(onRequestPatch, env, `PATCH /api/connections/${id}`, { body: { dates } })).status,
    200,
  );
  assert.deepEqual((await detail(env, id)).dates, dates);
});

test("dates list by month and day, with or without a year", async () => {
  const env = makeEnv();
  const id = await create(env, "Sam");

  await call(onRequestPatch, env, `PATCH /api/connections/${id}`, {
    body: {
      dates: [
        { label: "Anniversary", date: "2019-12-01", yearly: true },
        { label: "Birthday", date: "--11-20", yearly: true },
      ],
    },
  });

  assert.deepEqual(
    (await detail(env, id)).dates.map((d: { label: string }) => d.label),
    ["Birthday", "Anniversary"],
  );
});

test("a link shows on both people's pages", async () => {
  const env = makeEnv();
  const raj = await create(env, "Raj");
  const cindy = await create(env, "Cindy");

  assert.equal(
    (
      await call(onRequestPatch, env, `PATCH /api/connections/${cindy}`, {
        body: { links: [{ id: raj, label: "partner" }] },
      })
    ).status,
    200,
  );

  assert.deepEqual((await detail(env, cindy)).links, [{ id: raj, name: "Raj", label: "partner" }]);
  assert.deepEqual((await detail(env, raj)).links, [
    { id: cindy, name: "Cindy", label: "partner" },
  ]);
});

test("saving links replaces every link the person has, on either side", async () => {
  const env = makeEnv();
  const raj = await create(env, "Raj");
  const cindy = await create(env, "Cindy");
  const priya = await create(env, "Priya");

  await call(onRequestPatch, env, `PATCH /api/connections/${raj}`, {
    body: { links: [{ id: cindy, label: "partner" }] },
  });
  await call(onRequestPatch, env, `PATCH /api/connections/${cindy}`, {
    body: { links: [{ id: priya, label: "sister" }] },
  });

  assert.deepEqual((await detail(env, raj)).links, []);
  assert.deepEqual((await detail(env, priya)).links, [
    { id: cindy, name: "Cindy", label: "sister" },
  ]);
});

test("met through names who introduced us, and their page lists who they introduced", async () => {
  const env = makeEnv();
  const raj = await create(env, "Raj");
  const cindy = await create(env, "Cindy");

  await call(onRequestPatch, env, `PATCH /api/connections/${cindy}`, {
    body: { metThroughId: raj },
  });

  assert.deepEqual((await detail(env, cindy)).metThrough, { id: raj, name: "Raj" });
  assert.deepEqual((await detail(env, raj)).introduced, [{ id: cindy, name: "Cindy" }]);

  await call(onRequestPatch, env, `PATCH /api/connections/${cindy}`, {
    body: { metThroughId: null },
  });

  assert.equal((await detail(env, cindy)).metThrough, null);
});

test("the list carries links, met through and who each person introduced", async () => {
  const env = makeEnv();
  const raj = await create(env, "Raj");
  const cindy = await create(env, "Cindy");

  await call(onRequestPatch, env, `PATCH /api/connections/${cindy}`, {
    body: { metThroughId: raj, links: [{ id: raj, label: "partner" }] },
  });
  const { connections } = await expectJson(call(onRequestGet, env, "GET /api/connections"));

  assert.deepEqual(
    connections.map(({ name, links, metThrough, introduced }: Record<string, Json>) => ({
      name,
      links,
      metThrough,
      introduced,
    })),
    [
      {
        name: "Cindy",
        links: [{ id: raj, name: "Raj", label: "partner" }],
        metThrough: { id: raj, name: "Raj" },
        introduced: [],
      },
      {
        name: "Raj",
        links: [{ id: cindy, name: "Cindy", label: "partner" }],
        metThrough: null,
        introduced: [{ id: cindy, name: "Cindy" }],
      },
    ],
  );
});

test("a create saves links and met through in one call", async () => {
  const env = makeEnv();
  const raj = await create(env, "Raj");

  const created = call(onRequestPost, env, "POST /api/connections", {
    body: { name: "Cindy", metThroughId: raj, links: [{ id: raj, label: "partner" }] },
  });

  const cindy = (await expectJson(created, 201, Created)).id;

  assert.deepEqual((await detail(env, cindy)).metThrough, { id: raj, name: "Raj" });
  assert.deepEqual((await detail(env, raj)).links, [
    { id: cindy, name: "Cindy", label: "partner" },
  ]);
});

test("deleting a Connection removes its links and clears met through pointing at it", async () => {
  const env = makeEnv();
  const raj = await create(env, "Raj");
  const cindy = await create(env, "Cindy");

  await call(onRequestPatch, env, `PATCH /api/connections/${cindy}`, {
    body: { metThroughId: raj, links: [{ id: raj, label: "partner" }] },
  });

  assert.equal((await call(onRequestDelete, env, `DELETE /api/connections/${raj}`)).status, 204);
  const left = await detail(env, cindy);

  assert.deepEqual([left.links, left.metThrough], [[], null]);
});

const REJECTED: [string, (self: number, other: number) => Json][] = [
  [
    "a yearless one-off date",
    () => ({ dates: [{ label: "Party", date: "--11-20", yearly: false }] }),
  ],
  [
    "a yearless day that doesn't exist",
    () => ({ dates: [{ label: "Birthday", date: "--02-30", yearly: true }] }),
  ],
  ["a link to themselves", (self) => ({ links: [{ id: self, label: "me" }] })],
  ["a link to nobody", () => ({ links: [{ id: 999, label: "partner" }] })],
  [
    "two links to the same person",
    (_, other) => ({
      links: [
        { id: other, label: "partner" },
        { id: other, label: "wife" },
      ],
    }),
  ],
  ["a link with no label", (_, other) => ({ links: [{ id: other, label: " " }] })],
  ["met through themselves", (self) => ({ metThroughId: self })],
  ["met through nobody", () => ({ metThroughId: 999 })],
];

for (const [name, bodyOf] of REJECTED)
  test(`PATCH rejects ${name}`, async () => {
    const env = makeEnv();
    const self = await create(env, "Sam");
    const other = await create(env, "Priya");

    assert.equal(
      (
        await call(onRequestPatch, env, `PATCH /api/connections/${self}`, {
          body: bodyOf(self, other),
        })
      ).status,
      400,
    );
  });

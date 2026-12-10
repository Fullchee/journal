import assert from "node:assert/strict";
import type { Env } from "@worker/lib/env";
import { onRequestGet, onRequestPost, onRequestPut } from "@worker/api/attachments";
import * as z from "zod/mini";
import { call } from "@worker/test/helpers/api";
import { accessHeaders, makeEnv, OWNER, STRANGER } from "@worker/test/helpers/env";
import { expectJson } from "@worker/test/helpers/json";

const ETAG = '"abc"';

interface Put {
  key: string;
  bytes: ArrayBuffer;
  contentType: string;
}

const bucket = (objects: Record<string, string>, puts: Put[] = []): Env["ATTACHMENTS"] => ({
  put: (key, bytes, options) => {
    puts.push({ key, bytes, contentType: options.httpMetadata.contentType });
    objects[key] = new TextDecoder().decode(bytes);

    return Promise.resolve();
  },
  get: (key, options) => {
    const content = objects[key];

    if (content === undefined) return Promise.resolve(null);
    const meta = { httpEtag: ETAG, httpMetadata: { contentType: "image/png" } };

    return Promise.resolve(
      options?.onlyIf.get("if-none-match") === ETAG
        ? meta
        : { ...meta, body: new Blob([content]).stream() },
    );
  },
});

const get = (
  path: string[],
  {
    email = OWNER,
    objects = {},
    ifNoneMatch,
  }: { email?: string | null; objects?: Record<string, string>; ifNoneMatch?: string } = {},
) => {
  const headers = accessHeaders(email);

  if (ifNoneMatch !== undefined) headers["if-none-match"] = ifNoneMatch;

  return onRequestGet({
    env: { ...makeEnv(), ATTACHMENTS: bucket(objects) },
    params: { path },
    request: new Request(`https://x/api/attachments/${path.join("/")}`, { headers }),
  });
};

test("an attachment streams from R2 with its content type", async () => {
  const res = await get(["Wind down", "Untitled.png"], {
    objects: { "Wind down/Untitled.png": "png-bytes" },
  });

  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/png");
  assert.equal(await res.text(), "png-bytes");
});

test("an attachment is revalidated by ETag, not cached blindly", async () => {
  const res = await get(["a.png"], { objects: { "a.png": "x" } });

  assert.equal(res.headers.get("etag"), ETAG);
  assert.equal(res.headers.get("cache-control"), "private, no-cache");
});

test("an unchanged attachment is a 304 with no body", async () => {
  const res = await get(["a.png"], { objects: { "a.png": "x" }, ifNoneMatch: ETAG });

  assert.equal(res.status, 304);
  assert.equal(res.headers.get("etag"), ETAG);
  assert.equal(await res.text(), "");
});

test("a missing attachment is a 404", async () => {
  assert.equal((await get(["nope.png"])).status, 404);
});

test("a request that bypassed Access is refused", async () => {
  assert.equal((await get(["a.png"], { email: null, objects: { "a.png": "x" } })).status, 401);
});

test("a path that climbs out of its folder is refused", async () => {
  assert.equal((await get(["..", "secret"], { objects: { "../secret": "x" } })).status, 400);
});

const post = (
  folder: string,
  {
    email = OWNER,
    type = "image/png",
    body = "png-bytes",
    objects = {},
    puts = [],
    contentLength,
  }: {
    email?: string | null;
    type?: string;
    body?: BodyInit;
    objects?: Record<string, string>;
    puts?: Put[];
    contentLength?: string;
  } = {},
) => {
  const headers = new Headers({ ...accessHeaders(email), "content-type": type });

  if (contentLength !== undefined) headers.set("content-length", contentLength);

  return onRequestPost({
    env: { ...makeEnv(), ATTACHMENTS: bucket(objects, puts) },
    params: { path: [folder] },
    request: new Request(`https://x/api/attachments/${folder}`, {
      method: "POST",
      headers,
      body,
    }),
  });
};

const Uploaded = z.object({ url: z.string() });

const urlOf = async (res: Promise<Response>, status: number) =>
  (await expectJson(res, status, Uploaded)).url;

test("an owner upload is stored under habits/<uuid>.png and returns its url", async () => {
  const puts: Put[] = [];
  const url = await urlOf(post("habits", { puts }), 201);

  assert.match(url, /^\/api\/attachments\/habits\/[0-9a-f-]{36}\.png$/);
  assert.equal(puts[0]!.key, url.replace("/api/attachments/", ""));
  assert.equal(puts[0]!.contentType, "image/png");
  assert.equal(new TextDecoder().decode(puts[0]?.bytes), "png-bytes");
});

for (const { type, ext } of [
  { type: "image/jpeg", ext: "jpg" },
  { type: "image/gif", ext: "gif" },
  { type: "image/webp", ext: "webp" },
]) {
  test(`a ${type} upload gets a .${ext} key`, async () => {
    const url = await urlOf(post("habits", { type }), 201);

    assert.ok(url.endsWith(`.${ext}`), url);
  });
}

test("an upload from a non-owner is refused", async () => {
  assert.equal((await post("habits", { email: STRANGER })).status, 403);
});

test("an upload that bypassed Access is refused", async () => {
  assert.equal((await post("habits", { email: null })).status, 401);
});

test("an upload to an unknown folder is a 400", async () => {
  assert.equal((await post("notes")).status, 400);
});

test("a request with no path is not found", async () => {
  const env = { ...makeEnv(), ATTACHMENTS: bucket({}) };
  const res = await call(onRequestGet, env, "GET /api/attachments");

  assert.equal(res.status, 404);
});

test("an object without stored metadata streams as octet-stream", async () => {
  const env = {
    ...makeEnv(),
    ATTACHMENTS: {
      ...bucket({}),
      get: () => Promise.resolve({ httpEtag: ETAG, body: new Blob(["x"]).stream() }),
    },
  };

  const res = await call(onRequestGet, env, "GET /api/attachments/a.bin", {
    params: { path: ["a.bin"] },
  });

  assert.equal(res.headers.get("content-type"), "application/octet-stream");
});

test("an attachment passes on the file name its upload stored", async () => {
  const disposition = 'attachment; filename="Morning Song.opus"';

  const env = {
    ...makeEnv(),
    ATTACHMENTS: {
      ...bucket({}),
      get: () =>
        Promise.resolve({
          httpEtag: ETAG,
          httpMetadata: { contentType: "audio/ogg", contentDisposition: disposition },
          body: new Blob(["x"]).stream(),
        }),
    },
  };

  const res = await call(onRequestGet, env, "GET /api/attachments/alarm-song/song", {
    params: { path: ["alarm-song", "song"] },
  });

  assert.equal(res.headers.get("content-disposition"), disposition);
});

test("an upload without a content type is a 415", async () => {
  const env = { ...makeEnv(), ATTACHMENTS: bucket({}) };

  const res = await call(onRequestPost, env, "POST /api/attachments/habits", {
    params: { path: ["habits"] },
  });

  assert.equal(res.status, 415);
});

test("an upload that is not an image is a 415", async () => {
  assert.equal((await post("habits", { type: "text/html" })).status, 415);
});

const TOO_LARGE = new Uint8Array(10 * 1024 * 1024 + 1);

test("an upload over 10 MB is a 413", async () => {
  assert.equal((await post("habits", { body: new Blob([TOO_LARGE]) })).status, 413);
});

test("an upload declaring over 10 MB is a 413 before the body is read", async () => {
  assert.equal((await post("habits", { contentLength: String(10 * 1024 * 1024 + 1) })).status, 413);
});

test("an uploaded url round-trips through the GET handler", async () => {
  const objects: Record<string, string> = {};
  const url = await urlOf(post("habits", { objects }), 201);
  const res = await get(url.replace("/api/attachments/", "").split("/"), { objects });

  assert.equal(await res.text(), "png-bytes");
});

test("an encoded path is read from its decoded key", async () => {
  const res = await get(["Wind%20down", "Untitled.png"], {
    objects: { "Wind down/Untitled.png": "png-bytes" },
  });

  assert.equal(await res.text(), "png-bytes");
});

test("an encoded segment that climbs out of its folder is refused", async () => {
  assert.equal((await get(["%2E%2E", "secret"], { objects: { "../secret": "x" } })).status, 400);
});

test("an encoded slash inside a segment is refused", async () => {
  assert.equal((await get(["a%2Fb.png"], { objects: { "a/b.png": "x" } })).status, 400);
});

test("a malformed escape is refused", async () => {
  assert.equal((await get(["%E0%A4%A.png"])).status, 400);
});

const putCareer = (
  path: string[],
  {
    email = OWNER,
    body = "png-bytes",
    objects = {},
    puts = [],
  }: {
    email?: string | null;
    body?: BodyInit;
    objects?: Record<string, string>;
    puts?: Put[];
  } = {},
) =>
  onRequestPut({
    env: { ...makeEnv(), ATTACHMENTS: bucket(objects, puts) },
    params: { path },
    request: new Request(`https://x/api/attachments/${path.join("/")}`, {
      method: "PUT",
      headers: { ...accessHeaders(email), "content-type": "application/json" },
      body,
    }),
  });

test("a career image is stored at its own path, typed by its extension", async () => {
  const puts: Put[] = [];
  const url = await urlOf(putCareer(["career", "stories", "Launch%20day.PNG"], { puts }), 200);

  assert.equal(url, "/api/attachments/career/stories/Launch%20day.PNG");
  assert.deepEqual(
    puts.map(({ key, contentType }) => ({ key, contentType })),
    [{ key: "career/stories/Launch day.PNG", contentType: "image/png" }],
  );
});

test("putting a career image again overwrites the same key", async () => {
  const objects: Record<string, string> = {};
  await putCareer(["career", "a.jpg"], { objects, body: "old" });
  await putCareer(["career", "a.jpg"], { objects, body: "new" });

  assert.deepEqual(objects, { "career/a.jpg": "new" });
});

for (const { ext, type } of [
  { ext: "jpeg", type: "image/jpeg" },
  { ext: "gif", type: "image/gif" },
  { ext: "webp", type: "image/webp" },
]) {
  test(`a career .${ext} is stored as ${type}`, async () => {
    const puts: Put[] = [];
    await putCareer(["career", `a.${ext}`], { puts });

    assert.equal(puts[0]?.contentType, type);
  });
}

test("a put outside career/ is refused", async () => {
  assert.equal((await putCareer(["habits", "a.png"])).status, 400);
  assert.equal((await putCareer(["career"])).status, 400);
  assert.equal((await putCareer(["career", "..", "a.png"])).status, 400);
});

test("a career file that is not an image is a 415", async () => {
  assert.equal((await putCareer(["career", "review.html"])).status, 415);
});

test("a career image over 10 MB is a 413", async () => {
  assert.equal((await putCareer(["career", "a.png"], { body: new Blob([TOO_LARGE]) })).status, 413);
});

test("a career put from a non-owner is refused", async () => {
  assert.equal((await putCareer(["career", "a.png"], { email: STRANGER })).status, 403);
});

test("a career put that bypassed Access is refused", async () => {
  assert.equal((await putCareer(["career", "a.png"], { email: null })).status, 401);
});

test("a put career image round-trips through the GET handler", async () => {
  const objects: Record<string, string> = {};
  const url = await urlOf(putCareer(["career", "My%20photo.png"], { objects }), 200);
  const res = await get(url.replace("/api/attachments/", "").split("/"), { objects });

  assert.equal(await res.text(), "png-bytes");
});

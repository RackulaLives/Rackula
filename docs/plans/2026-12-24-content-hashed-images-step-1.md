# Content-hashed Images, Step 1: Stop Today's Data Loss

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the server-mode bugs on main that lose images or layout versions, so they reach a release before the storage format changes.

**Architecture:** Five small fixes to the existing save path, with no format change. Tasks 1 to 3 change the client's save and base tracking. Tasks 4 and 5 fix the bundled nginx and the snapshot upload route.

**Tech Stack:** Svelte 5, TypeScript, Vitest, Bun, Hono, nginx.

**Spec:** `docs/superpowers/specs/2026-12-24-content-hashed-images-design.md`, section "Rollout", step 1. Steps 2 to 4 get their own plans once this has merged.

## Global Constraints

- Two PRs, each from fresh `origin/main`: `fix/3765-save-path-data-loss` (Tasks 1 to 3) and `fix/3765-proxy-uploads` (Tasks 4 and 5). Each body says `Part of #3765`. Neither closes #3730 or #3765.
- No change to the stored layout format, `src/lib/schemas` or `src/lib/utils/yaml.ts`.
- A server request without `X-Rackula-Updated-At` keeps its current behaviour: no snapshot. `api/src/snapshots.test.ts` pins this for older clients.
- Test rules in `CLAUDE.md` apply: no `querySelector`, no `toHaveClass`, no literal `toHaveLength`.
- Text in docs and messages: no em dashes, no smart quotes, no emoji, no bold in list items.
- Commit with `git commit -s`, format `type: description`, with a `Co-Authored-By` trailer.
- Check that git hooks run in the worktree before the first push. `git rev-parse --git-path hooks` must name a directory that exists. In an earlier worktree it did not, and nothing was checked.

## Changes made while building

Step 1 is built. Do not follow Tasks 2, 4 and 5 as written: the PRs replaced parts of them, as listed here. The tasks are kept as the record of the original plan.

- Task 2: `saveLayoutToServer` reports the stored version through an `onCommitted` callback before it writes any image, instead of on the error. Waiting for the images left overlapping saves with an older base. The base lives in memory until the save finishes, never moves backwards, and is not changed by a save that started before the layout was reopened.
- Task 4: nginx also needed `proxy_request_buffering off`. With only the size limit, a 5MB image filled the 5MB `/tmp`. The check is a script that CI runs on the built image, not a manual run. The upstream connection is also kept open, so an older nginx does not lose an early refusal.
- Task 5: the app still uploads snapshots with `POST`. nginx adds the write token to a `POST` only when it carries YAML, which another site cannot send without a preflight. The `PUT` route was built and removed: a repeatable `PUT` needed duplicate handling that kept causing new problems, and this needs no API or app change.

## Review Focus

- A save still in flight when the user restores a snapshot: the version it saved must still be backed up. (Task 3)
- The first save of a new layout: it is created normally, with no snapshot. (Task 3)
- An image that keeps failing to upload: retries must not fill the 5 snapshot slots and push out real ones. (Task 2)
- A layout at its image limit where one image is removed and another added: the removed one is deleted before the new one uploads. (Task 1)
- A snapshot upload with a wrong or missing write token: still refused. (Task 5)

---

## PR 1: save path

### Task 1: Upload over an image instead of deleting it first

**Files:**

- Modify: `src/lib/storage/api.ts` (`reconcileServerAssets` and its doc comment)
- Test: `src/tests/save-layout-to-server.test.ts`, `api/src/security/storage-quota-middleware.test.ts`

**Interfaces:**

- Consumes: nothing.
- Produces: no signature change.

- [ ] **Step 1: Write the failing client tests**

Add beside the existing orphan test, using its `makeRoutedFetch`, `userFace` and constants:

```ts
it("never deletes an image it is replacing, even when the upload fails", async () => {
  const { fetchMock, calls } = makeRoutedFetch({
    listing: [{ deviceSlug: DEVICE_ID, face: "front", ext: "png", size: 16 }],
    failAssetPut: true,
  });
  vi.stubGlobal("fetch", fetchMock);

  await expect(
    saveLayoutToServer(
      createTestLayout({ metadata: { id: SERVER_UUID } }),
      imageMap([[PLACEMENT_KEY, userFace()]]),
      null,
    ),
  ).rejects.toThrow();

  expect(calls.filter((c) => c.method === "DELETE")).toEqual([]);
});

it("deletes removed images before uploading new ones, so a full layout can swap", async () => {
  const { fetchMock, calls } = makeRoutedFetch({
    listing: [{ deviceSlug: DEVICE_ID, face: "rear", ext: "png", size: 16 }],
  });
  vi.stubGlobal("fetch", fetchMock);

  await saveLayoutToServer(
    createTestLayout({ metadata: { id: SERVER_UUID } }),
    imageMap([[PLACEMENT_KEY, userFace()]]),
    null,
  );

  const assetWrites = calls
    .filter((c) => c.method !== "GET" && c.url.includes("/assets/"))
    .map((c) => `${c.method} ${c.url.split("/").pop()}`);
  expect(assetWrites).toEqual(["DELETE rear", "PUT front"]);
});
```

- [ ] **Step 2: Write the server test the fix relies on**

In the `asset quota` block of `storage-quota-middleware.test.ts`, add `"allows replacing an existing asset at the limit"`. Create `dell-r640/front.png` and `rear.png` as the neighbouring test does, set `maxAssetsPerLayout: 2`, `PUT` to `.../dell-r640/front`, and expect status `201`.

- [ ] **Step 3: Run the tests**

Run: `npx vitest run src/tests/save-layout-to-server.test.ts` Expected: both new tests FAIL, each showing an extra `DELETE` of `front`.

Run: `(cd api && bun test src/security/storage-quota-middleware.test.ts)` Expected: PASS. The server already allows this. If it fails, stop: the client fix is not safe.

- [ ] **Step 4: Remove the delete before each upload in `reconcileServerAssets`**

Keep the orphan loop, and keep it before the uploads. Rewrite the doc comment, which currently justifies the delete by the image limit. Update the comment in the existing orphan test that says "DELETE-then-PUT dodges the 507".

- [ ] **Step 5: Run the client tests again**

Run: `npx vitest run src/tests/save-layout-to-server.test.ts` Expected: PASS.

- [ ] **Step 6: Commit** as `fix: upload images in place instead of deleting them first`

### Task 2: Keep the saved version's timestamp when an image upload fails

> Replaced. Built in #3773 with an `onCommitted` callback that runs before any image is written. See "Changes made while building".

When the layout saves but an image fails, the client keeps its old base. Every retry then looks like a conflict, and the server takes another snapshot.

**Files:**

- Modify: `src/lib/storage/api.ts` (`PersistenceError`, `saveLayoutToServer`)
- Modify: `src/lib/storage/manager.svelte.ts` (`handleSaveToServer` and the autosave effect)
- Test: `src/tests/save-layout-to-server.test.ts`, `src/tests/persistence-manager-autosave.test.ts`

**Interfaces:**

- Produces: `new PersistenceError(message: string, statusCode?: number, committedUpdatedAt?: string)`, with `committedUpdatedAt` as a public readonly field. It is set only when the layout itself was saved and a later step failed.
- Produces: `adoptCommittedBase(error: unknown, context: CompletedSaveContext): void`, module-private in `manager.svelte.ts`, using the context type that `finalizeSuccessfulSave` already takes.

- [ ] **Step 1: Write the failing tests**

In `save-layout-to-server.test.ts`, make `makeRoutedFetch` return the header `X-Rackula-Updated-At: 2026-06-20T00:00:00.000Z` on the layout `PUT`, as the real server does. Then add `"reports the saved version when an image upload fails"`: save with `failAssetPut: true` and assert

```ts
await expect(save).rejects.toMatchObject({
  name: "PersistenceError",
  statusCode: 500,
  committedUpdatedAt: "2026-06-20T00:00:00.000Z",
});
```

In `persistence-manager-autosave.test.ts`, follow the fetch-stub pattern of `"threads the first save's echo into the second save's X-Rackula-Updated-At"` and add `"uses the saved version as the base after an image upload fails"`. Load a layout with one user image, set the base to `2026-06-14T09:00:00.000Z`, and make the layout `PUT` succeed with `2026-06-14T10:00:00.000Z` while the asset `PUT` returns 500. Assert:

```ts
expect(await handleSaveToServer()).toBe(false);
expect(getServerBaseUpdatedAt()).toBe("2026-06-14T10:00:00.000Z");
expect(getLayoutStore().isDirty).toBe(true);
```

Add `"does not move the base when a different layout is open by the time the upload fails"`: same setup, but load a layout with another `metadata.id` before the asset response resolves. Assert the base set by that second load is unchanged.

- [ ] **Step 2: Run them**

Run: `npx vitest run src/tests/save-layout-to-server.test.ts src/tests/persistence-manager-autosave.test.ts` Expected: the first two new tests FAIL (`committedUpdatedAt` undefined, base still `09:00`). The third may already pass.

- [ ] **Step 3: Implement in `api.ts`**

Read `X-Rackula-Updated-At` from the layout `PUT` response before the image step. If the image step throws, rethrow a `PersistenceError` with the same message and status code plus that value. An error that is not a `PersistenceError` keeps its message and has no status code. Leave the header out of the error when the response has none.

- [ ] **Step 4: Implement in `manager.svelte.ts`**

`adoptCommittedBase` does nothing unless the error carries `committedUpdatedAt`, `abandonGeneration` is still current, and `layout.metadata.id` matches the open layout. Otherwise it sets the server base and re-saves the session, as `finalizeSuccessfulSave` does, without clearing the dirty flag. Call it in both catch blocks, before `handlePersistenceError`. In `handleSaveToServer`, the snapshot and generation must be captured outside the `try`.

- [ ] **Step 5: Run the tests again**

Run: `npx vitest run src/tests/save-layout-to-server.test.ts src/tests/persistence-manager-autosave.test.ts` Expected: PASS.

- [ ] **Step 6: Commit** as `fix: keep the saved version as the base when an image upload fails`

### Task 3: Back up the current version when a restored snapshot is saved

Restoring a snapshot clears the base so the server will back up its current copy. With no base the client sends no header, and the server treats that as an older client and takes no backup.

**Files:**

- Modify: `src/lib/storage/api.ts` (`saveLayoutToServer`)
- Modify: `src/lib/storage/server-base.ts`
- Modify: `src/lib/storage/manager.svelte.ts` (`finalizeSuccessfulSave`, `adoptCommittedBase`, both save paths)
- Modify: `src/lib/storage/load-pipeline.ts` (the comment in `loadFromFile` that says a null base is a create)
- Test: `src/tests/persistence-api.test.ts`, `src/tests/persistence-manager-autosave.test.ts`, `api/src/snapshots.test.ts`

**Interfaces:**

- Consumes: `adoptCommittedBase` from Task 2.
- Produces: `getServerBaseGeneration(): number` in `server-base.ts`. It goes up each time `setServerBaseUpdatedAt(null)` is called.
- Produces: `CompletedSaveContext` gains `baseGeneration?: number`.

- [ ] **Step 1: Write the server tests**

In `snapshots.test.ts`, next to the legacy client test, using its helpers:

```ts
it("overwrite with base 'none' snapshots the stored copy", async () => {
  const app = await createApp(buildEnv());
  await putLayout(app, TEST_UUID, createLayoutYaml("My Layout", "v1"));

  const response = await putLayout(
    app,
    TEST_UUID,
    createLayoutYaml("My Layout", "v2"),
    { "X-Rackula-Updated-At": "none" },
  );

  expect(response.status).toBe(200);
  expect((await snapshotFilesOnDisk(TEST_UUID)).length).toBeGreaterThan(0);
});

it("creating a layout with base 'none' takes no snapshot", async () => {
  const app = await createApp(buildEnv());
  const response = await putLayout(
    app,
    TEST_UUID,
    createLayoutYaml("My Layout", "v1"),
    { "X-Rackula-Updated-At": "none" },
  );

  expect(response.status).toBe(201);
  expect(await snapshotFilesOnDisk(TEST_UUID)).toEqual([]);
});
```

Run: `(cd api && bun test src/snapshots.test.ts)` Expected: PASS without a server change, because both drivers compare the value as text. This means the fix also works against servers that have not updated.

- [ ] **Step 2: Write the failing client tests**

- In `persistence-api.test.ts`, replace `"omits X-Rackula-Updated-At when no base updatedAt is known"` with `"sends 'none' as the base when no updatedAt is known"`, asserting `headers.get("X-Rackula-Updated-At")` is `"none"`.
- In `persistence-manager-autosave.test.ts`, change the assertion that the first save has no header to expect `"none"`.
- In the same file add `"does not restore a base that was cleared while a save was in flight"`. Start `handleSaveToServer()` with a deferred layout response, call `setServerBaseUpdatedAt(null)`, resolve the response with `2026-06-14T10:00:00.000Z`, await the save, and assert `getServerBaseUpdatedAt()` is `null`. Add the same case where the asset `PUT` fails, to cover `adoptCommittedBase`.

Run: `npx vitest run src/tests/persistence-api.test.ts src/tests/persistence-manager-autosave.test.ts` Expected: the changed and new tests FAIL.

- [ ] **Step 3: Implement**

- `saveLayoutToServer` always sends the header, using `"none"` when `lastKnownUpdatedAt` is null. Do not store `"none"` as the base: `StorageStatusChip` shows the base as the last saved time.
- Both save paths capture `getServerBaseGeneration()` together with the base they send. `finalizeSuccessfulSave` and `adoptCommittedBase` set the base only if the generation is unchanged. A call without `baseGeneration` behaves as it does now.

- [ ] **Step 4: Run the related tests**

Run: `npx vitest related --run src/lib/storage/api.ts src/lib/storage/manager.svelte.ts src/lib/storage/server-base.ts` Expected: PASS. A test that still expects no header for a null base should be updated to `"none"`. Any other failure is a real regression.

- [ ] **Step 5: Check it in the running app**

Start the API and the dev server in server mode. Create a layout, make two edits so it has a snapshot, restore that snapshot, and wait for the autosave. List `GET /api/layouts/<id>/snapshots`. Expected: a new snapshot holding the version from just before the restore.

- [ ] **Step 6: Commit** as `fix: back up the current version when a restored snapshot is saved`

- [ ] **Step 7: Run the full checks and open PR 1**

Run: `npm run lint && npm run check && npm run test:run && (cd api && bun test && bun run test:workers && bun run typecheck)` Expected: all pass.

---

## PR 2: proxy uploads

### Task 4: Let images up to 5MB through the bundled nginx

> Extended. Built in #3772 with `proxy_request_buffering off` and `proxy_set_header Connection ""` as well, and a CI check that uploads 5MB. See "Changes made while building".

**Files:**

- Modify: `deploy/nginx.conf.template`, `deploy/lxc/nginx.conf` (the `location /api/` block in each)
- Test: `api/src/deploy-config.test.ts`

**Interfaces:** none.

- [ ] **Step 1: Confirm the bug, which has only been read from the config**

```bash
docker build -f deploy/Dockerfile -t rackula:step1 .
docker build -t rackula-api:step1 api
RACKULA_IMAGE=rackula:step1 RACKULA_API_IMAGE=rackula-api:step1 docker compose -p rackula-step1 --profile persist up -d
```

Create a layout with `PUT http://localhost:8080/api/layouts/<uuid>`. Then upload a 2MB file that starts with the 8-byte PNG signature to `PUT http://localhost:8080/api/assets/<uuid>/test-device/front` with `Content-Type: image/png`. Expected: `413` with an nginx HTML body. If the upload succeeds, stop and report: this task is not needed.

- [ ] **Step 2: Write the failing test**

Inside the existing `describe.each(configs)` block:

```ts
it("allows uploads up to the API's 5MB image limit", () => {
  expect(block).toContain("client_max_body_size 5m;");
});
```

Run: `(cd api && bun test src/deploy-config.test.ts)` Expected: FAIL for both configs.

- [ ] **Step 3: Add `client_max_body_size 5m;` to `location /api/` in both files**

Add a one-line comment that it matches `MAX_SIZE` in `api/src/storage/asset-validation.ts`, and that the API still limits layouts to 1MB.

- [ ] **Step 4: Verify**

Run: `(cd api && bun test src/deploy-config.test.ts)` Expected: PASS.

Rebuild the frontend image and repeat the upload from Step 1. Expected: `200`. A 6MB file is still refused with `413`.

Check the LXC file parses, with stubs for the two files the installer generates:

```bash
D=$(mktemp -d)
printf 'map $host $rackula_has_api_write_token { default 0; }\nmap $host $rackula_api_write_token { default ""; }\n' > "$D/rackula-api-token.conf"
cp deploy/lxc/security-headers.conf "$D/"
docker run --rm -v "$PWD/deploy/lxc/nginx.conf:/etc/nginx/conf.d/default.conf:ro" -v "$D:/etc/nginx/snippets:ro" nginx:alpine nginx -t
```

Expected: `syntax is ok` and `test is successful`.

Then stop the stack: `docker compose -p rackula-step1 --profile persist down`. Remove any `data` directory it created only if it did not exist before.

- [ ] **Step 5: Commit** as `fix: allow 5MB image uploads through the bundled nginx`

### Task 5: Upload losing copies as snapshots with PUT

> Replaced. Fixed in nginx instead. See "Changes made while building".

When a write token is set, nginx adds it only to `PUT` and `DELETE`, so the snapshot `POST` gets 401. Do not add `POST` to the nginx rule. The API skips its cross-site check for requests carrying the token (`api/src/security/origin-policy.ts`), and another site can send a simple `POST` without a preflight, so that would let it push snapshots.

**Files:**

- Modify: `api/src/routes/layouts.ts` (the snapshot upload route and the route list at the top of the file)
- Modify: `src/lib/storage/api.ts` (`uploadSnapshot`)
- Test: `api/src/snapshots.test.ts`, and the existing `uploadSnapshot` tests in `src/tests`

**Interfaces:**

- Produces: `PUT /layouts/:uuid/snapshots`, with the same body, checks and responses as the existing `POST`, which stays for older clients.

- [ ] **Step 1: Write the failing server tests**

Give `postSnapshot` in `snapshots.test.ts` an optional final parameter `method: "POST" | "PUT" = "POST"`. Add:

- `"stores an uploaded copy sent with PUT"`: same assertions as the existing successful `POST` test.
- `"refuses PUT without the write token"`: with `RACKULA_API_WRITE_TOKEN: TEST_TOKEN` and no header, expect `401`. With `Authorization: Bearer wrong-token`, expect `403`.

Run: `(cd api && bun test src/snapshots.test.ts)` Expected: the first FAILS with `404`. The second already passes, because the token check runs before routing.

- [ ] **Step 2: Register the existing handler for both methods in `layouts.ts`**

- [ ] **Step 3: Change the client**

Update the `uploadSnapshot` test that checks the request method to expect `"PUT"`, or add one if none does. Run it and see it fail. Then change the method in `uploadSnapshot`. A server that does not have the route returns 404, which `uploadSnapshot` already treats as "not stored", so the local copy is kept.

- [ ] **Step 4: Run the tests**

Run: `(cd api && bun test src/snapshots.test.ts && bun run test:workers)`, then `npx vitest related --run src/lib/storage/api.ts` Expected: PASS.

- [ ] **Step 5: Commit** as `fix: send snapshot uploads with PUT so the proxy adds the write token`

- [ ] **Step 6: Run the full checks and open PR 2**

Run: `npm run lint && npm run check && npm run test:run && (cd api && bun test && bun run test:workers && bun run typecheck)` Expected: all pass.

---

## Done when

- Both PRs are merged with CodeRabbit and CodeAnt clear.
- They are in a release before any PR from step 3 of the spec's rollout merges.
- The release notes say that anyone running their own reverse proxy in front of Rackula should allow request bodies of 5MB.

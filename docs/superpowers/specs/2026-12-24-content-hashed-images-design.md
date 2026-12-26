# Content-hashed images for server mode

Issue: #3765. Resolves #3730 and #3747. Replaces the approach in PR #3743.

Status: approved by the maintainer on 2026-12-24. A builder check against the code has been done and its findings are folded in.

The maintainer decided where the image list lives, that mismatched versions refuse to save, and the behaviour in Goals. Everything else is the author's proposal.

## Intent

A saved layout and its images always match. Nobody running Rackula with a server loses a picture or sees the wrong one because a save failed, two tabs were open, or a snapshot was restored.

Today a layout is one file and each image is another, stored at a path that is overwritten in place (`{layout}/assets/{device}/{face}.{ext}`). The two are written separately, so every save order has a window where they disagree. On main, `reconcileServerAssets` (`src/lib/storage/api.ts`) deletes each image and uploads it again on every save, so a failed upload loses the only copy. PR #3743 tried uploading before the layout, then after it. Each review round found another race with the same cause.

## Goals

- A failed or refused save never changes the images shown by the last saved layout.
- A layout, its image list and its snapshots are self-consistent. A snapshot restores with the images it was saved with.
- Unchanged images are not uploaded again.
- Layout edits still save when an image upload fails.
- Existing layouts open unchanged and convert on their next save.

## Non-goals

- Changing browser storage mode, file downloads or archives. They keep embedding full images.
- Sharing image storage between layouts.
- Keeping the bytes of a new image across a page reload when it has never reached the server. The local working copy holds no image bytes today and will not after this change. The user is told the image was not saved (see "Working copy").
- Merging concurrent edits. The last save still wins, and the server still snapshots the copy it replaced.
- Supporting mismatched app and server versions beyond refusing safely.

## Anti-goals

- Any path that overwrites or deletes an image that a saved layout or retained snapshot names.
- An image that disappears without a message.
- A save that can never succeed. Every refusal must have a way forward.

## Approaches considered

Where the image list lives:

- In the layout file (chosen by the maintainer). The list commits with the layout as one object on both storage backends, and each snapshot carries its own list. It changes the stored format, so older apps need a guard.
- In a separate file beside the layout. No format change, but two files can disagree on R2, which replaces one object at a time, and snapshots would need their own copy of the list.

What happens when app and server versions differ:

- Refuse the save (chosen by the maintainer). Visible and recoverable, and lets the old write paths be removed.
- Translate between formats. Mismatched versions keep working, but the old upload, delete and listing paths stay, and those are where the races are.

## Stored format

Server-mode layout files gain a top-level marker and use fingerprints in the existing `images` section:

```yaml
image_refs: true
images:
  server-1u:
    front: sha256:9f2c... # 64 lowercase hex characters, sometimes with a -N suffix
```

- A layout with `image_refs: true` is called converted. Its `images` section is the complete list, and it never falls back to old image files, even when the list is empty.
- Conversion is one way. A converted layout is never saved without the marker again.
- Keys are the existing image store keys: a device-type slug, or a placement key. A save lists only keys that belong to a type or placed device in the layout.
- A face may still hold an embedded data URL, but only when it was already embedded in the stored file and has not been uploaded yet. It stays embedded until its upload succeeds, so a failed upload never drops it.
- Only the server-mode save, the snapshot upload and the local working copy carry the marker and fingerprints. File downloads, archives, share links and the YAML panel never contain them. The layout schema passes unknown keys through and `appendUnknownSections` writes them back out, so the marker must be removed at every parse entry point in `yaml.ts` and held separately from the layout.
- When a fingerprint is read outside a server load (someone opens the raw server file), it is reported as an image that could not be read, and the rest of the layout loads.

Image bytes are stored once per layout and never modified:

- Filesystem: `{layout folder}/images/{hash}.{ext}`
- R2: `layouts/{uuid}/images/{hash}` or `{hash}-{n}` (see "Cleanup"), with the content type in the object's HTTP metadata

`deleteLayout` already removes the whole layout subtree on both backends, so it covers the new location.

## Server API

The new image routes sit under `/assets` and write with `PUT` for two reasons found in the code: `/layouts/*` has a 1MB body limit while `/assets/*` has 5MB (`api/src/app.ts`), and the bundled nginx adds the write token only to `PUT` and `DELETE` (`deploy/nginx.conf.template`).

nginx has no `client_max_body_size`, so its 1MB default rejects larger images before they reach the API. The bundled nginx configs must allow 5MB on the asset routes.

### Upload an image

`PUT /assets/:layoutId/images` with the image bytes. Returns `{ "ref": "sha256:..." }`.

- The server computes the hash. The browser cannot be relied on to: `crypto.subtle` is missing on plain `http://` origins, which is how many self-hosters reach Rackula on a LAN.
- The existing checks apply: type allowlist, 5MB cap, magic-byte sniff (`validateAssetBytes`).
- Uploading bytes the server already has succeeds, returns the same reference, and refreshes the stored time that cleanup uses.
- The filesystem driver writes to a temporary file and renames it.
- Returns 404 when the layout does not exist.

### Read an image

`GET /assets/:layoutId/images/:hash`. Returns the bytes with `Cache-Control: private, no-cache` and the hash as the `ETag`. The browser checks with the server before reusing its copy, so an image is not sent again, and someone who has logged out cannot read it from the cache. The hash must be exactly 64 lowercase hex characters, with an optional `-` and number. The route must be registered so that the existing `/:layoutId/:deviceSlug/:face` route does not capture it.

### Import old images

`PUT /assets/:layoutId/import`. Copies every old image file of the layout into the new store and returns `{ "images": [{ "deviceSlug", "face", "ref" }] }`.

- It does not change the layout or the old files, and can be repeated safely.
- It succeeds completely or fails. If any old file cannot be read, it returns an error and the client does not convert.
- It takes the content type from the stored extension, which was set from the sniffed bytes at upload.
- It includes an image that an old tab has just deleted and not yet uploaded again, as long as the layout still refers to it: the placed device still has that `front_image` or `rear_image`, or the device type is still in the layout. Removing an image from a placed device clears that field, so a removed image is not brought back. Tabs from before step 1 of the rollout delete each image before uploading it. From step 2, the old `DELETE` route sets the file aside instead of removing it, and the old listing and read routes ignore it. A file set aside is removed with the other old image files.

Doing this on the server means conversion does not depend on the browser downloading and re-uploading each image, does not use up the write rate limit (30 per minute by default), and cannot run with images still loading.

### Save a layout

`PUT /layouts/:uuid` keeps its current behaviour and adds, in this order:

1. Version guard. When the stored layout is converted:
   - A request without the `X-Rackula-Image-Refs: 1` header gets 426 with a message to reload the app.
   - A request with the header but no marker in the body gets 409. The client then imports and saves with the marker.
2. Missing image check. Every fingerprint in the request must exist in this layout's image store. Otherwise respond 422 with the missing fingerprints.
3. Limit check. The number of faces in the list must not exceed `RACKULA_MAX_ASSETS_PER_LAYOUT` (default 50, 0 means unlimited) unless it is no higher than what is stored now: the stored list for a converted layout, or the old image files for one that is not. Otherwise respond 507. The exception lets a layout that is over a lowered limit still save and convert.
4. The layout write, as today: snapshot on divergence, then replace.

Nothing is written when steps 1 to 3 refuse.

A request that has the new header but no `X-Rackula-Updated-At` over an existing layout counts as diverged, so the stored copy is snapshotted. This fixes a bug that exists today: restoring a snapshot clears the base so that the current version will be snapshotted (`restoreFromSnapshot` in `load-pipeline.ts`), but the server treats a missing base as not diverged, so the current version is overwritten with no backup. Requests without the new header keep the existing tested behaviour.

### Upload a losing copy as a snapshot

`/layouts/:uuid/snapshots` accepts the marker and fingerprints, including ones the server no longer has. Restoring such a snapshot warns about those images.

The client sends this upload with `PUT`. Today it uses `POST`, which nginx does not add the write token to, so it fails when a token is set. Adding the token to `POST` in nginx would be unsafe: the API skips its cross-site check for requests that carry the token, and another site can send a simple `POST` without a preflight. `POST` stays for older clients.

### Locking and crash safety

Filesystem:

- Image upload, import, snapshot upload, layout delete, layout save and cleanup all take the per-layout lock. The folder name contains the layout name, so an upload outside the lock could recreate a folder that a save has just renamed, leaving two folders for one layout.
- The layout file is written to a temporary file and renamed. When the layout name changes, the old file is removed only after the new one is in place. Today it is removed first, so a crash can leave no layout. A crash between those two steps leaves both files, so the reader takes the one with the newest modified time, and the next save removes the other. The save already guarantees that a new file is newer than the one it replaces.

R2:

- Each attempt of the existing conditional-write loop re-runs steps 1 to 3 against the object it read.
- No check is needed after the write. Cleanup forces a save in progress to check again (see "Cleanup").

### Old image routes

- `GET /assets/...` stays, read-only, for old snapshots and for apps that have not updated.
- `PUT` and `DELETE` on the old per-face route return 410 for a converted layout once the app uses the new format, and for every layout after the last step of the rollout.

An old app saving an unconverted layout after that last step still saves its layout edits. Its image writes are refused, so it reports a failed save and no image is lost.

### Advertising support

`GET /version` gains `"imageRefs": true`. The new header is added to the CORS allow list.

## Client behaviour

### References in memory

An image in the image store gains an optional saved reference: the fingerprint and the layout id it belongs to.

- Loading from the server sets references before any image download starts.
- A successful upload sets it.
- Replacing an image creates one with no reference, which remembers the reference it replaced. That remembered reference belongs to the replaced image, not to the slug. A type that is deleted and re-created starts with none, so it cannot pick up the old type's image.
- A reference for a different layout id is ignored, so duplicating a layout or moving one to the server uploads its images again.
- When an image fails to download, the client keeps the reference without bytes. The next save repeats the reference, so a failed read never removes an image from the list.
- Removing an image, device or type removes its reference, and undo restores the image with its reference. Undo does not do this today for removing or replacing a placed device's image (`clearOverride` in `EditPanelImage.svelte`), or for undoing the addition of a type. Both must be fixed, because the list is now authoritative.

### Saving

1. Upload each image that has no reference for this layout.
2. Build the list. An uploaded image uses its new reference. One whose upload failed uses the reference it replaced, stays embedded if it was embedded in the stored file, or is otherwise left out.
3. Save the layout with the list, and adopt the returned `updatedAt` as the base straight away, whatever happens next. Otherwise a retry looks diverged and uses up a snapshot.
4. If any upload failed, report it, naming the devices, and leave the layout marked unsaved.

Special cases:

- New layout. The server has nowhere to put images yet, so uploads return 404. Save the layout without those images, upload, then save again with the full list. The layout counts as saved only after the second save.
- 422. Upload again if the bytes are in memory. If they are not, the picture is gone from the server: drop it from the list and warn, naming the device.
- 507. Show the message about the image limit. Save the layout edits with the last saved list, leaving out devices and types that are no longer in the layout, and stay unsaved.
- 409. Import, then save with the marker.
- 426. Show a persistent message to reload the app.

An upload that sets a reference is not an edit and must not mark the layout as changed.

### Retrying

Autosave today runs only when the layout, the images or the server's availability changes, so a failed image upload would never be retried by itself.

- While the layout is unsaved because of an image, retry after 30 seconds, doubling to at most 5 minutes. Honour `Retry-After` on 429.
- These failures do not count towards the three-failure limit that turns saving off, because the layout itself is saving.
- An image the server will never accept (400 or 413) is not retried. Show a persistent message naming the device until the image is replaced or removed. The rest of the layout counts as saved.

### Working copy

The working copy in local storage (`SessionData` in `working-copy.ts`) stores the marker, the references, and the devices and faces whose new image has not been uploaded. A losing copy sent to the server as a snapshot carries the marker and references too.

- After a reload it asks for the images it was using, not whatever is newest on the server.
- If a new image had not been uploaded, warn that it was not saved, naming the device, and show the image it replaced.
- A working copy written by an older app has no references. If the server's layout is converted, take the server's reference for each device and face the working copy still has. Its layout edits are kept. The old app never had a way to save image changes past the 426, so none are lost here that were not already lost.

### Old server

Before saving a layout that has custom images, the client checks `imageRefs` from `/version`. If it is absent, the client does not save that layout and shows a persistent message to update the API image. It checks again on the retry schedule above, so updating the server clears the message without a reload. Layouts with no custom images save as normal, without the marker.

### Loading and conversion

- Converted layout: put the references in the store, then fetch each image.
- Unconverted layout: call the import route, put the returned references in the store, then fetch each image. Embedded images in the file load as today and upload on the next save. An old image file wins over an embedded copy of the same face, as today.
- Saving waits until the references are known. The layout itself opens without waiting.
- The first save after a successful import writes the marker and the full list. That is the conversion.
- If the import fails, the layout stays unconverted. Its layout edits save without the marker, old image files and embedded images are left alone, new images stay unsaved, and the import is retried on the retry schedule with a warning shown.
- Converted snapshot: fetch its fingerprints from the same layout. Saving the restored copy repeats those references without uploading.
- Unconverted snapshot: call the import route to get references for the layout's old image files, which stopped changing at conversion. Warn about any image that is missing, and save with the marker.

A failed download warns, naming the device, using the existing messages in `load-pipeline.ts`.

Export All downloads each layout's images the same way. If any cannot be read, it replaces the success message with a persistent warning giving the count.

## Cleanup

Runs on the server after a successful save when the image list changed, a snapshot was pruned, or an unused image is due for deletion. It never fails the save; errors are logged.

An image is unused when no retained version names it: the current layout, any of the 5 snapshots, or the pre-carrier backup. The server records when it first saw an image unused, and deletes it once it has been unused for 24 hours and was not uploaded again in that time. An image that is named again is taken off the record.

Measuring from when an image became unused, not from when it was uploaded, matters. A version that is being snapshotted by another save, or is open in another tab, keeps its images for a day after they drop out.

If any retained version cannot be read or parsed, cleanup deletes nothing.

Old image files are deleted when the layout is converted and every retained snapshot and backup is too. A layout with a pre-carrier backup from before conversion keeps its old files indefinitely.

To bound storage, a layout keeps at most `RACKULA_MAX_ASSETS_PER_LAYOUT` unused images. Past that, the oldest unused ones do not wait the 24 hours: the filesystem deletes them at once, and R2 marks them for deletion at once and deletes them at least an hour later, as below. A layout on R2 can therefore be over the cap for a while. The cap never refuses an upload, so it cannot block a save. It does not apply when the limit is 0.

The filesystem driver runs cleanup inside the layout lock, so no save can overlap it.

R2 has no lock and no conditional delete. There, cleanup makes every save in progress check its images again before it can finish:

1. Mark the image for deletion in the unused-image record, using a conditional write. This happens after 24 hours unused, or as soon as the layout is over the cap. From then on its reference counts as missing: a save that names it gets 422. Uploading the same bytes again stores a new copy under a new reference, `sha256:<hash>-2`, then `-3` and so on, created only if that key is free.
2. Rewrite the layout file with the same layout and the same `updatedAt`, changing only a comment on its last line, on the condition that it has not changed since it was read. Any save that checked its images before step 1 now fails its own conditional write, reads the layout again and repeats the check. If step 2 fails because a save got in first, go back and look at the new layout.
3. At least an hour later, read every retained version again. If one names the image, remove the mark. Otherwise delete the image.

After step 2, no layout can come to name the marked image, however long a save or the delete takes. The comment is what makes this work: an R2 object's `etag` follows its content, so changing only the metadata would not stop a save in progress.

The hour covers snapshots, which are not written conditionally. A save in progress can still store the version it replaced as a snapshot, and that version may name the image. If that takes more than an hour, restoring the snapshot warns that the image is missing. A snapshot upload that names a marked image is stored, and restoring it warns in the same way.

## How the open findings are covered

| Finding on #3743 | Covered by |
| --- | --- |
| Restored snapshot overwrites a newer image | Images are never overwritten, and a restored snapshot repeats its own references |
| Working copy drops a pending replacement at startup | The working copy stores its own references |
| Image upload failure blocks layout edits | The layout saves with the last saved reference |
| Missing revision skips cleanup | Cleanup is on the server and does not depend on the response |
| Bundled images clear the removed-type marker | There are no removed-type markers; only listed images are shown |
| New image over the 1MB limit exists only in memory | Images are not in the layout file |
| Slug reuse after a reload (#3747) | A new type has no entry in the list and no remembered reference |

## Rollout

Each step is its own PR and leaves main releasable, since every push to main deploys the dev environment.

1. Fix the data loss that exists today, in small independent changes (plan: `docs/plans/2026-12-24-content-hashed-images-step-1.md`):
   - `reconcileServerAssets` uploads over the existing image without deleting it first. The quota check already allows a replacement at the limit.
   - Restoring a snapshot backs up the current version, by sending a base that cannot match.
   - The client adopts the saved version as its base even when an image upload then fails. Today each retry looks like a conflict and can use up a snapshot.
   - The bundled nginx allows 5MB images, and snapshot uploads use `PUT`.
2. Server storage. The new routes, save checks, locking, cleanup and `imageRefs`, on both drivers. Nothing uses them yet, and the version guard has no effect until a layout is converted.
3. App. References, saving, retrying, working copy, import, snapshot restore, export and the mismatch messages. The old image write routes return 410 for converted layouts.
4. Remove the old writes. The old image write routes return 410 for every layout, and the client code for them is deleted.

Step 1 must be in a release before step 3 ships, so that few tabs still delete images before uploading them. The import route covers the ones that do.

Release notes for step 3 must say:

- Update the frontend and API images together. A release moves the `persist` and `latest` tags in the same job, so pulling both is enough.
- Reload open tabs after updating. An older tab shows only "Save failed", because its message cannot be changed.
- Back up the data directory first. Going back to an earlier release after a layout has converted is not supported: the earlier app reports the images as unreadable, and its next save drops them from the list.

PR #3743 is closed when step 3 merges. Its Export All warnings and per-face missing counts can be reused in step 3.

## Tests

Shared storage contract (`api/src/storage/storage-contract.ts`), run on both drivers:

- Uploading the same bytes twice stores one image and returns the same reference.
- A save naming a missing image is refused and the stored layout is unchanged.
- A save without the header, or without the marker, over a converted layout is refused and the stored layout is unchanged.
- A save with the new header and no base snapshots the stored copy.
- Import returns every old image, changes nothing else, and fails as a whole if one file cannot be read.
- Import returns an image that an old tab has deleted but not uploaded again, and not one the user removed, whether the device stayed or left.
- An over-limit layout can convert and save, but cannot add an image.
- Cleanup keeps images named by the current layout, a snapshot or the backup, and images unused for less than 24 hours.
- Cleanup deletes nothing when a retained version cannot be parsed.
- R2 only: a save that checked its images before one was marked checks again and is refused, and uploading the same bytes after the mark returns a different reference.
- R2 only: an image that a retained version still names after it was marked is not deleted.
- R2 only: the cleanup rewrite keeps `updatedAt`, so the next save is not treated as a conflict.
- Two saves changing the same image leave a layout that names the winner's image, and a snapshot that names the loser's.
- Filesystem only: an upload during a rename leaves one folder, and a crash between writing the new file and removing the old one loads the new version.

Client:

- An unchanged image is not uploaded on a second save.
- A failed upload saves the layout edits with the previous image, stays unsaved, and retries without another edit.
- A failed upload for a re-created type does not use the old type's image.
- A new layout with images ends saved with all of them listed.
- A reference whose download failed, or has not finished, is still in the next save.
- A 422 uploads again when bytes are in memory, and drops and warns when they are not.
- An old server blocks saving a layout with images, and does not block one without.
- Duplicating a layout uploads its images to the new one.
- Undo restores an image after removing it, replacing it, or deleting its device or type.
- A deleted and re-created type has no image, including after a reload.
- A reloaded working copy shows the images it was using, and warns about a new image that was never uploaded.
- A working copy from an older app keeps its edits and the server's images.
- A failed import leaves the layout unconverted with all its images.
- Removing every image from a converted layout does not bring old ones back.
- Downloads, archives, share links and the YAML panel contain no marker or fingerprint.

Upgrade corpus: a converted layout and an unconverted server layout. The corpus guard requires a new fixture when `src/lib/schemas` or `src/lib/utils/yaml.ts` changes.

## Left to the builder

- Names of driver methods, store fields and modules.
- Exact wording of messages, following the project's writing style.
- Where the unused-image record is stored, and whether R2 snapshots cache their fingerprints in object metadata to save reads.
- Whether image uploads run in parallel, and how many at once.
- How Git storage (PR #3710, open) treats images. It must write embedded images or none, never fingerprints, because a fingerprint means nothing outside the server that holds the image.

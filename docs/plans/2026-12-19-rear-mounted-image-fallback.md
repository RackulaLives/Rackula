# Rear-mounted Half-depth Image Fallback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One shared image resolver so the canvas and the export pick the same image, and rear-mounted half-depth placements fall back to their other face so old workaround Rear Images stay visible.

**Architecture:** A pure module `src/lib/utils/placement-image.ts` decides the ordered faces to try and resolves an image from placement and device-type candidates. `RackDevice.svelte` (device and container children) and `src/lib/utils/export/svg.ts` both call it instead of their own lookups.

**Tech Stack:** TypeScript strict, Svelte 5 runes, Vitest, @testing-library/svelte.

**Spec:** `docs/superpowers/specs/2026-12-19-rear-mounted-image-fallback-design.md`

## Global Constraints

- No change to saved data, the schema, or edit panel labels.
- Placement image beats device-type image at every step (user's photo wins).
- A placement ref that is set but not loaded yields the loading placeholder on the canvas, at the step where the ref is found.
- Non-flipped placements (full-depth, or not mounted on rear) behave exactly as today: placement for the view face, then device-type for the view face.
- Test rules from CLAUDE.md: no `querySelector`, no `toHaveClass`, no `toHaveLength(literal)`, no hardcoded colours. Use factories from `src/tests/factories.ts`.
- Commit format `type: description` with the session's Co-Authored-By trailer. No em dashes in comments or copy.

## Review Focus

- Half-depth device with stored face `both`: not flipped, view face only. (Task 1 test.)
- `is_full_depth` undefined: treated as full depth, not flipped. (Task 1 test.)
- Full-depth device stored with face `rear`: rear view keeps its rear image. (Task 3 test.)
- Placement ref set for the image face but not loaded: placeholder, not a fallback to the other face's photo. (Task 1 test.)
- Export with `exportView: "both"`: the rear half also uses the flipped face. (Task 2 test.)

---

### Task 1: Placement image resolver

**Files:**

- Create: `src/lib/utils/placement-image.ts`
- Test: `src/tests/placement-image.test.ts`

**Interfaces:**

- Produces:
  - `type ImageFace = "front" | "rear"`
  - `imageFaceOrder(view: ImageFace, mountedFace: DeviceFace | undefined, isFullDepth: boolean | undefined): ImageFace[]`: flipped (`isFullDepth === false && mountedFace === "rear"`) returns `[opposite(view), view]`, otherwise `[view]`.
  - `interface ImageCandidates { placement: Partial<Record<ImageFace, string>>; placementRefs?: Partial<Record<ImageFace, boolean>>; deviceType: Partial<Record<ImageFace, string>> }` (values are URLs; missing means absent)
  - `type ResolvedImage = { kind: "image"; url: string; face: ImageFace } | { kind: "loading"; face: ImageFace } | { kind: "none"; face: ImageFace }` (`none` carries `faces[0]`)
  - `resolvePlacementImage(faces: ImageFace[], c: ImageCandidates): ResolvedImage`

Algorithm: for each face in order, placement URL wins, else a set placement ref returns `loading` for that face. Then for each face in order, device-type URL wins. Else `none`.

- [ ] **Step 1: Write the failing tests**

```ts
describe("imageFaceOrder", () => {
  it("flips a rear-mounted half-depth device", () => {
    expect(imageFaceOrder("rear", "rear", false)).toEqual(["front", "rear"]);
    expect(imageFaceOrder("front", "rear", false)).toEqual(["rear", "front"]);
  });
  it("does not flip full-depth, undefined depth, front or both", () => {
    expect(imageFaceOrder("rear", "rear", true)).toEqual(["rear"]);
    expect(imageFaceOrder("rear", "rear", undefined)).toEqual(["rear"]);
    expect(imageFaceOrder("rear", "front", false)).toEqual(["rear"]);
    expect(imageFaceOrder("rear", "both", false)).toEqual(["rear"]);
  });
});

describe("resolvePlacementImage", () => {
  const flipped = ["front", "rear"] as const;
  it("prefers the placement image for the first face", () => {
    expect(
      resolvePlacementImage([...flipped], {
        placement: { front: "pf", rear: "pr" },
        deviceType: { front: "tf" },
      }),
    ).toEqual({ kind: "image", url: "pf", face: "front" });
  });
  it("keeps a workaround placement rear image over a device-type front image", () => {
    expect(
      resolvePlacementImage([...flipped], {
        placement: { rear: "pr" },
        deviceType: { front: "tf" },
      }),
    ).toEqual({ kind: "image", url: "pr", face: "rear" });
  });
  it("shows loading when the first face's ref is set but not loaded", () => {
    expect(
      resolvePlacementImage([...flipped], {
        placement: { rear: "pr" },
        placementRefs: { front: true, rear: true },
        deviceType: {},
      }),
    ).toEqual({ kind: "loading", face: "front" });
  });
  it("falls back to device-type images in face order", () => {
    expect(
      resolvePlacementImage([...flipped], {
        placement: {},
        deviceType: { rear: "tr" },
      }),
    ).toEqual({ kind: "image", url: "tr", face: "rear" });
  });
  it("only tries the given faces", () => {
    expect(
      resolvePlacementImage(["rear"], {
        placement: { front: "pf" },
        deviceType: { front: "tf" },
      }),
    ).toEqual({ kind: "none", face: "rear" });
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run src/tests/placement-image.test.ts` Expected: FAIL, module not found.

- [ ] **Step 3: Implement `src/lib/utils/placement-image.ts`** per the Interfaces block. Import `DeviceFace` from `$lib/types`.

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run src/tests/placement-image.test.ts` Expected: PASS.

- [ ] **Step 5: Commit** `feat: add shared placement image resolver`

### Task 2: Export uses the resolver

**Files:**

- Modify: `src/lib/utils/export/svg.ts` (image lookup around line 983)
- Test: `src/tests/export-placement-images.test.ts` (add a `describe("rear-mounted half-depth (#3563)")` block, reuse `baseOptions` and `imageHrefs`)

**Interfaces:**

- Consumes: `imageFaceOrder`, `resolvePlacementImage` from Task 1.

- [ ] **Step 1: Write the failing tests**, each with a half-depth device type (`is_full_depth: false`) placed `face: "rear"`:
  - `"rear view exports the front image of a rear-mounted half-depth device"`: slug images front `data:...SLUGFRONT` only; `exportView: "rear"`; `expect(imageHrefs(svg)).toContain("data:image/png;base64,SLUGFRONT")`.
  - `"keeps a workaround placement rear image"`: placement `rear` `data:...PLACEMENTREAR`, slug front `data:...SLUGFRONT`; `exportView: "rear"`; hrefs contain `PLACEMENTREAR` and not `SLUGFRONT`.
  - `"both view uses the flipped face for the rear half"`: slug front only; `exportView: "both"`; hrefs contain `SLUGFRONT`.

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run src/tests/export-placement-images.test.ts` Expected: the new tests FAIL, existing ones PASS.

- [ ] **Step 3: Replace the face/lookup block** with `resolvePlacementImage(imageFaceOrder(face, placedDevice.face, device.is_full_depth), { placement, deviceType })`, building each candidate map from `placementImages`/`slugImages` as `url ?? dataUrl` per face. No `placementRefs` (export has no loading state). Render when `kind === "image"`. Update the "mirrors RackDevice.svelte" comment to name the shared helper.

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run src/tests/export-placement-images.test.ts src/tests/export-face-filter.test.ts src/tests/export-inline-images.test.ts` Expected: PASS.

- [ ] **Step 5: Commit** `fix: export rear-mounted half-depth images like the canvas`

### Task 3: Canvas uses the resolver

**Files:**

- Modify: `src/lib/components/RackDevice.svelte` (`imageFace`, `placementImageUrl`, `hasImageRefForFace`, `deviceImageUrl`, `showImagePlaceholder`, `imageAccessibleName`, the aria `imageState`, `getChildImageUrl`)
- Test: `src/tests/rear-mounted-half-depth-image.test.ts`

**Interfaces:**

- Consumes: `imageFaceOrder`, `resolvePlacementImage`, `ResolvedImage` from Task 1.

- [ ] **Step 1: Write the failing tests** in the existing file:
  - `"rear-mounted, rear view keeps a workaround placement rear image"`: device type with front image `FRONT_URL`; placement `rear_image` ref set and placement rear image in the image store under `placementKey(<layout id the store uses>, device id)`; rear view; `device-image` href is the placement rear URL. Seed the layout id from the layout store's `layout.metadata.id` (set one if the default has none).
  - `"full-depth device mounted rear still shows its rear image"`: full-depth device type with front and rear images, stored `face: "rear"`, rear view, href is the rear URL.

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run src/tests/rear-mounted-half-depth-image.test.ts` Expected: the workaround test FAILS (href is `FRONT_URL`); the full-depth one passes already and stays as a guard.

- [ ] **Step 3: Rework the derivations** around one `$derived` `resolved: ResolvedImage` from `resolvePlacementImage(imageFaceOrder(currentFace, mountedFace, device.is_full_depth), { placement, placementRefs: { front: !!frontImageRef, rear: !!rearImageRef }, deviceType })`, only when `isImageMode`. Then `deviceImageUrl = resolved.kind === "image" ? resolved.url : null`, `showImagePlaceholder = resolved.kind === "loading"`, and the accessible name and aria text use `resolved.face`. Keep `isRearTreatment` on `currentFace`. `getChildImageUrl` builds the same candidates from the child's placement key, `child.front_image`/`child.rear_image` and `childType.slug`, using the container's face order. Delete the derivations this replaces.

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run src/tests/rear-mounted-half-depth-image.test.ts src/tests/image-failure-labels.test.ts` Then: `npm run test:run` and `npm run lint` Expected: all PASS.

- [ ] **Step 5: Commit** `fix: rear-mounted half-depth devices fall back to their other face image`

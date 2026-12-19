# Rear-mounted half-depth image fallback and export parity

Follow-up to #3711 (issue #3563).

## Intent

#3711 made the rear view show the front image of a half-depth device mounted on the rear face, because that device faces the back of the rack. Two gaps remain before it ships:

1. The SVG/PNG/PDF export still picks the image face from the view alone, so exports disagree with the canvas.
2. Before #3711, uploading a Rear Image was the only way to get a picture on such a device. Layouts saved with that workaround would lose the visible image after upgrade.

#3711 is not yet in a release (latest is v26.11.1), so no live user has seen the new behaviour.

## Goals

- Canvas and export pick the same image for every placement and view.
- A rear-mounted half-depth placement whose only custom image is a Rear Image keeps showing it in the rear view.
- Full-depth devices and front-mounted devices behave exactly as today.

## Non-goals

- No change to saved data, the schema, or the edit panel labels.
- No container-child images in the export (the export does not render them today).

## Approaches

- Render-time fallback (picked): when the face in view has no image, a flipped placement falls back to its other face. No data rewrite, no version gating.
- Migrate on load: swap `front_image`/`rear_image` refs and the stored image entries, gated by app version, with an upgrade-corpus fixture. Rejected: rewrites user data and needs version gating the schema migration path does not have.
- Accept and note in changelog: rejected, users would silently lose their visible image.

## Design

One pure helper module in `src/lib/utils/` used by `RackDevice.svelte` (device and container children) and `src/lib/utils/export/svg.ts`:

- `imageFace(view, mountedFace, isFullDepth)`: the face to look up first. Flips for `is_full_depth === false` and `mountedFace === "rear"`, otherwise the face in view.
- A fallback face: the opposite face, only when flipped.

Lookup order for a flipped placement, first hit wins:

1. placement image for the image face
2. placement image for the fallback face
3. device-type image for the image face
4. device-type image for the fallback face

The user's custom image beats the built-in device-type image (decided). On the canvas, a placement ref that is set but not loaded still yields the loading placeholder instead of falling through, at whichever step the ref is found. Non-flipped placements use steps 1 and 3 only, as today.

The export has no loading state: a static file cannot show a placeholder. When a referenced custom image is missing from the export's images, the export falls through to the next candidate in the same order, as it did before this change (decided: keep the fallback). This is the one intended difference between canvas and export.

## Tests

Test-first: export rear view of a rear-mounted half-depth device uses the front image; a workaround-only placement Rear Image still shows in the rear view; full-depth devices with face `rear` keep their rear image; helper unit tests for the lookup order.

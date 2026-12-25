import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  finalizeLayoutLoad,
  loadFromApi,
  loadFromFile,
  loadWorkingCopyServerImages,
  restoreFromSnapshot,
} from "$lib/storage/load-pipeline";
import { eagerFetchServerImages } from "$lib/storage/server-load-images";
import { getLayoutStore, resetLayoutStore } from "$lib/stores/layout.svelte";
import { getToastStore, resetToastStore } from "$lib/stores/toast.svelte";
import * as persistenceApi from "$lib/storage/api";
import {
  getServerBaseUpdatedAt,
  setServerBaseUpdatedAt,
} from "$lib/storage/server-base";
import * as archive from "$lib/utils/archive";
import * as fileUtils from "$lib/utils/file";
import {
  createTestLayout,
  createTestRack,
  createTestDevice,
  createTestDeviceType,
} from "./factories";
import { placementKey } from "$lib/utils/placement-key";
import { yieldToMain } from "$lib/utils/yield";

const mockImageStore = {
  clearAllImages: vi.fn(),
  setDeviceImage: vi.fn(),
  getDeviceImage: vi.fn(),
  hasImage: vi.fn(),
  loadBundledImages: vi.fn(),
  getRemovedTypeFaces: vi.fn(),
};

// Mock the dependencies
vi.mock("$lib/stores/images.svelte", () => ({
  getImageStore: vi.fn(() => mockImageStore),
  resetImageStore: vi.fn(),
}));

vi.mock("$lib/storage/api", () => ({
  loadSavedLayout: vi.fn(),
  loadSnapshot: vi.fn(),
  PersistenceError: class PersistenceError extends Error {
    statusCode?: number;
    constructor(message: string, statusCode?: number) {
      super(message);
      this.name = "PersistenceError";
      this.statusCode = statusCode;
    }
  },
}));

vi.mock("$lib/storage/server-load-images", () => ({
  eagerFetchServerImages: vi.fn(),
}));

vi.mock("$lib/utils/archive", () => ({
  extractFolderArchive: vi.fn(),
}));

vi.mock("$lib/utils/file", () => ({
  openFilePicker: vi.fn(),
}));

vi.mock("$lib/utils/yield", () => ({
  yieldToMain: vi.fn(),
}));

/** A promise whose resolve and reject are exposed to the test. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fileLoadResult(name: string) {
  return {
    layout: createTestLayout({ name }),
    images: new Map(),
    failedImages: [],
  };
}

describe("load-pipeline", () => {
  const layoutStore = getLayoutStore();
  const toastStore = getToastStore();

  beforeEach(() => {
    vi.resetAllMocks();
    mockImageStore.getRemovedTypeFaces.mockReturnValue(new Set());
    resetLayoutStore();
    resetToastStore();
    vi.mocked(yieldToMain).mockResolvedValue(undefined);
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 0;
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("finalizeLayoutLoad", () => {
    it("loads layout and shows success toast", () => {
      const layout = createTestLayout({ name: "Pipeline Test" });
      finalizeLayoutLoad(layout);

      expect(layoutStore.layout.name).toBe("Pipeline Test");
      expect(toastStore.toasts).toContainEqual(
        expect.objectContaining({
          message: "Layout loaded successfully",
          type: "success",
        }),
      );
    });

    it("restores images when provided", () => {
      const layout = createTestLayout({ name: "Image Test" });
      const mockBlob = new Blob(["test"], { type: "image/png" });
      const images = new Map();
      const imageData = {
        blob: mockBlob,
        dataUrl: "data:test",
        filename: "front.png",
      };
      images.set("test-slug", {
        front: imageData,
      });

      finalizeLayoutLoad(layout, images);

      expect(mockImageStore.clearAllImages).toHaveBeenCalled();
      expect(mockImageStore.setDeviceImage).toHaveBeenCalledWith(
        "test-slug",
        "front",
        imageData,
      );
      expect(mockImageStore.loadBundledImages).toHaveBeenCalled();
    });

    it("suppresses the success toast when successMessage is null", () => {
      const layout = createTestLayout({ name: "Server Reconcile" });
      finalizeLayoutLoad(layout, undefined, 0, { successMessage: null });

      // Layout still loads, but the generic success toast is withheld so the
      // server-reconciliation path can show its own "Loaded ... from server".
      expect(layoutStore.layout.name).toBe("Server Reconcile");
      expect(toastStore.toasts.some((t) => t.type === "success")).toBe(false);
    });

    it("still warns about failed images when successMessage is null", () => {
      const layout = createTestLayout({ name: "Server Partial" });
      finalizeLayoutLoad(layout, undefined, 2, { successMessage: null });

      expect(toastStore.toasts).toContainEqual(
        expect.objectContaining({
          message: "Layout loaded with 2 images that couldn't be read",
          type: "warning",
        }),
      );
      // The warning fires but the generic success toast stays suppressed.
      expect(toastStore.toasts.some((t) => t.type === "success")).toBe(false);
    });

    it("names the device and face in a per-face failure toast when keys are given", () => {
      const layoutId = "11111111-1111-4111-8111-111111111111";
      const deviceId = "22222222-2222-4222-8222-222222222222";
      const rack = createTestRack({
        devices: [
          createTestDevice({
            id: deviceId,
            device_type: "test-device",
            name: "Synology NAS",
            front_image: "front.png",
          }),
        ],
      });
      const layout = createTestLayout({
        name: "Named Failure",
        metadata: { id: layoutId },
        device_types: [createTestDeviceType({ slug: "test-device" })],
        racks: [rack],
      });

      finalizeLayoutLoad(layout, undefined, 1, {
        failedKeys: [placementKey(layoutId, deviceId)],
      });

      // The named per-face toast replaces the generic count toast.
      expect(toastStore.toasts).toContainEqual(
        expect.objectContaining({
          message: 'Front image for "Synology NAS" failed to load',
          type: "warning",
        }),
      );
      expect(
        toastStore.toasts.some((t) =>
          t.message.includes("that couldn't be read"),
        ),
      ).toBe(false);
      // A partial failure is not a failed save: no success toast either.
      expect(toastStore.toasts.some((t) => t.type === "success")).toBe(false);
    });

    it("falls back to the generic count toast when no keys resolve to a device", () => {
      const layout = createTestLayout({ name: "Orphan Keys" });

      finalizeLayoutLoad(layout, undefined, 1, {
        // A placement key whose device is not in the layout resolves to nothing.
        failedKeys: [
          placementKey(
            "11111111-1111-4111-8111-111111111111",
            "99999999-9999-4999-8999-999999999999",
          ),
        ],
      });

      expect(toastStore.toasts).toContainEqual(
        expect.objectContaining({
          message: "Layout loaded with 1 image that couldn't be read",
          type: "warning",
        }),
      );
    });
  });

  // #3412: a server-mode reload restores the working copy from localStorage,
  // which holds no images, so its custom faces come from the asset API.
  describe("loadWorkingCopyServerImages", () => {
    const layoutId = "11111111-1111-4111-8111-111111111111";
    const deviceId = "22222222-2222-4222-8222-222222222222";

    function layoutWithImage() {
      return createTestLayout({
        metadata: { id: layoutId },
        device_types: [createTestDeviceType({ slug: "test-device" })],
        racks: [
          createTestRack({
            devices: [
              createTestDevice({
                id: deviceId,
                device_type: "test-device",
                name: "Synology NAS",
                front_image: "front.png",
              }),
            ],
          }),
        ],
      });
    }

    // Holds the fetch open so a test can change state while it is in flight.
    function deferFetch() {
      let resolve!: (
        value: Awaited<ReturnType<typeof eagerFetchServerImages>>,
      ) => void;
      vi.mocked(eagerFetchServerImages).mockReturnValue(
        new Promise((r) => {
          resolve = r;
        }),
      );
      return resolve;
    }

    it("puts the fetched faces into the image store", async () => {
      const key = placementKey(layoutId, deviceId);
      const front = { dataUrl: "data:image/png;base64,AA==", filename: "f" };
      vi.mocked(eagerFetchServerImages).mockResolvedValue({
        images: new Map([[key, { front }]]),
        failedImagesCount: 0,
        failedKeys: [],
      });
      const layout = layoutWithImage();
      layoutStore.loadLayout(layout);

      await loadWorkingCopyServerImages(layout);

      expect(eagerFetchServerImages).toHaveBeenCalledWith(
        layout,
        layoutId,
        expect.any(Map),
      );
      expect(mockImageStore.setDeviceImage).toHaveBeenCalledWith(
        key,
        "front",
        front,
      );
    });

    it("puts fetched custom device-type faces into the image store", async () => {
      const front = { dataUrl: "data:image/png;base64,AA==", filename: "f" };
      vi.mocked(eagerFetchServerImages).mockResolvedValue({
        images: new Map([["test-device", { front }]]),
        failedImagesCount: 0,
        failedKeys: [],
      });
      const layout = layoutWithImage();
      layoutStore.loadLayout(layout);

      await loadWorkingCopyServerImages(layout);

      expect(mockImageStore.setDeviceImage).toHaveBeenCalledWith(
        "test-device",
        "front",
        front,
      );
    });

    it("names the device and face when a face fails to fetch", async () => {
      vi.mocked(eagerFetchServerImages).mockResolvedValue({
        images: new Map(),
        failedImagesCount: 1,
        failedKeys: [placementKey(layoutId, deviceId)],
      });
      const layout = layoutWithImage();
      layoutStore.loadLayout(layout);

      await loadWorkingCopyServerImages(layout);

      expect(toastStore.toasts).toContainEqual(
        expect.objectContaining({
          message: 'Front image for "Synology NAS" failed to load',
          type: "warning",
        }),
      );
    });

    // A failed asset listing counts as a failure but names no key, so the
    // restore falls back to the generic count warning, as a server load does.
    it("warns with the generic count when a failure names no key", async () => {
      vi.mocked(eagerFetchServerImages).mockResolvedValue({
        images: new Map(),
        failedImagesCount: 1,
        failedKeys: [],
      });
      const layout = layoutWithImage();
      layoutStore.loadLayout(layout);

      await loadWorkingCopyServerImages(layout);

      expect(toastStore.toasts).toContainEqual(
        expect.objectContaining({
          message: "Layout loaded with 1 image that couldn't be read",
          type: "warning",
        }),
      );
    });

    it("warns about an unnamed failure alongside a named face failure", async () => {
      vi.mocked(eagerFetchServerImages).mockResolvedValue({
        images: new Map(),
        failedImagesCount: 2,
        failedKeys: [placementKey(layoutId, deviceId)],
      });
      const layout = layoutWithImage();
      layoutStore.loadLayout(layout);

      await loadWorkingCopyServerImages(layout);

      expect(toastStore.toasts).toContainEqual(
        expect.objectContaining({
          message: 'Front image for "Synology NAS" failed to load',
        }),
      );
      expect(toastStore.toasts).toContainEqual(
        expect.objectContaining({
          message: "Layout loaded with 1 image that couldn't be read",
        }),
      );
    });

    // #3730: a type deleted and re-created under the same slug while the fetch
    // was in flight must not pick up the old type's faces.
    it("skips a fetched device-type face whose type was deleted", async () => {
      const front = { dataUrl: "data:image/png;base64,AA==", filename: "f" };
      vi.mocked(eagerFetchServerImages).mockResolvedValue({
        images: new Map([["test-device", { front }]]),
        failedImagesCount: 0,
        failedKeys: [],
      });
      mockImageStore.getRemovedTypeFaces.mockReturnValue(
        new Set(["test-device/front"]),
      );
      const layout = layoutWithImage();
      layoutStore.loadLayout(layout);

      await loadWorkingCopyServerImages(layout);

      expect(mockImageStore.setDeviceImage).not.toHaveBeenCalledWith(
        "test-device",
        "front",
        front,
      );
    });

    it("lets a fetched device-type face replace a bundled image on the same slug", async () => {
      const front = { dataUrl: "data:image/png;base64,AA==", filename: "f" };
      vi.mocked(eagerFetchServerImages).mockResolvedValue({
        images: new Map([["test-device", { front }]]),
        failedImagesCount: 0,
        failedKeys: [],
      });
      mockImageStore.hasImage.mockReturnValue(true);
      mockImageStore.getDeviceImage.mockReturnValue({
        url: "/bundled.png",
        isBundled: true,
      });
      const layout = layoutWithImage();
      layoutStore.loadLayout(layout);

      await loadWorkingCopyServerImages(layout);

      expect(mockImageStore.setDeviceImage).toHaveBeenCalledWith(
        "test-device",
        "front",
        front,
      );
    });

    it("drops the result when another layout was opened during the fetch", async () => {
      const key = placementKey(layoutId, deviceId);
      const front = { dataUrl: "data:image/png;base64,AA==", filename: "f" };
      const resolveFetch = deferFetch();
      const layout = layoutWithImage();
      layoutStore.loadLayout(layout);

      const pending = loadWorkingCopyServerImages(layout);
      layoutStore.loadLayout(
        createTestLayout({
          metadata: { id: "33333333-3333-4333-8333-333333333333" },
        }),
      );
      resolveFetch({
        images: new Map([[key, { front }]]),
        failedImagesCount: 1,
        failedKeys: [key],
      });
      await pending;

      expect(mockImageStore.setDeviceImage).not.toHaveBeenCalled();
      expect(toastStore.toasts).not.toContainEqual(
        expect.objectContaining({ type: "warning" }),
      );
    });

    it("keeps a face the user set while the fetch was in flight", async () => {
      const key = placementKey(layoutId, deviceId);
      const front = { dataUrl: "data:image/png;base64,AA==", filename: "f" };
      const resolveFetch = deferFetch();
      const layout = layoutWithImage();
      layoutStore.loadLayout(layout);

      const pending = loadWorkingCopyServerImages(layout);
      mockImageStore.hasImage.mockReturnValue(true);
      resolveFetch({
        images: new Map([[key, { front }]]),
        failedImagesCount: 0,
        failedKeys: [],
      });
      await pending;

      expect(mockImageStore.setDeviceImage).not.toHaveBeenCalled();
    });

    it("drops the result when the same layout was reloaded during the fetch", async () => {
      const key = placementKey(layoutId, deviceId);
      const front = { dataUrl: "data:image/png;base64,AA==", filename: "f" };
      const resolveFetch = deferFetch();
      const layout = layoutWithImage();
      layoutStore.loadLayout(layout);

      const pending = loadWorkingCopyServerImages(layout);
      // Another version of the same layout (server copy, snapshot) opens.
      finalizeLayoutLoad(layoutWithImage());
      resolveFetch({
        images: new Map([[key, { front }]]),
        failedImagesCount: 1,
        failedKeys: [key],
      });
      await pending;

      expect(mockImageStore.setDeviceImage).not.toHaveBeenCalled();
      expect(toastStore.toasts).not.toContainEqual(
        expect.objectContaining({ type: "warning" }),
      );
    });

    it("does not restore a face the user cleared during the fetch", async () => {
      const key = placementKey(layoutId, deviceId);
      const front = { dataUrl: "data:image/png;base64,AA==", filename: "f" };
      const resolveFetch = deferFetch();
      const layout = layoutWithImage();
      layoutStore.loadLayout(layout);

      const pending = loadWorkingCopyServerImages(layout);
      const rackId = layoutStore.layout.racks[0]!.id;
      layoutStore.updateDevicePlacementImage(rackId, 0, "front", undefined);
      resolveFetch({
        images: new Map([[key, { front }]]),
        failedImagesCount: 0,
        failedKeys: [],
      });
      await pending;

      expect(mockImageStore.setDeviceImage).not.toHaveBeenCalled();
    });

    it("does not reject when the fetch fails", async () => {
      vi.mocked(eagerFetchServerImages).mockRejectedValue(new Error("boom"));
      const layout = layoutWithImage();
      layoutStore.loadLayout(layout);

      await expect(loadWorkingCopyServerImages(layout)).resolves.toBe(
        undefined,
      );
    });

    it("does not fetch for a layout without an id", async () => {
      await loadWorkingCopyServerImages(createTestLayout());

      expect(eagerFetchServerImages).not.toHaveBeenCalled();
    });
  });

  describe("loadFromApi", () => {
    it("fetches from API and finalizes load on success", async () => {
      const layout = createTestLayout({ name: "API Load" });
      vi.mocked(persistenceApi.loadSavedLayout).mockResolvedValue({
        layout,
        images: new Map(),
        failedImagesCount: 0,
      });

      const result = await loadFromApi("uuid-1");

      expect(result).toBe(true);
      expect(persistenceApi.loadSavedLayout).toHaveBeenCalledWith("uuid-1");
      expect(layoutStore.layout.name).toBe("API Load");
    });

    it("shows error toast on API failure", async () => {
      vi.mocked(persistenceApi.loadSavedLayout).mockRejectedValue(
        new persistenceApi.PersistenceError("Not found"),
      );

      const result = await loadFromApi("uuid-1");

      expect(result).toBe(false);
      expect(toastStore.toasts).toContainEqual(
        expect.objectContaining({ message: "Not found", type: "error" }),
      );
    });

    // LoadDialog's open-file replace-guard names what became of the previous
    // layout on the confirmed-replace path instead of a generic toast that
    // implies nothing happened to it (#2987 AC2, fix-round finding 1).
    it("overrides the success toast when successMessage is given", async () => {
      const layout = createTestLayout({ name: "API Load Guarded" });
      vi.mocked(persistenceApi.loadSavedLayout).mockResolvedValue({
        layout,
        images: new Map(),
        failedImagesCount: 0,
      });

      await loadFromApi("uuid-1", {
        successMessage: "Previous layout kept in Layouts",
      });

      expect(toastStore.toasts).toContainEqual(
        expect.objectContaining({
          message: "Previous layout kept in Layouts",
          type: "success",
        }),
      );
      expect(
        toastStore.toasts.some(
          (t) => t.message === "Layout loaded successfully",
        ),
      ).toBe(false);
    });
  });

  describe("restoreFromSnapshot", () => {
    it("loads the snapshot through loadSnapshot and finalizes as the working copy", async () => {
      const layout = createTestLayout({ name: "Restored Snapshot" });
      vi.mocked(persistenceApi.loadSnapshot).mockResolvedValue({
        layout,
        images: new Map(),
        failedImagesCount: 0,
        failedKeys: [],
      });

      const result = await restoreFromSnapshot(
        "uuid-1",
        "restored~20260615-143005.yaml",
      );

      expect(result).toBe(true);
      // Restore must go through the same loadSnapshot parse/validate/adapt path
      // as a normal load, not a bespoke bypass.
      expect(persistenceApi.loadSnapshot).toHaveBeenCalledWith(
        "uuid-1",
        "restored~20260615-143005.yaml",
      );
      expect(layoutStore.layout.name).toBe("Restored Snapshot");
    });

    it("clears the server base so the next save is a fresh write, not an in-place revert", async () => {
      // Seed a non-null base so the assertion cannot pass vacuously: the test
      // must observe restoreFromSnapshot actively clearing it.
      setServerBaseUpdatedAt("2026-06-15T12:00:00.000Z");
      expect(getServerBaseUpdatedAt()).not.toBeNull();

      const layout = createTestLayout({ name: "Restore As New Write" });
      vi.mocked(persistenceApi.loadSnapshot).mockResolvedValue({
        layout,
        images: new Map(),
        failedImagesCount: 0,
        failedKeys: [],
      });

      await restoreFromSnapshot("uuid-1", "x~20260615-143005.yaml");

      expect(getServerBaseUpdatedAt()).toBeNull();
    });

    it("shows an error toast when the snapshot cannot be loaded", async () => {
      vi.mocked(persistenceApi.loadSnapshot).mockRejectedValue(
        new persistenceApi.PersistenceError("Snapshot not found", 404),
      );

      const result = await restoreFromSnapshot(
        "uuid-1",
        "missing~20260615-143005.yaml",
      );

      expect(result).toBe(false);
      expect(toastStore.toasts.some((t) => t.type === "error")).toBe(true);
    });
  });

  describe("loadFromFile", () => {
    it("opens file picker, extracts archive and finalizes load", async () => {
      const layout = createTestLayout({ name: "File Load" });
      const mockFile = new File(["test"], "test.zip", {
        type: "application/zip",
      });

      vi.mocked(fileUtils.openFilePicker).mockResolvedValue(mockFile);
      vi.mocked(archive.extractFolderArchive).mockResolvedValue({
        layout,
        images: new Map(),
        failedImages: [],
      });

      const result = await loadFromFile();

      expect(result).toBe(true);
      expect(fileUtils.openFilePicker).toHaveBeenCalled();
      expect(archive.extractFolderArchive).toHaveBeenCalledWith(mockFile);
      expect(layoutStore.layout.name).toBe("File Load");
    });

    it("shows error toast when extraction fails", async () => {
      const mockFile = new File(["bad"], "bad.zip", {
        type: "application/zip",
      });
      vi.mocked(fileUtils.openFilePicker).mockResolvedValue(mockFile);
      vi.mocked(archive.extractFolderArchive).mockRejectedValue(
        new Error("Invalid archive format"),
      );

      const result = await loadFromFile();

      expect(result).toBe(false);
      expect(toastStore.toasts).toContainEqual(
        expect.objectContaining({
          message: "Invalid archive format",
          type: "error",
        }),
      );
    });

    it("returns false when file picker is cancelled", async () => {
      vi.mocked(fileUtils.openFilePicker).mockResolvedValue(null);

      const result = await loadFromFile();

      expect(result).toBe(false);
      expect(archive.extractFolderArchive).not.toHaveBeenCalled();
    });
  });

  describe("yielding and latest-load-wins (#3368)", () => {
    it("yields after the async stages and hydrates only when the yield resumes", async () => {
      const gate = deferred<void>();
      vi.mocked(yieldToMain).mockReturnValue(gate.promise);
      vi.mocked(archive.extractFolderArchive).mockResolvedValue(
        fileLoadResult("After Yield"),
      );

      const pending = loadFromFile(new File(["x"], "a.yaml"));

      await vi.waitFor(() => expect(yieldToMain).toHaveBeenCalled());
      expect(layoutStore.layout.name).not.toBe("After Yield");

      gate.resolve();
      expect(await pending).toBe(true);
      expect(layoutStore.layout.name).toBe("After Yield");
    });

    it("discards a file load superseded by a newer one", async () => {
      const first = deferred<ReturnType<typeof fileLoadResult>>();
      vi.mocked(archive.extractFolderArchive)
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce(fileLoadResult("Newer"));

      const stale = loadFromFile(new File(["a"], "a.yaml"));
      const latest = loadFromFile(new File(["b"], "b.yaml"));
      expect(await latest).toBe(true);

      first.resolve(fileLoadResult("Stale"));
      expect(await stale).toBe(false);

      expect(layoutStore.layout.name).toBe("Newer");
      expect(toastStore.toasts.filter((t) => t.type === "success").length).toBe(
        1,
      );
    });

    it("does not report an error for a superseded load that fails", async () => {
      const first = deferred<ReturnType<typeof fileLoadResult>>();
      vi.mocked(archive.extractFolderArchive)
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce(fileLoadResult("Newer"));

      const stale = loadFromFile(new File(["a"], "a.yaml"));
      await loadFromFile(new File(["b"], "b.yaml"));

      first.reject(new Error("Invalid archive format"));
      expect(await stale).toBe(false);

      expect(toastStore.toasts.some((t) => t.type === "error")).toBe(false);
      expect(layoutStore.layout.name).toBe("Newer");
    });

    it("does not let a superseded server load set the server base", async () => {
      setServerBaseUpdatedAt(null);
      const serverLoad =
        deferred<Awaited<ReturnType<typeof persistenceApi.loadSavedLayout>>>();
      vi.mocked(persistenceApi.loadSavedLayout).mockReturnValue(
        serverLoad.promise,
      );
      vi.mocked(archive.extractFolderArchive).mockResolvedValue(
        fileLoadResult("From File"),
      );

      const stale = loadFromApi("uuid-1");
      await loadFromFile(new File(["b"], "b.yaml"));

      serverLoad.resolve({
        layout: createTestLayout({ name: "From Server" }),
        images: new Map(),
        failedImagesCount: 0,
        failedKeys: [],
        updatedAt: "2026-09-24T12:00:00.000Z",
      });
      expect(await stale).toBe(false);

      expect(layoutStore.layout.name).toBe("From File");
      expect(getServerBaseUpdatedAt()).toBeNull();
    });
  });
});

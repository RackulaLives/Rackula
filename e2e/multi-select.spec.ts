import { test, expect } from "./helpers/base-test";
import type { Page } from "@playwright/test";
import {
  createTestLayout,
  gotoWithRack,
  PLATFORM_MODIFIER,
  locators,
} from "./helpers";

/**
 * Multi-select (#3735): Ctrl/Cmd+click two devices, drag one of them down 2U,
 * and both move by the same offset; one undo restores both.
 */

const LAYOUT = createTestLayout({
  rackHeight: 12,
  devices: [
    { type: "ms-server", position: 4, face: "front", name: "Alpha" },
    { type: "ms-server", position: 7, face: "front", name: "Beta" },
    { type: "ms-server", position: 10, face: "front", name: "Gamma" },
  ],
  customTypes: [
    { slug: "ms-server", height: 1, colour: "#4A90A4", category: "s" },
  ],
});

function frontDevice(page: Page, name: string) {
  return page.locator(
    `${locators.rackView.frontDevice}[aria-label^="${name},"]`,
  );
}

async function expectAt(page: Page, name: string, u: number): Promise<void> {
  await expect(frontDevice(page, name)).toHaveAttribute(
    "aria-label",
    new RegExp(` at U${u}(,|$)`),
  );
}

test.describe("Multi-select", () => {
  test.beforeEach(async ({ page }) => {
    await gotoWithRack(page, LAYOUT);
  });

  test("drag moves every selected device and one undo restores them", async ({
    page,
  }) => {
    const alpha = frontDevice(page, "Alpha");
    const beta = frontDevice(page, "Beta");

    await alpha.click();
    await beta.click({ modifiers: [PLATFORM_MODIFIER] });
    await expect(alpha).toHaveAttribute("aria-label", /selected/);
    await expect(beta).toHaveAttribute("aria-label", /selected/);

    // Drag Alpha down 2U; one U is one device height for a 1U device.
    const box = await alpha.boundingBox();
    if (!box) throw new Error("Could not read Alpha's position");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + box.height, { steps: 5 });
    await page.mouse.move(x, y + box.height * 2, { steps: 5 });
    await page.mouse.up();

    await expectAt(page, "Alpha", 2);
    await expectAt(page, "Beta", 5);
    await expectAt(page, "Gamma", 10);

    await page.keyboard.press(`${PLATFORM_MODIFIER}+z`);
    await expectAt(page, "Alpha", 4);
    await expectAt(page, "Beta", 7);
  });

  test("Delete removes every selected device", async ({ page }) => {
    await frontDevice(page, "Alpha").click();
    await frontDevice(page, "Gamma").click({ modifiers: [PLATFORM_MODIFIER] });
    await page.keyboard.press("Delete");

    await expect(frontDevice(page, "Alpha")).toHaveCount(0);
    await expect(frontDevice(page, "Gamma")).toHaveCount(0);
    await expect(frontDevice(page, "Beta")).toHaveCount(1);
  });
});

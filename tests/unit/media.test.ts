import { describe, expect, it } from "vitest";
import { encodeTargets, extensionFor, fitWithin, formatBytes, MEDIA_MAX_DIMENSION } from "@/lib/media";

describe("image library helpers", () => {
  it("scales big photos down to fit, keeping the shape", () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: MEDIA_MAX_DIMENSION, height: 1500, scaled: true });
    expect(fitWithin(1000, 5000)).toEqual({ width: 400, height: MEDIA_MAX_DIMENSION, scaled: true });
  });
  it("never scales small images up", () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600, scaled: false });
  });
  it("accepts only safe image types", () => {
    expect(extensionFor("image/jpeg")).toBe("jpg");
    expect(extensionFor("image/webp")).toBe("webp");
    expect(extensionFor("image/svg+xml")).toBeNull();
    expect(extensionFor("text/html")).toBeNull();
  });
  it("falls back to JPEG (or PNG for PNGs) when the browser can't write WebP", () => {
    expect(encodeTargets("image/jpeg")).toEqual(["image/webp", "image/jpeg"]);
    expect(encodeTargets("image/png")).toEqual(["image/webp", "image/png"]);
  });
  it("formats sizes", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(3 * 1024 * 1024)).toBe("3.0 MB");
  });
});

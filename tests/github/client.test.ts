import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import { extractFromZip } from "@/lib/github/client";

describe("extractFromZip", () => {
  it("returns the named file, matching by basename", async () => {
    const zip = new JSZip();
    zip.file("junit.xml", "<testsuites/>");
    const buf = await zip.generateAsync({ type: "arraybuffer" });
    expect(await extractFromZip(buf, "reports/junit.xml")).toBe("<testsuites/>");
    expect(await extractFromZip(buf, "other.xml")).toBeNull();
  });
});

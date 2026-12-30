import { prepareImageFile, fitWithin, MAX_UPLOAD_BYTES } from "@/utils/prepareImage";

const file = (size, type = "image/jpeg", name = "a.jpg") => new File([new Uint8Array(size)], name, { type });

describe("prepareImageFile", () => {
  it("keeps a small file as it is", async () => {
    const small = file(1000);
    expect((await prepareImageFile(small)).file).toBe(small);
  });
  it("shrinks a big photo and names it by its new type", async () => {
    const result = await prepareImageFile(file(8_000_000), { shrink: async () => file(200_000, "image/webp") });
    expect(result.ok).toBe(true);
    expect(result.file.name).toBe("a.webp");
    expect(result.file.size).toBe(200_000);
  });
  it("refuses a file still over 5MB, including when shrinking fails", async () => {
    const result = await prepareImageFile(file(MAX_UPLOAD_BYTES + 1), { shrink: async () => { throw new Error("x"); } });
    expect(result.ok).toBe(false);
  });
  it("refuses other types", async () => {
    expect((await prepareImageFile(file(10, "application/pdf"))).ok).toBe(false);
  });
  it("fitWithin keeps the shape and never enlarges", () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

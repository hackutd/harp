import { beforeEach, describe, expect, it, vi } from "vitest";

import { uploadEmailAttachment, uploadEmailImage } from "./api";

const client = vi.hoisted(() => ({
  buildUrl: vi.fn(),
  deleteRequest: vi.fn(),
  getRequest: vi.fn(),
  postRequest: vi.fn(),
  putRequest: vi.fn(),
}));
vi.mock("@/shared/lib/api", () => client);

const photo = vi.hoisted(() => ({
  MAX_PHOTO_SIZE_BYTES: 2 * 1024 * 1024,
  uploadPhotoToSignedURL: vi.fn(),
}));
vi.mock("@/shared/photo", () => photo);

const apply = vi.hoisted(() => ({ uploadResumeToSignedURL: vi.fn() }));
vi.mock("@/pages/hacker/apply/api", () => apply);

function makeFile(name: string, type: string, bytes = 10): File {
  return new File([new Uint8Array(bytes)], name, { type });
}

beforeEach(() => {
  photo.uploadPhotoToSignedURL.mockResolvedValue({ status: 200 });
  apply.uploadResumeToSignedURL.mockResolvedValue({ status: 200 });
});

describe("uploadEmailImage", () => {
  it("uploads to the signed URL and returns where the image is served", async () => {
    client.postRequest.mockResolvedValue({
      status: 200,
      data: {
        upload_url: "https://storage/put",
        url: "https://portal/img.png",
      },
    });
    const file = makeFile("logo.png", "image/png");

    expect(await uploadEmailImage(file)).toEqual({
      url: "https://portal/img.png",
    });
    expect(client.postRequest).toHaveBeenCalledWith(
      "/superadmin/emails/images/upload-url",
      { content_type: "image/png" },
      "image upload",
    );
    expect(photo.uploadPhotoToSignedURL).toHaveBeenCalledWith(
      "https://storage/put",
      file,
    );
  });

  it.each([
    ["a WebP", makeFile("a.webp", "image/webp"), /PNG, JPEG or GIF/],
    [
      "an image over 2 MB",
      makeFile("a.png", "image/png", 2 * 1024 * 1024 + 1),
      /2 MB/,
    ],
  ])("refuses %s before asking the server", async (_, file, message) => {
    const { url, error } = await uploadEmailImage(file);

    expect(url).toBeUndefined();
    expect(error).toMatch(message);
    expect(client.postRequest).not.toHaveBeenCalled();
  });

  it("reports a failed upload to storage", async () => {
    client.postRequest.mockResolvedValue({
      status: 200,
      data: { upload_url: "u", url: "x" },
    });
    photo.uploadPhotoToSignedURL.mockResolvedValue({
      status: 403,
      error: "Photo upload failed with status 403",
    });

    expect(await uploadEmailImage(makeFile("a.gif", "image/gif"))).toEqual({
      error: "Photo upload failed with status 403",
    });
  });
});

describe("uploadEmailAttachment", () => {
  it("returns the attachment once the PDF is uploaded", async () => {
    const attachment = { id: "a1", filename: "Travel.pdf" };
    client.postRequest.mockResolvedValue({
      status: 200,
      data: { upload_url: "https://storage/put", attachment },
    });

    expect(
      await uploadEmailAttachment(makeFile("Travel.pdf", "application/pdf")),
    ).toEqual({ attachment });
    expect(apply.uploadResumeToSignedURL).toHaveBeenCalled();
  });

  it.each([
    ["a non-PDF", makeFile("a.docx", "application/msword"), /PDF/],
    [
      "a PDF over 5 MB",
      makeFile("a.pdf", "application/pdf", 5 * 1024 * 1024 + 1),
      /5 MB/,
    ],
  ])("refuses %s before asking the server", async (_, file, message) => {
    expect((await uploadEmailAttachment(file)).error).toMatch(message);
    expect(client.postRequest).not.toHaveBeenCalled();
  });

  it("passes on the server's refusal", async () => {
    client.postRequest.mockResolvedValue({
      status: 503,
      error: "email uploads are not configured",
    });

    expect(
      await uploadEmailAttachment(makeFile("a.pdf", "application/pdf")),
    ).toEqual({ error: "email uploads are not configured" });
    expect(apply.uploadResumeToSignedURL).not.toHaveBeenCalled();
  });
});

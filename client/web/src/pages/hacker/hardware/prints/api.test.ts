import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { uploadStl } from "./api";

const api = vi.hoisted(() => ({ postRequest: vi.fn(), getRequest: vi.fn() }));
vi.mock("@/shared/lib/api", () => api);
const photo = vi.hoisted(() => ({ uploadPhotoToSignedURL: vi.fn() }));
vi.mock("@/shared/photo", () => photo);

// What the fake XMLHttpRequest was sent, and the status it answers with.
let sent: { url: string; headers: Record<string, string>; body: Blob };
let answer = 200;

class FakeXHR {
  status = 0;
  upload: { onprogress?: (e: Partial<ProgressEvent>) => void } = {};
  onload?: () => void;
  onerror?: () => void;
  private url = "";
  private headers: Record<string, string> = {};
  open(_method: string, url: string) {
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send(body: Blob) {
    sent = { url: this.url, headers: this.headers, body };
    this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 });
    this.status = answer;
    if (answer) this.onload?.();
    else this.onerror?.();
  }
}
beforeEach(() => {
  vi.stubGlobal("XMLHttpRequest", FakeXHR);
});

afterEach(() => {
  answer = 200;
});

async function gunzip(blob: Blob): Promise<string> {
  const stream = blob.stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

describe("uploadStl", () => {
  const text = "solid m\nvertex 0 0 0\nendsolid m\n";
  // jsdom's File can't stream; a browser's can.
  const stl = Object.assign(new File([text], "m.stl"), {
    stream: () => new Response(text).body!,
  });
  beforeEach(() => {
    api.postRequest.mockResolvedValue({
      status: 200,
      data: {
        upload_url: "https://storage/stl",
        file_path: "hackathons/x/prints/u/abc.stl",
        preview_upload_url: "https://storage/png",
      },
    });
  });

  it("sends the exact file gzipped, with the headers the server signed", async () => {
    const onProgress = vi.fn();
    const res = await uploadStl(stl, null, 50, onProgress);

    expect(res).toEqual({
      status: 200,
      data: { file_path: "hackathons/x/prints/u/abc.stl" },
    });
    expect(sent.url).toBe("https://storage/stl");
    expect(sent.headers).toEqual({
      "Content-Type": "model/stl",
      "Content-Encoding": "gzip",
      "x-goog-content-length-range": "0,50",
    });
    expect(await gunzip(sent.body)).toBe(text);
    expect(onProgress).toHaveBeenCalledWith(0.5);
    expect(photo.uploadPhotoToSignedURL).not.toHaveBeenCalled();
  });

  it("sends the picture beside it as a PNG", async () => {
    photo.uploadPhotoToSignedURL.mockResolvedValue({ status: 200 });
    await uploadStl(stl, new Blob(["png"]), 50, vi.fn());
    const [url, file] = photo.uploadPhotoToSignedURL.mock.calls[0];
    expect(url).toBe("https://storage/png");
    expect(file.type).toBe("image/png");
  });

  it("still sends the print when the picture fails", async () => {
    photo.uploadPhotoToSignedURL.mockResolvedValue({ status: 400 });
    const res = await uploadStl(stl, new Blob(["png"]), 50, vi.fn());
    expect(res.status).toBe(200);
  });

  it("names a refused upload and one that never got through", async () => {
    answer = 403;
    expect((await uploadStl(stl, null, 50, vi.fn())).error).toBe(
      "The upload failed (403). Please try again.",
    );
    answer = 0;
    expect((await uploadStl(stl, null, 50, vi.fn())).error).toMatch(
      /didn't go through/,
    );
  });
});

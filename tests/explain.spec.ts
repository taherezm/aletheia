import { test, expect } from "@playwright/test";
import { POST, OPTIONS } from "../app/api/explain/route";

test("server sends only passage context and handles successful and failed model replies", async ({}, info) => {
  test.skip(info.project.name !== "desktop", "Server behavior is independent of viewport.");
  const previousKey = process.env.OPENAI_API_KEY;
  const previousFetch = globalThis.fetch;
  const passage = {
    selection: "a working of the Soul",
    paragraphs: ["The Good of Man comes to be a working of the Soul in the way of Excellence."],
    before: "The work of a harp-player is to play the harp.",
    after: "And we must add, in a complete life.",
    book: { title: "Nicomachean Ethics", author: "Aristotle" },
    section: "Book I · Chapter V",
    bookId: "local-book-fingerprint", cfi: "local-cfi", spineIndex: 3,
  };
  const request = () => new Request("http://0.0.0.0:3000/api/explain", { method: "POST", headers: { "Content-Type": "application/json", Host: "localhost:3000", Origin: "http://localhost:3000" }, body: JSON.stringify(passage) });
  try {
    delete process.env.OPENAI_API_KEY;
    expect((await POST(request())).status).toBe(503);
    process.env.OPENAI_API_KEY = "test-only-key";
    let input: any;
    globalThis.fetch = async (_url, options) => {
      input = JSON.parse(options!.body as string);
      return Response.json({ status: "completed", output: [{ content: [{ type: "output_text", text: "Aristotle means actively living well—not merely possessing a capacity." }] }] });
    };
    const success = await POST(request());
    expect(success.status).toBe(200);
    expect((await success.json()).text).toBe("Aristotle means actively living well; not merely possessing a capacity.");
    expect(input.store).toBe(false);
    expect(JSON.parse(input.input)).toEqual({ selection: passage.selection, paragraphs: passage.paragraphs, before: passage.before, after: passage.after, book: passage.book, section: passage.section });
    globalThis.fetch = async () => Response.json({ error: "private upstream details" }, { status: 429 });
    const failure = await POST(request());
    expect(failure.status).toBe(502);
    expect((await failure.json()).error).not.toContain("private upstream details");
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
  }
});

test("a configured Pages origin can preflight and receive endpoint errors", async ({}, info) => {
  test.skip(info.project.name !== "desktop", "Server behavior is independent of viewport.");
  const previous = process.env.EXPLANATION_ALLOWED_ORIGIN;
  try {
    process.env.EXPLANATION_ALLOWED_ORIGIN = "https://taherezm.github.io";
    const request = new Request("https://notes.example/api/explain", { method: "OPTIONS", headers: { Origin: "https://taherezm.github.io" } });
    const preflight = await OPTIONS(request);
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe("https://taherezm.github.io");
    const rejected = await OPTIONS(new Request(request.url, { method: "OPTIONS", headers: { Origin: "https://other.example" } }));
    expect(rejected.status).toBe(403);
    const invalid = await POST(new Request(request.url, { method: "POST", headers: { Origin: "https://taherezm.github.io" }, body: "{}" }));
    expect(invalid.status).toBe(400);
    expect(invalid.headers.get("Access-Control-Allow-Origin")).toBe("https://taherezm.github.io");
  } finally {
    if (previous === undefined) delete process.env.EXPLANATION_ALLOWED_ORIGIN;
    else process.env.EXPLANATION_ALLOWED_ORIGIN = previous;
  }
});

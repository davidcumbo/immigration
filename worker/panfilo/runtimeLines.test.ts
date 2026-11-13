import { describe, expect, it } from "vitest";
import { readRuntimeLine } from "./runtimeLines";

describe("runtime stream lines", () => {
  it("reads a token before the result and treats a broken line as retryable", () => {
    expect(readRuntimeLine('{"type":"token","text":"Olá","index":0}')).toEqual({ kind: "token", text: "Olá", index: 0 });
    expect(readRuntimeLine('{"type":"result","payload":{"answer":{"text":"Olá"}}}')).toMatchObject({ kind: "result" });
    expect(readRuntimeLine("not-json")).toEqual({ kind: "error", retryable: true });
  });
});

import { expect, it, vi } from "vitest";

import app from "../../index.html?raw";

// docker/Caddyfile forbids inline styles and eval.

it("has @ui-sdk add its CSS without style elements", () => {
  expect(app).toContain('<meta property="csp-nonce" />');
});

it("checks a file without trying eval", async () => {
  const built = vi.fn<(...code: string[]) => void>();
  vi.stubGlobal(
    "Function",
    new Proxy(Function, {
      construct(target, code: string[]) {
        built(...code);
        return Reflect.construct(target, code);
      },
    }),
  );
  const { ZodFileParser } = await import("../../src/links/file/zod");
  new ZodFileParser().parse('{"version":1,"categories":{},"labels":{}}');
  vi.unstubAllGlobals();
  expect(built).not.toHaveBeenCalled();
});

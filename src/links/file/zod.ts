import * as z from "zod";

import {
  DEFAULT_LABEL_COLOUR,
  FILE_VERSION,
  HEX_COLOUR,
  NODE_SHAPES,
  TEXT_SIZES,
  InvalidFileError,
  THEME_COLOURS,
  THEME_PRESETS,
  type FilePortProtocol,
  type LibraryFileDTO,
} from "../../pacts/library";

// The content policy forbids eval, and the browser reports even the probe that zod catches.
z.config({ jitless: true });

const colour = z.string().regex(HEX_COLOUR);

const look = {
  preset: z.enum(THEME_PRESETS),
  ...Object.fromEntries(THEME_COLOURS.map((key) => [key, colour.optional()])),
};

export const fileSchema = z.object({
  version: z.literal(FILE_VERSION),
  theme: z.object({ ...look, grid: z.boolean() }).optional(),
  themes: z.record(z.string(), z.object({ ...look, name: z.string() })).optional(),
  categories: z.record(
    z.string(),
    z.object({
      name: z.string(),
      pinned: z.boolean(),
      nodes: z.record(
        z.string(),
        z.union([
          z.object({
            x: z.number(),
            y: z.number(),
            ref: z.object({ categoryId: z.string(), nodeId: z.string() }),
          }),
          z.object({
            name: z.string(),
            description: z.string(),
            x: z.number(),
            y: z.number(),
            labels: z.record(z.string(), z.literal(true)),
            shape: z.enum(NODE_SHAPES).optional(),
            ref: z.never().optional(),
          }),
        ]),
      ),
      edges: z.record(z.string(), z.object({ source: z.string(), target: z.string() })),
    }),
  ),
  labels: z.record(
    z.string(),
    z.object({
      name: z.string(),
      sign: z.string(),
      // A label colour becomes a CSS value. A copy saved before this check must still open, so the file is not refused.
      colour: z.string().pipe(colour.catch(DEFAULT_LABEL_COLOUR)),
    }),
  ),
  texts: z
    .record(
      z.string(),
      z.object({
        categoryId: z.string(),
        text: z.string(),
        x: z.number(),
        y: z.number(),
        size: z.enum(TEXT_SIZES),
      }),
    )
    .optional(),
});

/** Checks an export file. It uses nothing of the browser, so the save service runs it too. */
export class ZodFileParser implements Pick<FilePortProtocol, "parse"> {
  parse(text: string): LibraryFileDTO {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new InvalidFileError("The file is not JSON.");
    }
    const result = fileSchema.safeParse(data);
    if (!result.success) {
      throw new InvalidFileError("The file is not a Technologia export.");
    }
    return result.data;
  }
}

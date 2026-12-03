import { z } from "zod";
import { CATEGORIES, LANGS, RESERVED_SLUGS } from "./config";

const isoDate = z
  .union([z.string(), z.date()])
  .transform((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v))
  .refine((v) => /^\d{4}-\d{2}-\d{2}/.test(v) && !Number.isNaN(Date.parse(v)), {
    message: "must be a valid ISO date (YYYY-MM-DD)",
  });

export const frontmatterSchema = z
  .object({
    title: z.string().min(5).max(120),
    slug: z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "lowercase letters, digits, hyphens")
      .refine((s) => !(RESERVED_SLUGS as readonly string[]).includes(s), {
        message: "slug is reserved by a static route",
      }),
    description: z.string().min(50).max(170),
    excerpt: z.string().min(20).max(300),
    publishedAt: isoDate,
    updatedAt: isoDate.optional(),
    author: z.literal("arthur").default("arthur"),
    category: z.enum(CATEGORIES),
    tags: z.array(z.string().min(1)).max(8).default([]),
    language: z.enum(LANGS),
    coverImage: z.string().startsWith("/").optional(),
    coverImageAlt: z.string().min(5).optional(),
    coverImageWidth: z.number().int().positive().optional(),
    coverImageHeight: z.number().int().positive().optional(),
    draft: z.boolean().default(true),
    featured: z.boolean().default(false),
    /** Slug of the same article in the other language. */
    translationOf: z.string().optional(),
    related: z.array(z.string()).max(4).default([]),
  })
  .refine((f) => !f.coverImage || !!f.coverImageAlt, {
    message: "coverImageAlt is required when coverImage is set",
    path: ["coverImageAlt"],
  })
  .refine((f) => !f.updatedAt || f.updatedAt >= f.publishedAt, {
    message: "updatedAt must not be earlier than publishedAt",
    path: ["updatedAt"],
  });

export type Frontmatter = z.infer<typeof frontmatterSchema>;

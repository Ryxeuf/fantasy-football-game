import { z } from "zod";

export const BADGE_RARITIES = ["common", "rare", "epic", "legendary"] as const;

const fields = {
  rarity: z.enum(BADGE_RARITIES),
  discoverable: z.boolean(),
  title: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500),
  icon: z.string().trim().min(1).max(16),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  category: z.string().trim().min(1).max(50),
  sortOrder: z.number().int().min(0).max(10000),
  isPublic: z.boolean(),
  archived: z.boolean(),
};
export const badgeCreateSchema = z.object({
  slug: z.string().trim().min(1).max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  ...fields,
  rarity: fields.rarity.default("common"),
  discoverable: fields.discoverable.default(true),
  description: fields.description.default(""),
  icon: fields.icon.default("🏅"),
  color: fields.color.default("#C89B3C"),
  category: fields.category.default("community"),
  sortOrder: fields.sortOrder.default(0),
  isPublic: fields.isPublic.default(true),
  archived: fields.archived.default(false),
}).strict();

// Pas de valeurs par défaut dans un PATCH : ne pas écraser les champs omis.
export const badgeUpdateSchema = z.object(fields).partial().strict();
export const badgeGrantSchema = z.object({
  reason: z.string().trim().max(500).optional(),
  expiresAt: z.string().datetime().refine(value => Date.parse(value) > Date.now(), "Date future requise").optional(),
}).strict();

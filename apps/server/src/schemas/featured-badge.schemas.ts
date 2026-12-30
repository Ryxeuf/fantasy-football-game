import { z } from "zod";

export const MAX_FEATURED_BADGES = 3;
export const featuredBadgesSchema = z.object({
  slugs: z.array(z.string().min(1).max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)).max(MAX_FEATURED_BADGES)
    .refine(slugs => new Set(slugs).size === slugs.length, "Badge en double."),
}).strict();
export type FeaturedBadgesInput = z.infer<typeof featuredBadgesSchema>;

import { z } from "zod";

// PostgreSQL treats UUID casing as identical. Canonicalize before equality/dedup/hash.
export const resourceIdSchema = z.uuid().transform((value) => value.toLowerCase());

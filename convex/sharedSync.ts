import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { query } from "./_generated/server";

// Ascending creation order keeps existing page boundaries stable on insert.
export const readPage = query({
  args: {
    table: v.union(v.literal("products"), v.literal("categories"), v.literal("invoices"), v.literal("customers"), v.literal("payments")),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { table, paginationOpts }) =>
    ctx.db.query(table).order("asc").paginate(paginationOpts),
});

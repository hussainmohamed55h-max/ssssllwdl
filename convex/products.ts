import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { productFields } from "./schema";

const productArgs = v.object(productFields);

export const createProduct = mutation({
  args: productArgs.fields,
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("products")
      .withIndex("by_localId", q => q.eq("localId", args.localId)).unique();
    if (existing) return { productId: existing._id, created: false };
    const updatedAt = Math.max(Date.now(), Number(args.updatedAt ?? 0));
    return {
      productId: await ctx.db.insert("products", {
        ...args,
        updatedAt,
      }),
      updatedAt,
      created: true,
    };
  },
});

export const updateProduct = mutation({
  args: { ...productArgs.fields, changedFields: v.optional(v.array(v.union(v.literal("name"),v.literal("price"),v.literal("category"),v.literal("allowHalfCarton"),v.literal("isHidden"),v.literal("imageUrl"),v.literal("imageId"),v.literal("storageId"),v.literal("thumbUrl"),v.literal("mediumUrl"),v.literal("deleteUrl"),v.literal("imageScale"),v.literal("imagePanX"),v.literal("imagePanY")))) },
  handler: async (ctx, { changedFields, ...args }) => {
    const existing = await ctx.db.query("products")
      .withIndex("by_localId", q => q.eq("localId", args.localId)).unique();
    if (!existing) throw new Error("Product not found");
    if (existing.isDeleted === true) return existing._id;
    const previousStorageId = existing.storageId;
    const updatedAt = Math.max(
      Date.now(),
      Number(existing.updatedAt ?? 0) + 1,
      Number(args.updatedAt ?? 0),
    );
    if (changedFields) {
      const patch: Partial<typeof args> = {};
      for (const field of changedFields) Object.assign(patch, { [field]: args[field] });
      await ctx.db.patch(existing._id, { ...patch, updatedAt });
    } else await ctx.db.replace(existing._id, { ...args, updatedAt });
    const nextStorageId = !changedFields || changedFields.includes("storageId") ? args.storageId : previousStorageId;
    if (previousStorageId && previousStorageId !== nextStorageId) {
      const otherProduct = await ctx.db.query("products")
        .filter(q => q.eq(q.field("storageId"), previousStorageId)).first();
      const invoices = await ctx.db.query("invoices").take(5000);
      const usedByInvoice = invoices.some(invoice =>
        invoice.items.some(item => item.storageId === previousStorageId)
      );
      if (!otherProduct && invoices.length < 5000 && !usedByInvoice && await ctx.db.system.get(previousStorageId)) {
        await ctx.storage.delete(previousStorageId);
      }
    }
    return { productId: existing._id, updatedAt };
  },
});

export const deleteProduct = mutation({
  args: { localId: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("products")
      .withIndex("by_localId", q => q.eq("localId", args.localId)).unique();
    if (!existing) return false;
    await ctx.db.patch(existing._id, {
      isDeleted: true,
      updatedAt: Math.max(Date.now(), Number(existing.updatedAt ?? 0) + 1),
    });
    return true;
  },
});

export const deleteProductV2 = mutation({
  args: productArgs.fields,
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("products")
      .withIndex("by_localId", q => q.eq("localId", args.localId)).unique();
    const tombstoneUpdatedAt = Math.max(
      Date.now(),
      Number(existing?.updatedAt ?? 0) + 1,
    );
    const tombstone = {
      ...args,
      isDeleted: true,
      updatedAt: tombstoneUpdatedAt,
    };
    if (existing) {
      await ctx.db.replace(existing._id, tombstone);
      return existing._id;
    }
    return ctx.db.insert("products", tombstone);
  },
});

export const getProducts = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => (await ctx.db.query("products").order("desc")
    .take(Math.max(1, Math.min(Math.floor(args.limit ?? 1000), 5000))))
    .filter(product => product.isDeleted !== true),
});

export const getDeletedProducts = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => (await ctx.db.query("products").order("desc")
    .take(Math.max(1, Math.min(Math.floor(args.limit ?? 1000), 5000))))
    .filter(product => product.isDeleted === true),
});

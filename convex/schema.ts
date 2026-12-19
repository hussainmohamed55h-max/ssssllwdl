import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const invoiceItemValidator = v.object({
  id: v.number(),
  name: v.string(),
  price: v.number(),
  category: v.optional(v.string()),
  imageUrl: v.optional(v.string()),
  imageId: v.optional(v.union(v.string(), v.null())),
  storageId: v.optional(v.id("_storage")),
  thumbUrl: v.optional(v.string()),
  mediumUrl: v.optional(v.string()),
  deleteUrl: v.optional(v.string()),
  isHidden: v.optional(v.boolean()),
  qty: v.number(),
  note: v.optional(v.string()),
});

export const invoiceFields = {
  localId: v.string(),
  id: v.number(),
  customer: v.string(),
  customerLocalId: v.optional(v.string()),
  representativeName: v.optional(v.string()),
  phone: v.string(),
  date: v.string(),
  time: v.string(),
  status: v.string(),
  statusColor: v.string(),
  total: v.number(),
  items: v.array(invoiceItemValidator),
  createdAt: v.optional(v.number()),
  updatedAt: v.optional(v.number()),
  isHiddenFromLedger: v.optional(v.boolean()),
  isDeleted: v.optional(v.boolean()),
};

export const productFields = {
  localId: v.string(),
  id: v.number(),
  name: v.string(),
  price: v.number(),
  category: v.string(),
  imageUrl: v.string(),
  imageId: v.union(v.string(), v.null()),
  storageId: v.optional(v.id("_storage")),
  thumbUrl: v.string(),
  mediumUrl: v.string(),
  deleteUrl: v.string(),
  isHidden: v.optional(v.boolean()),
  isDeleted: v.optional(v.boolean()),
  allowHalfCarton: v.optional(v.boolean()),
  imageScale: v.optional(v.number()),
  imagePanX: v.optional(v.number()),
  imagePanY: v.optional(v.number()),
  updatedAt: v.optional(v.number()),
};

export const categoryFields = {
  localId: v.string(),
  id: v.number(),
  name: v.string(),
  updatedAt: v.optional(v.number()),
  isDeleted: v.optional(v.boolean()),
};

export const customerFields = {
  localId: v.string(),
  localIdAliases: v.optional(v.array(v.string())),
  id: v.number(),
  name: v.string(),
  nameKey: v.string(),
  phone: v.string(),
  address: v.string(),
  debtAdjustment: v.optional(v.number()),
  archivedDebt: v.optional(v.number()),
  updatedAt: v.number(),
  isDeleted: v.optional(v.boolean()),
};

export const paymentFields = {
  localId: v.string(),
  id: v.number(),
  customerLocalId: v.string(),
  customerName: v.string(),
  amount: v.number(),
  date: v.string(),
  time: v.string(),
  updatedAt: v.number(),
  isDeleted: v.optional(v.boolean()),
};

export const appSettingsFields = {
  key: v.string(),
  productsAdminCodeHash: v.string(),
  updatedAt: v.number(),
};

export default defineSchema({
  invoices: defineTable(invoiceFields).index("by_localId", ["localId"]),
  products: defineTable(productFields).index("by_localId", ["localId"]),
  categories: defineTable(categoryFields).index("by_localId", ["localId"]),
  customers: defineTable(customerFields)
    .index("by_localId", ["localId"])
    .index("by_nameKey", ["nameKey"]),
  payments: defineTable(paymentFields)
    .index("by_localId", ["localId"])
    .index("by_customerLocalId", ["customerLocalId"]),
  productOrders: defineTable({
    key: v.string(),
    productLocalIds: v.array(v.string()),
    productIds: v.array(v.number()),
    updatedAt: v.number(),
  }).index("by_key", ["key"]),
  appSettings: defineTable(appSettingsFields).index("by_key", ["key"]),
  counters: defineTable({
    key: v.string(),
    value: v.number(),
  }).index("by_key", ["key"]),
});

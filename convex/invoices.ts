import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { invoiceFields } from "./schema";

const invoiceArgs = v.object(invoiceFields);
const INVOICE_RETENTION_MS = 40 * 24 * 60 * 60 * 1000;

function normalizeCustomerNameKey(name: string) {
  return String(name || "").trim().replace(/\s+/g, " ").toLocaleLowerCase("ar");
}

async function findInvoiceCustomer(ctx: any, invoice: any) {
  if (invoice.customerLocalId) {
    const byLocalId = await ctx.db
      .query("customers")
      .withIndex("by_localId", (q: any) => q.eq("localId", invoice.customerLocalId))
      .first();
    if (byLocalId && !byLocalId.isDeleted) return byLocalId;
  }

  const nameKey = normalizeCustomerNameKey(invoice.customer);
  if (!nameKey) return null;
  const byName = await ctx.db
    .query("customers")
    .withIndex("by_nameKey", (q: any) => q.eq("nameKey", nameKey))
    .first();
  return byName && !byName.isDeleted ? byName : null;
}

async function allocateInvoiceNumber(ctx: any) {
  const key = "invoice-number";
  const counter = await ctx.db
    .query("counters")
    .withIndex("by_key", (q: any) => q.eq("key", key))
    .unique();
  if (counter) {
    const invoiceNumber = Math.max(999, Number(counter.value || 999)) + 1;
    await ctx.db.patch(counter._id, { value: invoiceNumber });
    return invoiceNumber;
  }

  const invoices = await ctx.db.query("invoices").order("desc").take(5000);
  const greatestExistingNumber = invoices.reduce(
    (greatest: number, invoice: any) => Math.max(greatest, Number(invoice.id) || 0),
    999,
  );
  const invoiceNumber = greatestExistingNumber + 1;
  await ctx.db.insert("counters", { key, value: invoiceNumber });
  return invoiceNumber;
}

export const createInvoice = mutation({
  args: invoiceArgs.fields,
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("invoices")
      .withIndex("by_localId", (q) => q.eq("localId", args.localId))
      .unique();

    if (existing) {
      return { invoiceId: existing._id, invoiceNumber: existing.id, updatedAt: existing.updatedAt ?? existing._creationTime, created: false };
    }

    const invoiceNumber = await allocateInvoiceNumber(ctx);
    const updatedAt = Date.now();
    const invoiceId = await ctx.db.insert("invoices", { ...args, id: invoiceNumber, updatedAt });
    return { invoiceId, invoiceNumber, updatedAt, created: true };
  },
});

export const updateInvoice = mutation({
  args: invoiceArgs.fields,
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("invoices")
      .withIndex("by_localId", (q) => q.eq("localId", args.localId))
      .unique();

    if (!existing) {
      throw new Error("Invoice not found");
    }
    if (existing.isDeleted === true) throw new Error("Invoice not found");

    const updatedAt = Math.max(Date.now(), Number(existing.updatedAt ?? existing._creationTime) + 1);
    await ctx.db.replace(existing._id, {
      ...args,
      id: existing.id,
      date: existing.date,
      time: existing.time,
      createdAt: existing.createdAt ?? existing._creationTime,
      updatedAt,
    });
    return { invoiceId: existing._id, updatedAt };
  },
});

export const deleteInvoice = mutation({
  args: { localId: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("invoices")
      .withIndex("by_localId", (q) => q.eq("localId", args.localId))
      .unique();

    if (!existing) return false;
    await ctx.db.patch(existing._id, { isDeleted: true, updatedAt: Math.max(Date.now(), Number(existing.updatedAt ?? existing._creationTime) + 1) });
    return true;
  },
});

// Renaming a customer must not overwrite amounts, quantities or the date of
// an invoice that another device has edited in the meantime.
export const updateInvoiceCustomer = mutation({
  args: { localId: v.string(), customerLocalId: v.string(), customer: v.string(), phone: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("invoices").withIndex("by_localId", q => q.eq("localId", args.localId)).unique();
    if (!existing || existing.isDeleted) return null;
    const updatedAt = Math.max(Date.now(), Number(existing.updatedAt ?? existing._creationTime) + 1);
    await ctx.db.patch(existing._id, { customerLocalId: args.customerLocalId, customer: args.customer, phone: args.phone, updatedAt });
    return { invoiceId: existing._id, updatedAt };
  },
});

export const getInvoices = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const limit = Math.max(1, Math.min(Math.floor(args.limit ?? 1000), 5000));
    return await ctx.db.query("invoices").order("desc").take(limit);
  },
});

export const pruneExpiredInvoices = mutation({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const now = Date.now();
    const cutoff = now - INVOICE_RETENTION_MS;
    const limit = Math.max(1, Math.min(Math.floor(args.limit ?? 100), 100));
    const invoices = await ctx.db.query("invoices").order("asc").take(5000);
    const expired = invoices
      .filter((invoice: any) => Number(invoice.createdAt || invoice._creationTime || 0) <= cutoff)
      .slice(0, limit);
    const customerAdjustments = new Map<string, { customer: any; amount: number }>();
    const deletable: any[] = [];
    let skippedUnpaid = 0;

    for (const invoice of expired) {
      if (invoice.isDeleted === true) {
        deletable.push(invoice);
        continue;
      }
      const amountToPreserve = invoice.status === "واصل" ? 0 : Math.max(0, Number(invoice.total || 0));
      if (amountToPreserve > 0) {
        const customer = await findInvoiceCustomer(ctx, invoice);
        if (!customer) {
          skippedUnpaid += 1;
          continue;
        }
        const key = String(customer._id);
        const existing = customerAdjustments.get(key);
        customerAdjustments.set(key, {
          customer,
          amount: Number(existing?.amount || 0) + amountToPreserve,
        });
      }
      deletable.push(invoice);
    }

    for (const { customer, amount } of customerAdjustments.values()) {
      await ctx.db.patch(customer._id, {
        archivedDebt: Number(customer.archivedDebt || 0) + amount,
        updatedAt: now,
      });
    }
    for (const invoice of deletable) await ctx.db.delete(invoice._id);

    const remainingExpired = expired.length === limit && deletable.length > 0;
    return {
      deletedCount: deletable.length,
      deletedLocalIds: deletable.map((invoice) => invoice.localId),
      adjustedCustomerCount: customerAdjustments.size,
      skippedUnpaid,
      hasMore: remainingExpired,
    };
  },
});

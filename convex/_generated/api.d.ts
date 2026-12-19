/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as categories from "../categories.js";
import type * as customers from "../customers.js";
import type * as files from "../files.js";
import type * as health from "../health.js";
import type * as invoices from "../invoices.js";
import type * as payments from "../payments.js";
import type * as productOrder from "../productOrder.js";
import type * as products from "../products.js";
import type * as settings from "../settings.js";
import type * as sharedSync from "../sharedSync.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  categories: typeof categories;
  customers: typeof customers;
  files: typeof files;
  health: typeof health;
  invoices: typeof invoices;
  payments: typeof payments;
  productOrder: typeof productOrder;
  products: typeof products;
  settings: typeof settings;
  sharedSync: typeof sharedSync;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};

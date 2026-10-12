// utils/bankTransferOrderBuilder.js

import mongoose from "mongoose";

import Cart from "../models/userModels/cartModel.js";
import Product from "../models/adminModels/productModel.js";
import GoldRate from "../models/adminModels/goldRateModel.js";

import { calculatePrice } from "../controller/userController/products.js";

/*
 * ============================================================
 * ORDER BUILD ERROR
 * ============================================================
 */

export class OrderBuildError extends Error {
  constructor(message) {
    super(message);
    this.name = "OrderBuildError";
    this.statusCode = 400;
  }
}

/*
 * ============================================================
 * ORDER TYPES
 * ============================================================
 */

const MADE_TO_ORDER = "Made to orders";
const READY_TO_SHIP = "Ready to ship orders";

/*
 * ============================================================
 * NUMBER HELPER
 * ============================================================
 */

const toNumber = (value, fallback = 0) => {
  const number = Number(value);

  return Number.isFinite(number) ? number : fallback;
};

/*
 * ============================================================
 * PAYMENT OPTION
 * ============================================================
 */

const normalizePaymentOption = (value) => {
  const option = String(value ?? "")
    .trim()
    .toUpperCase();

  if (
    [
      "FULL",
      "FULL_PAYMENT",
      "FULLPAYMENT",
      "100%",
    ].includes(option)
  ) {
    return "FULL";
  }

  if (
    [
      "ADVANCE",
      "50%",
      "50_PERCENT",
      "50_PERCENT_ADVANCE",
    ].includes(option)
  ) {
    return "ADVANCE";
  }

  return null;
};

/*
 * ============================================================
 * PINCODE
 * ============================================================
 */

const toPincode = (value) => {
  const digits = String(value ?? "").replace(/\D/g, "");

  return digits ? Number(digits) : undefined;
};

/*
 * ============================================================
 * ADDRESS
 * ============================================================
 */

const normalizeAddress = (address) => {
  if (!address || typeof address !== "object") {
    return null;
  }

  return {
    firstName: String(address.firstName ?? "").trim(),
    lastName: String(address.lastName ?? "").trim(),
    country: String(address.country ?? "").trim(),
    streetAddress: String(address.streetAddress ?? "").trim(),
    unit: String(address.unit ?? "").trim(),
    landmark: String(address.landmark ?? "").trim(),
    city: String(address.city ?? "").trim(),
    state: String(address.state ?? "").trim(),
    pincode: toPincode(address.pincode),
    phone: String(address.phone ?? "").trim(),
    email: String(address.email ?? "").trim(),
  };
};

/*
 * ============================================================
 * NORMALIZE REQUEST PRODUCTS
 * ============================================================
 *
 * Supports product IDs supplied by checkout, including:
 *
 * {
 *   productId: "...",
 *   quantity: 1,
 *   paymentOption: "ADVANCE"
 * }
 *
 * Client-provided prices are deliberately ignored.
 * Actual prices are calculated from database product records.
 */

const normalizeRequestProducts = (products) => {
  if (!Array.isArray(products) || products.length === 0) {
    throw new OrderBuildError(
      "No products were provided for this order",
    );
  }

  if (products.length > 100) {
    throw new OrderBuildError(
      "Too many products in one order",
    );
  }

  const normalizedProducts = products.map((item, index) => {
    if (!item || typeof item !== "object") {
      throw new OrderBuildError(
        `Invalid product at position ${index + 1}`,
      );
    }

    // Support common checkout payload shapes.
    const rawProductId =
      item.productId ??
      item.product?._id ??
      item._id ??
      item.product?.productId;

    if (
      !rawProductId ||
      !mongoose.Types.ObjectId.isValid(String(rawProductId))
    ) {
      throw new OrderBuildError(
        `Invalid product ID at position ${index + 1}`,
      );
    }

    const rawQuantity = Number(item.quantity ?? 1);

    if (
      !Number.isInteger(rawQuantity) ||
      rawQuantity < 1 ||
      rawQuantity > 100
    ) {
      throw new OrderBuildError(
        `Invalid quantity for product at position ${index + 1}`,
      );
    }

    return {
      productId: new mongoose.Types.ObjectId(
        String(rawProductId),
      ),
      quantity: rawQuantity,
      paymentOption: item.paymentOption,
    };
  });

  // Combine duplicate product IDs without trusting client prices.
  const combined = new Map();

  for (const item of normalizedProducts) {
    const id = String(item.productId);
    const existing = combined.get(id);

    if (existing) {
      const combinedQuantity =
        existing.quantity + item.quantity;

      if (combinedQuantity > 100) {
        throw new OrderBuildError(
          "Maximum quantity for a product is 100",
        );
      }

      existing.quantity = combinedQuantity;

      // Preserve the existing payment option when duplicates differ.
      if (
        !existing.paymentOption &&
        item.paymentOption
      ) {
        existing.paymentOption = item.paymentOption;
      }
    } else {
      combined.set(id, { ...item });
    }
  }

  return Array.from(combined.values());
};

/*
 * ============================================================
 * BUILD ORDER
 * ============================================================
 *
 * Product source priority:
 *
 * 1. req.body.products, when checkout sends products.
 * 2. The user's saved cart, when no products were supplied.
 *
 * The server always loads product records and calculates prices.
 */

export async function buildOrderFromCart(req) {
  /*
   * USER
   */

  const userId = req.user?._id;

  if (!userId) {
    throw new OrderBuildError(
      "User authentication is required",
    );
  }

  if (!mongoose.Types.ObjectId.isValid(String(userId))) {
    throw new OrderBuildError("Invalid user id");
  }

  /*
   * REQUEST DATA
   */

  const {
    billingAddress,
    shippingAddress,
    panImage,
    panNumber,
    gstIN,
    companyName,
    couponCode,
    termsAndCondition,
  } = req.body ?? {};

  /*
   * ADDRESSES
   */

  const normalizedBillingAddress =
    normalizeAddress(billingAddress);

  if (!normalizedBillingAddress) {
    throw new OrderBuildError(
      "Billing address is required",
    );
  }

  const normalizedShippingAddress =
    normalizeAddress(shippingAddress) ||
    normalizedBillingAddress;

  /*
   * PRODUCTS: BUY NOW / CHECKOUT OR SAVED CART
   */

  let cartItems = [];

  const requestHasProducts =
    Array.isArray(req.body?.products) &&
    req.body.products.length > 0;

  if (requestHasProducts) {
    // Use the specific products sent by the checkout screen.
    cartItems = normalizeRequestProducts(
      req.body.products,
    );
  } else {
    // Preserve existing cart checkout behavior.
    const savedCartItems = await Cart.find({
      userId,
    }).lean();

    if (!savedCartItems.length) {
      // TEMP DEBUG (remove after testing): shows what the request
      // contained when the saved-cart fallback was used.
      console.warn(
        "[bank-transfer] Saved-cart fallback used and cart is empty.",
        {
          userId: String(userId),
          bodyKeys: Object.keys(req.body ?? {}),
          productsType: typeof req.body?.products,
          productsIsArray: Array.isArray(req.body?.products),
          productsLength: Array.isArray(req.body?.products)
            ? req.body.products.length
            : null,
        },
      );

      throw new OrderBuildError(
        "Your cart is empty (v2)",
      );
    }

    cartItems = savedCartItems
      .map((item) => ({
        productId: item.productId,
        quantity: item.quantity ?? 1,
        paymentOption: item.paymentOption,
      }))
      .filter(
        (item) =>
          item.productId &&
          mongoose.Types.ObjectId.isValid(
            String(item.productId),
          ),
      );

    if (!cartItems.length) {
      throw new OrderBuildError(
        "No valid products were found in your cart",
      );
    }
  }

  /*
   * PRODUCTS FROM DATABASE
   */

  const productIds = cartItems.map(
    (item) => item.productId,
  );

  const products = await Product.find({
    _id: { $in: productIds },
  }).lean();

  const productMap = new Map(
    products.map((product) => [
      String(product._id),
      product,
    ]),
  );

  /*
   * GOLD RATE
   */

  const goldRates = await GoldRate.find().lean();

  if (!goldRates.length) {
    throw new OrderBuildError(
      "Gold rate is not configured",
    );
  }

  const currentGoldRate = goldRates[0];

  /*
   * TOTALS
   */

  let completeCartTotal = 0;
  let totalProductMrp = 0;
  let totalProductDiscount = 0;
  let amountPayableNow = 0;
  let hasMadeToOrder = false;

  const orderProducts = [];

  /*
   * ORDER LINES
   */

  for (const cartItem of cartItems) {
    const product = productMap.get(
      String(cartItem.productId),
    );

    if (!product) {
      throw new OrderBuildError(
        `Product ${cartItem.productId} is no longer available`,
      );
    }

    /*
     * QUANTITY
     */

    const quantity = Math.max(
      1,
      Math.floor(toNumber(cartItem.quantity, 1)),
    );

    /*
     * GOLD RATE
     */

    const goldrate =
      String(product?.gold?.type).toLowerCase() === "k22"
        ? currentGoldRate?.k22
        : currentGoldRate?.k18;

    if (!Number.isFinite(Number(goldrate))) {
      throw new OrderBuildError(
        `Gold rate is unavailable for ${product.productName}`,
      );
    }

    /*
     * SERVER-SIDE PRICE CALCULATION
     */

    let priceInfo;

    try {
      priceInfo = calculatePrice(
        product.pricing,
        product.discount,
        Number(goldrate),
      );
    } catch (priceErr) {
      console.error(
        "[bank-transfer] calculatePrice failed for product",
        product._id,
        priceErr,
      );

      throw new OrderBuildError(
        `Price could not be calculated for ${product.productName}`,
      );
    }

    const {
      totalPrice,
      sellingPrice,
      discountPercentage,
      makingCharges,
      gst,
    } = priceInfo || {};

    if (
      !Number.isFinite(Number(sellingPrice)) ||
      !Number.isFinite(Number(totalPrice))
    ) {
      console.error(
        "[bank-transfer] invalid price result for product",
        product._id,
        priceInfo,
      );

      throw new OrderBuildError(
        `Price could not be calculated for ${product.productName}`,
      );
    }

    /*
     * LINE TOTALS
     */

    const lineTotal =
      Number(sellingPrice) * quantity;

    const lineMrpTotal =
      Number(totalPrice) * quantity;

    const lineDiscount = Math.max(
      0,
      lineMrpTotal - lineTotal,
    );

    completeCartTotal += lineTotal;
    totalProductMrp += lineMrpTotal;
    totalProductDiscount += lineDiscount;

    /*
     * ORDER TYPE
     */

    const orderType =
      product?.gold?.orderType === READY_TO_SHIP
        ? READY_TO_SHIP
        : MADE_TO_ORDER;

    const isMadeToOrder =
      orderType === MADE_TO_ORDER;

    if (isMadeToOrder) {
      hasMadeToOrder = true;
    }

    /*
     * PAYMENT OPTION
     */

    const paymentOption = normalizePaymentOption(
      cartItem.paymentOption,
    );

    let itemPayableNow;

    /*
     * Ready-to-ship: 100%.
     * Made-to-order: FULL = 100%, otherwise 50%.
     */

    if (
      !isMadeToOrder ||
      paymentOption === "FULL"
    ) {
      itemPayableNow = lineTotal;
    } else {
      itemPayableNow = lineTotal / 2;
    }

    itemPayableNow = Math.max(
      0,
      Number(itemPayableNow),
    );

    amountPayableNow += itemPayableNow;

    /*
     * ORDER PRODUCT
     */

    orderProducts.push({
      productId: product._id,
      productName: product.productName,
      quantity,

      totalPrice: lineTotal,
      sellingPrice: Number(sellingPrice),

      discount:
        Number(discountPercentage) || 0,

      orderType,

      totalWeight:
        toNumber(
          product?.pricing?.totalWeight?.value,
        ) * quantity,

      stoneCharges:
        toNumber(
          product?.pricing?.stoneCharges?.value,
        ) * quantity,

      makingCharges:
        toNumber(makingCharges) * quantity,

      gst: toNumber(gst) * quantity,

      adPaymentAmount: itemPayableNow,

      pendingAmount: Math.max(
        0,
        lineTotal - itemPayableNow,
      ),

      selectedPaymentType: isMadeToOrder
        ? paymentOption === "FULL"
          ? "FULL"
          : "ADVANCE"
        : "FULL",
    });
  }

  /*
   * FINAL TOTALS
   */

  const grandTotal = Math.max(
    0,
    Number(completeCartTotal),
  );

  amountPayableNow = Math.max(
    0,
    Number(amountPayableNow),
  );

  const discount = Math.max(
    0,
    Number(totalProductDiscount),
  );

  const pendingAmount = Math.max(
    0,
    grandTotal - amountPayableNow,
  );

  /*
   * If any item is made-to-order, treat the order
   * as Made to orders.
   */

  const orderType = hasMadeToOrder
    ? MADE_TO_ORDER
    : READY_TO_SHIP;

  /*
   * RETURN ORDER FIELDS
   *
   * Do not mark a bank transfer as paid here.
   * Payment must be verified by the admin.
   */

  return {
    products: orderProducts,
    orderType,

    billingAddress: normalizedBillingAddress,
    shippingAddress: normalizedShippingAddress,

    panImage:
      typeof panImage === "string"
        ? panImage
        : "",

    panNumber:
      typeof panNumber === "string"
        ? panNumber
        : "",

    gstIN:
      typeof gstIN === "string"
        ? gstIN
        : "",

    companyName:
      typeof companyName === "string"
        ? companyName
        : "",

    goldRate18k:
      Number(currentGoldRate?.k18) || 0,

    goldRate22k:
      Number(currentGoldRate?.k22) || 0,

    total: totalProductMrp,
    subTotal: grandTotal,

    couponCode: couponCode || "",
    discount,

    shippingRate: 0,

    gst: orderProducts.reduce(
      (sum, item) => sum + toNumber(item.gst),
      0,
    ),

    grandTotal,
    pendingAmount,

    termsAndCondition: Boolean(
      termsAndCondition,
    ),

    // The controller should store this as
    // bankTransfer.amountExpected.
    amountPayableNow,
  };
}
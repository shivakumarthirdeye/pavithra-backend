// utils/bankTransferOrderBuilder.js

import mongoose from "mongoose";

import Cart from "../models/userModels/cartModel.js";

import Product from "../models/adminModels/productModel.js";

import GoldRate from "../models/adminModels/goldRateModel.js";

import {
  calculatePrice,
} from "../controller/userController/products.js";

/**
 * ============================================================
 * ORDER BUILD ERROR
 * ============================================================
 *
 * Errors the user can act on.
 *
 * The controller returns these as HTTP 400.
 */

export class OrderBuildError extends Error {
  constructor(message) {
    super(message);

    this.name =
      "OrderBuildError";

    this.statusCode = 400;
  }
}

/**
 * ============================================================
 * ORDER TYPES
 * ============================================================
 */

const MADE_TO_ORDER =
  "Made to orders";

const READY_TO_SHIP =
  "Ready to ship orders";

/**
 * ============================================================
 * NUMBER HELPER
 * ============================================================
 */

const toNumber = (
  value,
  fallback = 0,
) => {
  const number = Number(value);

  return Number.isFinite(number)
    ? number
    : fallback;
};

/**
 * ============================================================
 * PAYMENT OPTION
 * ============================================================
 *
 * Supports:
 *
 * FULL
 * FULL_PAYMENT
 * FULLPAYMENT
 * 100%
 *
 * ADVANCE
 * 50%
 * 50_PERCENT
 * 50_PERCENT_ADVANCE
 */

const normalizePaymentOption = (
  value,
) => {
  const option = String(
    value ?? "",
  )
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

/**
 * ============================================================
 * PINCODE
 * ============================================================
 *
 * Orders store pincode as a Number.
 */

const toPincode = (
  value,
) => {
  const digits = String(
    value ?? "",
  ).replace(/\D/g, "");

  return digits
    ? Number(digits)
    : undefined;
};

/**
 * ============================================================
 * ADDRESS
 * ============================================================
 */

const normalizeAddress = (
  address,
) => {
  if (
    !address ||
    typeof address !== "object"
  ) {
    return null;
  }

  return {
    firstName: String(
      address.firstName ?? "",
    ).trim(),

    lastName: String(
      address.lastName ?? "",
    ).trim(),

    country: String(
      address.country ?? "",
    ).trim(),

    streetAddress: String(
      address.streetAddress ?? "",
    ).trim(),

    unit: String(
      address.unit ?? "",
    ).trim(),

    landmark: String(
      address.landmark ?? "",
    ).trim(),

    city: String(
      address.city ?? "",
    ).trim(),

    state: String(
      address.state ?? "",
    ).trim(),

    pincode: toPincode(
      address.pincode,
    ),

    phone: String(
      address.phone ?? "",
    ).trim(),

    email: String(
      address.email ?? "",
    ).trim(),
  };
};

/**
 * ============================================================
 * BUILD ORDER FROM CURRENT CART
 * ============================================================
 *
 * IMPORTANT:
 *
 * Client-side prices are ignored.
 *
 * The server calculates:
 *
 * Cart
 *   ↓
 * Product
 *   ↓
 * GoldRate
 *   ↓
 * calculatePrice()
 */

export async function buildOrderFromCart(
  req,
) {
  /**
   * ==========================================================
   * USER
   * ==========================================================
   */

  const userId =
    req.user?._id;

  if (!userId) {
    throw new OrderBuildError(
      "User authentication is required",
    );
  }

  if (
    !mongoose.Types.ObjectId.isValid(
      userId,
    )
  ) {
    throw new OrderBuildError(
      "Invalid user id",
    );
  }

  /**
   * ==========================================================
   * REQUEST DATA
   * ==========================================================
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
  } = req.body;

  /**
   * ==========================================================
   * ADDRESSES
   * ==========================================================
   */

  const normalizedBillingAddress =
    normalizeAddress(
      billingAddress,
    );

  if (
    !normalizedBillingAddress
  ) {
    throw new OrderBuildError(
      "Billing address is required",
    );
  }

  const normalizedShippingAddress =
    normalizeAddress(
      shippingAddress,
    ) ||
    normalizedBillingAddress;

  /**
   * ==========================================================
   * CART
   * ==========================================================
   */

  const cartItems =
    await Cart.find({
      userId,
    }).lean();

  if (!cartItems.length) {
    throw new OrderBuildError(
      "Your cart is empty",
    );
  }

  /**
   * ==========================================================
   * PRODUCTS
   * ==========================================================
   */

  const productIds =
    cartItems
      .map(
        item => item.productId,
      )
      .filter(
        id =>
          id !== undefined &&
          id !== null,
      );

  if (!productIds.length) {
    throw new OrderBuildError(
      "No valid products were found in your cart",
    );
  }

  const products =
    await Product.find({
      _id: {
        $in: productIds,
      },
    }).lean();

  const productMap =
    new Map(
      products.map(product => [
        String(product._id),
        product,
      ]),
    );

  /**
   * ==========================================================
   * GOLD RATE
   * ==========================================================
   */

  const goldRates =
    await GoldRate.find().lean();

  if (!goldRates.length) {
    throw new OrderBuildError(
      "Gold rate is not configured",
    );
  }

  const currentGoldRate =
    goldRates[0];

  /**
   * ==========================================================
   * TOTALS
   * ==========================================================
   */

  let completeCartTotal = 0;

  let totalProductMrp = 0;

  let totalProductDiscount = 0;

  let amountPayableNow = 0;

  let hasMadeToOrder = false;

  const orderProducts = [];

  /**
   * ==========================================================
   * ORDER LINES
   * ==========================================================
   */

  for (
    const cartItem of cartItems
  ) {
    const product =
      productMap.get(
        String(
          cartItem.productId,
        ),
      );

    if (!product) {
      throw new OrderBuildError(
        `Product ${cartItem.productId} is no longer available`,
      );
    }

    /**
     * Quantity
     */

    const quantity =
      Math.max(
        1,
        Math.floor(
          toNumber(
            cartItem.quantity,
            1,
          ),
        ),
      );

    /**
     * Gold rate
     */

    const goldrate =
      String(
        product?.gold?.type,
      ).toLowerCase() ===
      "k22"
        ? currentGoldRate?.k22
        : currentGoldRate?.k18;

    if (
      !Number.isFinite(
        Number(goldrate),
      )
    ) {
      throw new OrderBuildError(
        `Gold rate is unavailable for ${product.productName}`,
      );
    }

    /**
     * ========================================================
     * PRICE CALCULATION
     * ========================================================
     */

    let priceInfo;

    try {
      priceInfo =
        calculatePrice(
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
    } =
      priceInfo || {};

    if (
      !Number.isFinite(
        Number(sellingPrice),
      ) ||
      !Number.isFinite(
        Number(totalPrice),
      )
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

    /**
     * ========================================================
     * LINE TOTALS
     * ========================================================
     */

    const lineTotal =
      Number(sellingPrice) *
      quantity;

    const lineMrpTotal =
      Number(totalPrice) *
      quantity;

    const lineDiscount =
      Math.max(
        0,
        lineMrpTotal -
          lineTotal,
      );

    completeCartTotal +=
      lineTotal;

    totalProductMrp +=
      lineMrpTotal;

    totalProductDiscount +=
      lineDiscount;

    /**
     * ========================================================
     * ORDER TYPE
     * ========================================================
     */

    const orderType =
      product?.gold?.orderType ===
      READY_TO_SHIP
        ? READY_TO_SHIP
        : MADE_TO_ORDER;

    const isMadeToOrder =
      orderType ===
      MADE_TO_ORDER;

    if (isMadeToOrder) {
      hasMadeToOrder = true;
    }

    /**
     * ========================================================
     * PAYMENT OPTION
     * ========================================================
     */

    const paymentOption =
      normalizePaymentOption(
        cartItem.paymentOption,
      );

    let itemPayableNow;

    /**
     * Ready-to-ship:
     * always 100%.
     *
     * Made-to-order:
     * FULL = 100%
     * otherwise = 50%
     */

    if (
      !isMadeToOrder ||
      paymentOption === "FULL"
    ) {
      itemPayableNow =
        lineTotal;
    } else {
      itemPayableNow =
        lineTotal / 2;
    }

    itemPayableNow =
      Math.max(
        0,
        Number(
          itemPayableNow,
        ),
      );

    amountPayableNow +=
      itemPayableNow;

    /**
     * ========================================================
     * ORDER PRODUCT
     * ========================================================
     */

    orderProducts.push({
      productId:
        product._id,

      productName:
        product.productName,

      quantity,

      totalPrice:
        lineTotal,

      sellingPrice:
        Number(
          sellingPrice,
        ),

      discount:
        Number(
          discountPercentage,
        ) || 0,

      orderType,

      totalWeight:
        toNumber(
          product?.pricing
            ?.totalWeight
            ?.value,
        ) * quantity,

      stoneCharges:
        toNumber(
          product?.pricing
            ?.stoneCharges
            ?.value,
        ) * quantity,

      makingCharges:
        toNumber(
          makingCharges,
        ) * quantity,

      gst:
        toNumber(gst) *
        quantity,

      adPaymentAmount:
        itemPayableNow,

      pendingAmount:
        Math.max(
          0,
          lineTotal -
            itemPayableNow,
        ),

      selectedPaymentType:
        isMadeToOrder
          ? paymentOption ===
            "FULL"
            ? "FULL"
            : "ADVANCE"
          : "FULL",
    });
  }

  /**
   * ==========================================================
   * FINAL TOTALS
   * ==========================================================
   */

  const grandTotal =
    Math.max(
      0,
      Number(
        completeCartTotal,
      ),
    );

  amountPayableNow =
    Math.max(
      0,
      Number(
        amountPayableNow,
      ),
    );

  const discount =
    Math.max(
      0,
      Number(
        totalProductDiscount,
      ),
    );

  const pendingAmount =
    Math.max(
      0,
      grandTotal -
        amountPayableNow,
    );

  /**
   * If ANY item is made-to-order,
   * the order is treated as
   * Made to orders.
   */

  const orderType =
    hasMadeToOrder
      ? MADE_TO_ORDER
      : READY_TO_SHIP;

  /**
   * ==========================================================
   * RETURN ORDER FIELDS
   * ==========================================================
   *
   * advancePaid and paidAmount are intentionally NOT set.
   *
   * Bank transfer is unpaid until admin verification.
   */

  return {
    products:
      orderProducts,

    orderType,

    billingAddress:
      normalizedBillingAddress,

    shippingAddress:
      normalizedShippingAddress,

    panImage:
      typeof panImage ===
      "string"
        ? panImage
        : "",

    panNumber:
      typeof panNumber ===
      "string"
        ? panNumber
        : "",

    gstIN:
      typeof gstIN ===
      "string"
        ? gstIN
        : "",

    companyName:
      typeof companyName ===
      "string"
        ? companyName
        : "",

    goldRate18k:
      Number(
        currentGoldRate?.k18,
      ) || 0,

    goldRate22k:
      Number(
        currentGoldRate?.k22,
      ) || 0,

    total:
      totalProductMrp,

    subTotal:
      grandTotal,

    couponCode:
      couponCode || "",

    discount,

    shippingRate: 0,

    gst:
      orderProducts.reduce(
        (sum, item) =>
          sum +
          toNumber(item.gst),
        0,
      ),

    grandTotal,

    pendingAmount,

    termsAndCondition:
      Boolean(
        termsAndCondition,
      ),

    /**
     * The controller removes this from orderFields
     * and stores it as:
     *
     * bankTransfer.amountExpected
     */

    amountPayableNow,
  };
}
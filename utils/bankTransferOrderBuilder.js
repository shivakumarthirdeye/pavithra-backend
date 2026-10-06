import mongoose from "mongoose";

import Cart from "../models/userModels/cartModel.js";
import Product from "../models/adminModels/productModel.js";
import GoldRate from "../models/adminModels/goldRateModel.js";

import {
  calculatePrice,
} from "../controller/userController/products.js";

/**
 * Order type values.
 *
 * These MUST match the enum in models/commonModel/orderModel.js:
 *   ['Made to orders', 'Ready to ship orders']
 */
const MADE_TO_ORDER = "Made to orders";
const READY_TO_SHIP = "Ready to ship orders";

/**
 * Convert a value to a positive number.
 */
const toNumber = (value, fallback = 0) => {
  const number = Number(value);

  return Number.isFinite(number) ? number : fallback;
};

/**
 * Normalize payment option coming from the RN cart.
 *
 * The app may send values such as:
 * ADVANCE
 * FULL
 * advance
 * full
 * 50%
 * 100%
 */
const normalizePaymentOption = (value) => {
  const option = String(value ?? "")
    .trim()
    .toUpperCase();

  if (
    option === "FULL" ||
    option === "FULL_PAYMENT" ||
    option === "100%" ||
    option === "FULLPAYMENT"
  ) {
    return "FULL";
  }

  if (
    option === "ADVANCE" ||
    option === "50%" ||
    option === "50_PERCENT" ||
    option === "50_PERCENT_ADVANCE"
  ) {
    return "ADVANCE";
  }

  return null;
};

/**
 * Convert the address shape sent by the RN app into the
 * same address shape stored in existing orders.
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
    pincode: String(address.pincode ?? "").trim(),
    phone: String(address.phone ?? "").trim(),
    email: String(address.email ?? "").trim(),
  };
};

/**
 * Build an order completely from the user's CURRENT cart.
 *
 * IMPORTANT:
 * Client supplied prices are deliberately ignored.
 *
 * Prices are calculated from:
 *   Cart -> Product -> current GoldRate -> calculatePrice()
 *
 * This prevents a modified RN request from changing the amount
 * that the server expects the customer to transfer.
 */
export async function buildOrderFromCart(req) {
  const userId = req.user?._id;

  if (!userId) {
    throw new Error("User authentication is required");
  }

  if (!mongoose.Types.ObjectId.isValid(userId)) {
    throw new Error("Invalid user id");
  }

  /**
   * ------------------------------------------------------------
   * REQUEST DATA
   * ------------------------------------------------------------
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
   * ------------------------------------------------------------
   * VALIDATE CART
   * ------------------------------------------------------------
   */

  const cartItems = await Cart.find({
    userId,
  }).lean();

  if (!cartItems.length) {
    throw new Error("Your cart is empty");
  }

  /**
   * ------------------------------------------------------------
   * LOAD PRODUCTS
   * ------------------------------------------------------------
   */

  const productIds = cartItems
    .map((item) => item.productId)
    .filter((id) => id !== undefined && id !== null);

  const products = await Product.find({
    _id: { $in: productIds },
  }).lean();

  const productMap = new Map(
    products.map((product) => [
      String(product._id),
      product,
    ])
  );

  /**
   * ------------------------------------------------------------
   * LOAD CURRENT GOLD RATE
   * ------------------------------------------------------------
   */

  const goldRates = await GoldRate.find().lean();

  if (!goldRates.length) {
    throw new Error("Gold rate is not configured");
  }

  const currentGoldRate = goldRates[0];

  /**
   * ------------------------------------------------------------
   * BUILD ORDER PRODUCTS
   * ------------------------------------------------------------
   */

  let completeCartTotal = 0;
  let totalProductMrp = 0;
  let totalProductDiscount = 0;

  let amountPayableNow = 0;

  let hasMadeToOrder = false;
  let hasReadyToShip = false;

  const orderProducts = [];

  for (const cartItem of cartItems) {
    const product = productMap.get(
      String(cartItem.productId)
    );

    if (!product) {
      throw new Error(
        `Product ${cartItem.productId} is no longer available`
      );
    }

    const quantity = Math.max(
      1,
      Math.floor(
        toNumber(cartItem.quantity, 1)
      )
    );

    /**
     * Select the current gold rate based on the
     * product's gold type.
     */
    const goldrate =
      String(product?.gold?.type).toLowerCase() === "k22"
        ? currentGoldRate?.k22
        : currentGoldRate?.k18;

    if (!Number.isFinite(Number(goldrate))) {
      throw new Error(
        `Gold rate is unavailable for ${product.productName}`
      );
    }

    /**
     * SAME calculation used by the existing
     * product/cart backend.
     */
    const {
      totalPrice,
      sellingPrice,
      discountPercentage,
      makingCharges,
      gst,
    } = calculatePrice(
      product.pricing,
      product.discount,
      Number(goldrate)
    );

    const lineTotal =
      Number(sellingPrice) * quantity;

    const lineMrpTotal =
      Number(totalPrice) * quantity;

    const lineDiscount =
      Math.max(
        0,
        lineMrpTotal - lineTotal
      );

    completeCartTotal += lineTotal;
    totalProductMrp += lineMrpTotal;
    totalProductDiscount += lineDiscount;

    /**
     * ----------------------------------------------------------
     * PAYMENT OPTION
     * ----------------------------------------------------------
     *
     * Ready-to-ship:
     *     Always full payment.
     *
     * Made-to-order:
     *     Default = 50% advance.
     *
     * If the cart explicitly contains FULL payment for an
     * MTO item, use full payment.
     */

    const orderType =
      product?.gold?.orderType ===
      READY_TO_SHIP
        ? READY_TO_SHIP
        : MADE_TO_ORDER;

    const isMadeToOrder =
      orderType === MADE_TO_ORDER;

    if (isMadeToOrder) {
      hasMadeToOrder = true;
    } else {
      hasReadyToShip = true;
    }

    const paymentOption =
      normalizePaymentOption(
        cartItem.paymentOption
      );

    let itemPayableNow;

    if (!isMadeToOrder) {
      /**
       * Ready-to-ship must be paid in full.
       */
      itemPayableNow = lineTotal;
    } else if (paymentOption === "FULL") {
      /**
       * Explicit full payment.
       */
      itemPayableNow = lineTotal;
    } else {
      /**
       * MTO default / ADVANCE = 50%.
       */
      itemPayableNow = lineTotal / 2;
    }

    itemPayableNow = Math.max(
      0,
      Number(itemPayableNow)
    );

    amountPayableNow += itemPayableNow;

    /**
     * Product-level payment information.
     */
    const productPendingAmount =
      Math.max(
        0,
        lineTotal - itemPayableNow
      );

    orderProducts.push({
      productId: product._id,
      productName: product.productName,

      quantity,

      totalPrice: lineTotal,

      sellingPrice: Number(sellingPrice),

      discount: Number(discountPercentage) || 0,

      orderType,

      totalWeight:
        toNumber(
          product?.pricing?.totalWeight?.value
        ) * quantity,

      stoneCharges:
        toNumber(
          product?.pricing?.stoneCharges?.value
        ) * quantity,

      makingCharges:
        toNumber(makingCharges) * quantity,

      gst:
        toNumber(gst) * quantity,

      /**
       * Bank-transfer order is initially awaiting
       * admin verification, so this is the amount
       * expected for this product.
       */
      adPaymentAmount:
        itemPayableNow,

      pendingAmount:
        productPendingAmount,

      selectedPaymentType:
        isMadeToOrder
          ? paymentOption === "FULL"
            ? "FULL"
            : "ADVANCE"
          : "FULL",

      paymentOption:
        cartItem.paymentOption,
    });
  }

  /**
   * ------------------------------------------------------------
   * FINAL TOTALS
   * ------------------------------------------------------------
   */

  const grandTotal =
    Math.max(
      0,
      Number(completeCartTotal)
    );

  amountPayableNow =
    Math.max(
      0,
      Number(amountPayableNow)
    );

  const discount =
    Math.max(
      0,
      Number(totalProductDiscount)
    );

  /**
   * Ready-to-ship + MTO full total.
   *
   * The bank transfer amount expected now is separate.
   */
  const advancePaid =
    amountPayableNow < grandTotal
      ? amountPayableNow
      : 0;

  const pendingAmount =
    Math.max(
      0,
      grandTotal - amountPayableNow
    );

  /**
   * Determine order type.
   *
   * The Order schema enum is:
   *   'Made to orders', 'Ready to ship orders'
   */
  let orderType;

  if (
    hasMadeToOrder &&
    hasReadyToShip
  ) {
    /**
     * Mixed orders don't have a dedicated schema enum.
     *
     * Use Made to orders because the order contains
     * MTO payment handling.
     */
    orderType = MADE_TO_ORDER;
  } else if (hasMadeToOrder) {
    orderType = MADE_TO_ORDER;
  } else {
    orderType = READY_TO_SHIP;
  }

  /**
   * ------------------------------------------------------------
   * ADDRESSES
   * ------------------------------------------------------------
   */

  const normalizedBillingAddress =
    normalizeAddress(
      billingAddress
    );

  const normalizedShippingAddress =
    normalizeAddress(
      shippingAddress || billingAddress
    );

  if (!normalizedBillingAddress) {
    throw new Error(
      "Billing address is required"
    );
  }

  /**
   * ------------------------------------------------------------
   * RETURN ORDER FIELDS
   * ------------------------------------------------------------
   *
   * bankTransferController.js will remove
   * amountPayableNow before creating the Order.
   */

  return {
    products: orderProducts,

    orderType,

    billingAddress:
      normalizedBillingAddress,

    shippingAddress:
      normalizedShippingAddress,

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

    /**
     * Existing order fields.
     */
    goldRate18k:
      Number(currentGoldRate?.k18) || 0,

    goldRate22k:
      Number(currentGoldRate?.k22) || 0,

    total:
      totalProductMrp,

    subTotal:
      grandTotal,

    couponCode:
      couponCode || "",

    discount,

    shippingRate: 0,

    gst: orderProducts.reduce(
      (sum, item) =>
        sum + toNumber(item.gst),
      0
    ),

    grandTotal,

    advancePaid,

    pendingAmount,

    paidAmount:
      amountPayableNow,

    termsAndCondition:
      Boolean(termsAndCondition),

    /**
     * This is deliberately returned separately.
     * bankTransferController stores it as:
     *
     * bankTransfer.amountExpected
     */
    amountPayableNow,
  };
}
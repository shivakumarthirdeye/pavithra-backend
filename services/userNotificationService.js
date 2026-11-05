// services/userNotificationService.js
//
// One place that knows the wording of every customer notification.
// Call notifyOrderEvent(...) from the order / payment code.

import UserNotification from "../models/userModels/userNotificationModel.js";
import User from "../models/userModels/user_model.js";
import mongoose from "mongoose";
import { getFirebaseMessaging } from "../notifyRate.js";

const formatMoney = (amount, currency = "INR") =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(Number(amount) || 0);

// ctx = { orderNo, product, amount, currency, percent, days }
export const TEMPLATES = {
  order_confirmed: (ctx) => ({
    title: "Order Confirmed",
    message: `Your order #${ctx.orderNo} for ${ctx.product} has been confirmed.`,
  }),
  order_shipped: (ctx) => ({
    title: "Order Shipped",
    message: `Your ${ctx.product} (Order #${ctx.orderNo}) has been shipped and is on its way.`,
  }),
  order_delivered: (ctx) => ({
    title: "Order Delivered",
    message: `Your ${ctx.product} (Order #${ctx.orderNo}) has been delivered.`,
  }),
  payment_verified: (ctx) => ({
    title: "Payment Verified",
    message:
      ctx.amount != null
        ? `Your payment of ${formatMoney(ctx.amount, ctx.currency)} for Order #${ctx.orderNo} has been successfully verified.`
        : `Your payment for Order #${ctx.orderNo} has been successfully verified.`,
  }),
  advance_payment: (ctx) => ({
    title: "Advance Payment Completed",
    message: `Your ${ctx.percent || 50}% advance payment of ${formatMoney(ctx.amount, ctx.currency)} for Order #${ctx.orderNo} has been verified.`,
  }),
  payment_failed: (ctx) => ({
    title: "Payment Verification Failed",
    message: `Your payment confirmation for Order #${ctx.orderNo} could not be verified. Please re-upload.`,
  }),
  product_ready: (ctx) => ({
    title: "Product Ready",
    message: `Your ${ctx.product} (Order #${ctx.orderNo}) is ready.`,
  }),
  production_started: (ctx) => ({
    title: "Product Ready", // matches the design; rename if you prefer
    message: `Production has started for your ${ctx.product} (Order #${ctx.orderNo}). Minimum ${ctx.days || 25} days production time.`,
  }),
};

/**
 * Send a push notification to every registered device of one customer.
 * Never throws: a push problem must never break an order or payment.
 */
async function sendPushToUser({ userId, title, body, data = {} }) {
  try {
    if (!userId) return;

    const idString = String(userId);
    const id = /^[a-f\d]{24}$/i.test(idString)
      ? new mongoose.Types.ObjectId(idString)
      : userId;

    // raw collection read, same way notifyRate.js reads fcmTokens
    const user = await User.collection.findOne(
      { _id: id },
      { projection: { fcmTokens: 1 } }
    );

    const tokens = [
      ...new Set(
        (user?.fcmTokens || [])
          .map((item) => (typeof item === "string" ? item : item?.token))
          .filter(Boolean)
      ),
    ];

    if (!tokens.length) return; // user has no registered device

    // FCM data values must all be strings
    const stringData = Object.fromEntries(
      Object.entries(data).map(([k, v]) => [k, String(v ?? "")])
    );

    const messaging = getFirebaseMessaging();
    const response = await messaging.sendEachForMulticast({
      tokens,
      notification: { title, body },
      data: stringData,
      android: {
        priority: "high",
        notification: { channelId: "default" },
      },
      apns: {
        payload: { aps: { sound: "default" } },
      },
    });

    console.log(
      `[user-notification] push to user ${idString}: ${response.successCount} successful, ${response.failureCount} failed.`
    );
  } catch (err) {
    console.error("[user-notification] push failed:", err.message);
  }
}

/**
 * Create one notification for one customer (saved in the app + push).
 * Never throws: a notification problem must never break an order or payment.
 */
export async function createUserNotification({ userId, type, title, message, orderNo }) {
  let saved = null;

  try {
    saved = await UserNotification.create({
      userId,
      type,
      title,
      message,
      data: orderNo ? { orderId: String(orderNo) } : undefined,
    });
  } catch (err) {
    console.error("[user-notification] failed to create:", err.message);
  }

  // push is sent even if saving the in-app notification failed
  await sendPushToUser({
    userId,
    title,
    body: message,
    data: {
      type: "order_update",
      notificationType: type,
      orderId: orderNo ? String(orderNo) : "",
    },
  });

  return saved;
}

// What the customer sees in front of the order number, e.g. "#PJ10245".
// Set to "" if your app shows plain numbers like "#10245".
const ORDER_PREFIX = "PJ";

// Built from orderModel.js: _id (Number), userId, products[].productName
function describeOrder(order) {
  const names = (order.products || [])
    .map((p) => p.productName)
    .filter(Boolean);

  return {
    userId: order.userId?._id ?? order.userId, // works populated or not
    orderNo: `${ORDER_PREFIX}${order._id}`,
    product:
      names.length > 1 ? `${names[0]} +${names.length - 1} more` : names[0] || "order",
    currency: "INR", // your order model has no currency field
  };
}

// ---------------------------------------------------------------------
// Which admin status change creates which customer notification.
// Matches utils/madeToOrderStatus.js (FLOW + LEGACY names).
// ---------------------------------------------------------------------

// Ready-to-ship orders
const READY_TO_SHIP_MAP = {
  CONFIRMED: "order_confirmed",
  SHIPPED: "order_shipped",
  DELIVERED: "order_delivered",
};

// Made-to-order flow
const MADE_TO_ORDER_MAP = {
  "NEW ORDER PLACED": "order_confirmed",
  "50% ADVANCE PAID": "advance_payment",
  "PRODUCT READY": "product_ready", // use "production_started" for the "Production has started..." text
  "FULL PAYMENT RECEIVED": "payment_verified",
  "OUT FOR DELIVERY": "order_shipped",
  DELIVERED: "order_delivered",
  // CANCELLED: no customer notification yet
};

// old names still saved in the DB / possibly still sent by the admin panel
const LEGACY = {
  CONFIRMED: "50% ADVANCE PAID",
  "READY TO SHIP": "PRODUCT READY",
  SHIPPED: "OUT FOR DELIVERY",
};

/**
 * Returns the notification type for a status change, or null if none.
 *   notificationTypeForStatus("SHIPPED", "Ready to ship orders") -> "order_shipped"
 *   notificationTypeForStatus("PRODUCT READY", "Made to orders") -> "product_ready"
 */
export function notificationTypeForStatus(status, orderType) {
  if (status === "NEW" || status === "PROCESSING") return null; // initial states

  if (orderType === "Made to orders") {
    return MADE_TO_ORDER_MAP[status] || MADE_TO_ORDER_MAP[LEGACY[status]] || null;
  }
  return READY_TO_SHIP_MAP[status] || null;
}

/**
 * await notifyOrderEvent("order_shipped", order);
 * await notifyOrderEvent("payment_verified", order, { amount: 124500 });
 * await notifyOrderEvent("advance_payment", order, { amount: 142500, percent: 50 });
 * await notifyOrderEvent("production_started", order, { days: 25 });
 */
export async function notifyOrderEvent(type, order, extra = {}) {
  // Wrapped completely: no matter what goes wrong here, it must never
  // affect the order / payment / admin code that called it.
  try {
    const template = TEMPLATES[type];
    if (!template) {
      console.error(`[user-notification] unknown type "${type}"`);
      return null;
    }
    const base = describeOrder(order);

    // advance payment: default the amount to what the order says was paid up front
    const defaults =
      type === "advance_payment" && order.advancePaid != null
        ? { amount: order.advancePaid }
        : {};

    const { title, message } = template({ ...base, ...defaults, ...extra });
    return await createUserNotification({
      userId: base.userId,
      type,
      title,
      message,
      orderNo: base.orderNo,
    });
  } catch (err) {
    console.error("[user-notification] notifyOrderEvent failed:", err.message);
    return null;
  }
}
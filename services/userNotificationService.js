
import UserNotification from "../models/userModels/userNotificationModel.js";
import User from "../models/userModels/user_model.js";
import mongoose from "mongoose";
import { getFirebaseMessaging } from "../notifyRate.js";

// -----------------------------------------------------
// CUSTOMER NOTIFICATION TEMPLATES
// -----------------------------------------------------

export const TEMPLATES = {
  order_confirmed: (ctx) => ({
    title: "Order Confirmed",
    message: `Your order #${ctx.orderNo} for ${ctx.product} has been confirmed.`,
  }),

  order_processing: (ctx) => ({
    title: "Order Processing",
    message: `Your order #${ctx.orderNo} is now being processed.`,
  }),

  order_shipped: (ctx) => ({
    title: "Order Shipped",
    message: `Your ${ctx.product} (Order #${ctx.orderNo}) has been shipped and is on its way.`,
  }),

  order_out_for_delivery: (ctx) => ({
    title: "Order Out for Delivery",
    message: `Your ${ctx.product} (Order #${ctx.orderNo}) is out for delivery.`,
  }),

  order_delivered: (ctx) => ({
    title: "Order Delivered",
    message: `Your ${ctx.product} (Order #${ctx.orderNo}) has been delivered.`,
  }),

  payment_verified: (ctx) => ({
    title: "Payment Verified",
    message: `Your full payment for Order #${ctx.orderNo} has been successfully verified.`,
  }),

  advance_payment: (ctx) => ({
    title: "Advance Payment Completed",
    message: `Your ${ctx.percent || 50}% advance payment for Order #${ctx.orderNo} has been verified.`,
  }),

  payment_failed: (ctx) => ({
    title: "Payment Verification Failed",
    message: `Your payment confirmation for Order #${ctx.orderNo} could not be verified. Please re-upload your payment proof.`,
  }),

  product_ready: (ctx) => ({
    title: "Product Ready",
    message: `Your ${ctx.product} (Order #${ctx.orderNo}) is ready.`,
  }),

  production_started: (ctx) => ({
    title: "Production Started",
    message: `Production has started for your ${ctx.product} (Order #${ctx.orderNo}). Minimum ${ctx.days || 25} days production time.`,
  }),
};

// -----------------------------------------------------
// SEND FIREBASE PUSH NOTIFICATION
// -----------------------------------------------------

async function sendPushToUser({
  userId,
  title,
  body,
  data = {},
}) {
  try {
    if (!userId) {
      console.warn("[user-notification] Missing customer userId.");
      return;
    }

    const idString = String(userId);

    const id = /^[a-f\d]{24}$/i.test(idString)
      ? new mongoose.Types.ObjectId(idString)
      : userId;

    const user = await User.collection.findOne(
      { _id: id },
      { projection: { fcmTokens: 1 } }
    );

    const tokens = [
      ...new Set(
        (Array.isArray(user?.fcmTokens) ? user.fcmTokens : [])
          .map((item) =>
            typeof item === "string" ? item : item?.token
          )
          .filter(Boolean)
      ),
    ];

    if (!tokens.length) {
      console.warn(
        `[user-notification] No FCM tokens found for user ${idString}`
      );
      return;
    }

    // Firebase data values must all be strings.
    const stringData = Object.fromEntries(
      Object.entries(data).map(([key, value]) => [
        key,
        String(value ?? ""),
      ])
    );

    const messaging = getFirebaseMessaging();

    const response = await messaging.sendEachForMulticast({
      tokens,
      notification: {
        title,
        body,
      },
      data: stringData,
      android: {
        priority: "high",
        notification: {
          channelId: "default",
        },
      },
      apns: {
        payload: {
          aps: {
            sound: "default",
          },
        },
      },
    });

    console.log(
      `[user-notification] Push to user ${idString}: ${response.successCount} successful, ${response.failureCount} failed.`
    );

    // Log Firebase errors without exposing FCM token values.
    response.responses.forEach((result, index) => {
      if (!result.success) {
        console.error(
          `[user-notification] FCM token ${index + 1} failed:`,
          result.error?.code || result.error?.message
        );
      }
    });

  } catch (err) {
    console.error(
      "[user-notification] Push failed:",
      err.message
    );
  }
}

// -----------------------------------------------------
// CREATE CUSTOMER NOTIFICATION
// -----------------------------------------------------

export async function createUserNotification({
  userId,
  type,
  title,
  message,
  orderNo,
  orderId,
}) {
  let saved = null;

  try {
    saved = await UserNotification.create({
      userId,
      type,
      title,
      message,

      // Store actual order database ID.
      data:
        orderId != null
          ? {
              orderId: String(orderId),
            }
          : undefined,
    });
  } catch (err) {
    console.error(
      "[user-notification] Failed to create notification:",
      err.message
    );
  }

  // Push delivery is independent of in-app notification saving.
  await sendPushToUser({
    userId,
    title,
    body: message,
    data: {
      type: "order_update",
      notificationType: type,
      orderId: orderId != null ? String(orderId) : "",
    },
  });

  return saved;
}

// -----------------------------------------------------
// CUSTOMER-FACING ORDER NUMBER
// -----------------------------------------------------

const ORDER_PREFIX = "PJ";

function describeOrder(order) {
  const names = (order.products || [])
    .map((product) => product.productName)
    .filter(Boolean);

  return {
    userId: order.userId?._id ?? order.userId,

    // Actual database ID for mobile navigation.
    orderId:
      order._id != null
        ? String(order._id)
        : null,

    // Display number for customer.
    orderNo: `${ORDER_PREFIX}${order._id}`,

    product:
      names.length > 1
        ? `${names[0]} +${names.length - 1} more`
        : names[0] || "order",

    currency: "INR",
  };
}

// -----------------------------------------------------
// ORDER STATUS NOTIFICATION MAPPING
// -----------------------------------------------------

const READY_TO_SHIP_MAP = {
  CONFIRMED: "order_confirmed",
  "READY TO SHIP": "order_processing",
  PROCESSING: "order_processing",
  SHIPPED: "order_out_for_delivery",
  DELIVERED: "order_delivered",
};

const MADE_TO_ORDER_MAP = {
  "NEW ORDER PLACED": "order_confirmed",
  "50% ADVANCE PAID": "advance_payment",
  "PRODUCTION STARTED": "production_started",
  "PRODUCT READY": "product_ready",
  "FULL PAYMENT RECEIVED": "payment_verified",
  "OUT FOR DELIVERY": "order_out_for_delivery",
  DELIVERED: "order_delivered",
};

const LEGACY = {
  CONFIRMED: "50% ADVANCE PAID",
  "READY TO SHIP": "PRODUCT READY",
  SHIPPED: "OUT FOR DELIVERY",
};

// -----------------------------------------------------
// GET NOTIFICATION TYPE FROM ORDER STATUS
// -----------------------------------------------------

export function notificationTypeForStatus(status, orderType) {
  if (status === "NEW") {
    return null;
  }

  // Check Made to Order first.
  if (/made.?to.?order|\bmto\b/i.test(orderType || "")) {
    return (
      MADE_TO_ORDER_MAP[status] ||
      MADE_TO_ORDER_MAP[LEGACY[status]] ||
      null
    );
  }

  if (status === "PROCESSING") {
    return "order_processing";
  }

  return READY_TO_SHIP_MAP[status] || null;
}

// -----------------------------------------------------
// MAIN ORDER NOTIFICATION FUNCTION
// -----------------------------------------------------

export async function notifyOrderEvent(type, order, extra = {}) {
  try {
    if (!order || order._id == null) {
      console.error(
        "[user-notification] Order or order._id is missing"
      );
      return null;
    }

    const template = TEMPLATES[type];

    if (!template) {
      console.error(
        `[user-notification] Unknown notification type "${type}"`
      );
      return null;
    }

    const base = describeOrder(order);

    const defaults =
      type === "advance_payment" && order.advancePaid != null
        ? { amount: order.advancePaid }
        : {};

    const { title, message } = template({
      ...base,
      ...defaults,
      ...extra,
    });

    console.log(
      `[user-notification] Triggered ${type} for order ${base.orderNo}`
    );

    return await createUserNotification({
      userId: base.userId,
      type,
      title,
      message,
      orderNo: base.orderNo,
      orderId: base.orderId,
    });

  } catch (err) {
    console.error(
      "[user-notification] notifyOrderEvent failed:",
      err.message
    );
    return null;
  }
}

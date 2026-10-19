// models/userModels/userNotificationModel.js
//
// Customer-facing notifications (shown in the mobile app).
// Separate from the admin notification models, which are untouched.

import mongoose from "mongoose";

export const USER_NOTIFICATION_TYPES = [
  "order_confirmed",
  "order_shipped",
  "order_delivered",
  "payment_verified",
  "advance_payment",
  "payment_failed",
  "production_started",
  "product_ready",
  "general",
];

const userNotificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User", // only used for populate(); change if your user model has another name
      required: true,
      index: true,
    },
    type: { type: String, enum: USER_NOTIFICATION_TYPES, required: true },
    title: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },
    isRead: { type: Boolean, default: false },
    data: {
      orderId: { type: String }, // order number shown to the customer, e.g. "PJ10245"
    },
  },
  { timestamps: true } // createdAt + updatedAt
);

userNotificationSchema.index({ userId: 1, createdAt: -1 });
userNotificationSchema.index({ userId: 1, isRead: 1 });

// JSON shape the app expects:
// { id, type, title, message, createdAt, isRead, data: { orderId } }
userNotificationSchema.set("toJSON", {
  transform: (_doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    delete ret.userId;
    delete ret.updatedAt;
    return ret;
  },
});

export default mongoose.model("UserNotification", userNotificationSchema);
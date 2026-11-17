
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
      ref: "User",
      required: true,
      index: true,
    },

    type: {
      type: String,
      enum: USER_NOTIFICATION_TYPES,
      required: true,
    },

    title: {
      type: String,
      required: true,
      trim: true,
    },

    message: {
      type: String,
      required: true,
      trim: true,
    },

    isRead: {
      type: Boolean,
      default: false,
    },

    data: {
      // Actual order._id, converted to a string for the mobile app.
      orderId: {
        type: String,
      },
    },
  },
  {
    timestamps: true,
  }
);

userNotificationSchema.index({
  userId: 1,
  createdAt: -1,
});

userNotificationSchema.index({
  userId: 1,
  isRead: 1,
});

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

export default mongoose.model(
  "UserNotification",
  userNotificationSchema
);

import { model, Schema } from "mongoose";

const notificationSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    title: {
      type: String
    },
    message: {
      type: String,
    },
    orderId: {
      type: Number
    },
    orderType: {
      type: String,
      enum: ['Made to orders', 'Ready to ship orders']
    },
    isRead: {
      type: Boolean,
      default: false,
    },
    receiver: {
      type: String,
    }
  }, { timestamps: true }
);

const Notification = model("notification", notificationSchema);
export default Notification;
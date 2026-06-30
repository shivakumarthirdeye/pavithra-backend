import mongoose, { Schema } from "mongoose";



const notificationSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "user",
    },
    title: {
      type: String
    },
    message: {
      type: String,
    },
    orderId: {
      type: Number,
      ref: "order"
    },
    notificationType: {
      type: String,
      enum: ["ORDER"]
    },
    isRead: {
      type: Boolean,
      default: false,
    },
    receiver: {
      type: String,
      enum: ["admin", "user"]
    },
    orderType: {
      type: String,
      enum: ['Made to orders', 'Ready to ship orders']
    },
    isMutlipleOrder: {
      type: Boolean,
      default: false
    }
  },
  { timestamps: true }
);


const Notification = mongoose.model('Notification', notificationSchema)
export default Notification
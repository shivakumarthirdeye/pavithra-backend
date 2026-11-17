import Cart from "../models/userModels/cartModel.js";
import User from "../models/userModels/user_model.js";
import Notification from "../models/adminModels/notificationModel.js";
import { broadcast } from "../config/websocket.js";
import { sendConfirmationEmail } from "../services/emailService.js";
import { publisSNSForOrder } from "./publisSNSForOrder.js";

export const runPostOrderSteps = async ({ order, userId }) => {
  let user = null;

  try {
    user = await User.findById(userId);
  } catch (err) {
    console.error("[bank-transfer] user lookup failed", err);
  }

  const fullName = `${user?.firstName ?? ""} ${user?.lastName ?? ""}`.trim();

  // ---------------------------------------------------------
  // 1. CREATE ADMIN ORDER NOTIFICATION
  //    Same notification flow used by HDFC / Razorpay
  // ---------------------------------------------------------
  try {
    const notification = await Notification.create({
      userId,
      title: "Order created",
      message: `please check the order created by ${fullName}`.trim(),
      orderId: order?._id,
      notificationType: "ORDER",
      receiver: "admin",
      orderType: order?.orderType,
      isMutlipleOrder: order?.isMutlipleOrder,
    });

    await broadcast({
      type: "admin-notification",
      data: notification,
    });
  } catch (err) {
    console.error(
      "[bank-transfer] admin notification failed",
      err
    );
  }

  // ---------------------------------------------------------
  // 2. SEND ORDER CONFIRMATION EMAIL
  // ---------------------------------------------------------
  try {
    await sendConfirmationEmail(order, fullName);
  } catch (err) {
    console.error(
      "[bank-transfer] confirmation email failed",
      err
    );
  }

  // ---------------------------------------------------------
  // 3. SEND SMS
  // ---------------------------------------------------------
  try {
    if (user?.phone) {
      await publisSNSForOrder(user.phone, fullName);
    }
  } catch (err) {
    console.error("[bank-transfer] SMS failed", err);
  }

  // ---------------------------------------------------------
  // 4. CLEAR ORDERED ITEMS FROM USER CART
  //    Only products that were actually ordered are removed,
  //    so a Buy Now does not wipe the rest of the cart.
  // ---------------------------------------------------------
  try {
    const orderedProductIds = (order?.products ?? [])
      .map((item) => item?.productId)
      .filter(Boolean);

    if (orderedProductIds.length > 0) {
      await Cart.deleteMany({
        userId,
        productId: { $in: orderedProductIds },
      });
    }
  } catch (err) {
    console.error("[bank-transfer] clear cart failed", err);
  }
};
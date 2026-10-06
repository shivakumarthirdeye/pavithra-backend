/*
 * Path: pavithra-backend/utils/bankTransferPostOrder.js
 *
 * Runs the same post-order steps your HDFC success handler runs.
 * Every step is isolated so a failure never cancels the saved order.
 */

import Cart from "../models/userModels/cartModel.js";

// ADAPT 1: import the SAME email function controller/userController/order.js
// uses after a successful HDFC payment, e.g.
// import { sendOrderConfirmationEmail } from "../utils/orderMail.js";

export const runPostOrderSteps = async ({ order, userId }) => {
    // 1. Confirmation email
    try {
        // ADAPT 2: call exactly what the HDFC flow calls, e.g.
        // await sendOrderConfirmationEmail(order);
    } catch (err) {
        console.error("[bank-transfer] confirmation email failed", err);
    }

    // 2. Clear the user's cart (same model the builder reads from)
    try {
        await Cart.deleteMany({ userId });
    } catch (err) {
        console.error("[bank-transfer] clear cart failed", err);
    }
};
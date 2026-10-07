/*
 * Path: pavithra-backend/utils/bankTransferPostOrder.js
 * Same post-order steps as the HDFC success handler:
 * confirmation email, SMS, clear cart. Each step is isolated.
 */

import Cart from "../models/userModels/cartModel.js";
import User from "../models/userModels/user_model.js";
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

    try {
        await sendConfirmationEmail(order, fullName);
    } catch (err) {
        console.error("[bank-transfer] confirmation email failed", err);
    }

    try {
        if (user?.phone) {
            await publisSNSForOrder(user.phone, fullName);
        }
    } catch (err) {
        console.error("[bank-transfer] SMS failed", err);
    }

    try {
        await Cart.deleteMany({ userId });
    } catch (err) {
        console.error("[bank-transfer] clear cart failed", err);
    }
};
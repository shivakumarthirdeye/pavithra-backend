
import { broadcast } from "../../config/websocket.js";
import Notification from "../../models/adminModels/notificationModel.js";
import Order from "../../models/commonModel/orderModel.js";
import User from "../../models/userModels/user_model.js";
import CustomError from "../../utils/customError.js";
import { notifyOrderEvent } from "../../services/userNotificationService.js";

const round2 = (n) =>
    Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/* ======================================================
   GET REMAINING AMOUNT
====================================================== */

export const getOrderPendingAmount = (order) => {
    if (/fully\s*paid/i.test(String(order?.payment?.status ?? ""))) {
        return 0;
    }

    if (
        order?.isMutlipleOrder === true &&
        Array.isArray(order?.products)
    ) {
        const productsPending = order.products.reduce(
            (sum, item) => sum + Number(item?.pendingAmount ?? 0),
            0
        );

        if (productsPending > 0) {
            return round2(productsPending);
        }
    }

    const backendPending = Number(order?.pendingAmount ?? 0);

    if (backendPending > 0) {
        return round2(backendPending);
    }

    return round2(
        Math.max(
            0,
            Number(order?.grandTotal ?? 0) -
                Number(order?.paidAmount ?? 0)
        )
    );
};

/* ======================================================
   MARK ORDER FULLY PAID
   Called only after admin approves the remaining receipt.
====================================================== */

const markOrderFullyPaid = (order) => {
    const grandTotal = Number(order.grandTotal ?? 0);

    order.pendingAmount = 0;
    order.paidAmount = grandTotal;
    order.advancePaid = 0;

    if (Array.isArray(order.products)) {
        order.products.forEach((product) => {
            product.pendingAmount = 0;
            product.adPaymentAmount = 0;
        });

        order.markModified("products");
    }

    if (!order.payment) {
        order.payment = {};
    }

    order.payment.status = "Fully Paid";
    order.markModified("payment");
};

/* ======================================================
   REVERSAL HELPERS
   Used when an admin changes a VERIFIED remaining payment
   back to Pending or Rejected.
====================================================== */

const VERIFIED_STATUSES = ["VERIFIED", "APPROVED"];

// Razorpay / HDFC payments are confirmed by the gateway itself.
const GATEWAY_METHODS = ["RAZORPAY", "HDFC"];

const isVerifiedEntry = (entry) =>
    VERIFIED_STATUSES.includes(
        String(entry?.status ?? "").trim().toUpperCase()
    );

const productPrice = (product) =>
    Math.max(
        0,
        Number(product?.sellingPrice ?? product?.totalPrice ?? 0)
    );

/*
 * Which products carry the pending balance, and each one's share.
 * Made-to-order products carry it when the order has any; otherwise
 * all products share it. Shares follow the product price.
 */
const getBalanceShares = (products) => {
    const list = Array.isArray(products) ? products : [];

    const madeToOrder = list.filter(
        (product) => product?.orderType === "Made to orders"
    );

    const targets = madeToOrder.length ? madeToOrder : list;

    const total = targets.reduce(
        (sum, product) => sum + productPrice(product),
        0
    );

    return targets.map((product) => ({
        product,
        share:
            total > 0
                ? productPrice(product) / total
                : 1 / targets.length,
    }));
};

/*
 * Takes a verified remaining payment back out of the order totals and
 * re-opens the balance it had paid.
 *
 * NOTE: when the receipt was approved, per-product pending amounts were
 * set to 0 and the old values were not saved, so they are rebuilt here
 * by splitting the restored balance across products by price.
 */
const reopenOrderBalance = (order, amount) => {
    const grandTotal = round2(order.grandTotal ?? 0);

    const revisedPaid = round2(
        Math.max(0, Number(order.paidAmount ?? 0) - amount)
    );

    const restoredPending = round2(
        Math.max(0, grandTotal - revisedPaid)
    );

    order.paidAmount = revisedPaid;
    order.pendingAmount = restoredPending;
    order.advancePaid = revisedPaid;

    if (Array.isArray(order.products) && order.products.length) {
        order.products.forEach((product) => {
            product.pendingAmount = 0;
            product.adPaymentAmount = 0;
        });

        getBalanceShares(order.products).forEach(
            ({ product, share }) => {
                product.pendingAmount = round2(
                    restoredPending * share
                );
                product.adPaymentAmount = round2(
                    revisedPaid * share
                );
            }
        );

        order.markModified("products");
    }

    if (!order.payment) {
        order.payment = {};
    }

    order.payment.status =
        restoredPending <= 0.01
            ? "Fully Paid"
            : revisedPaid > 0.01
                ? "Ad Paid"
                : undefined;

    order.markModified("payment");
};

/* ======================================================
   CHECK REMAINING PAYMENTS SCHEMA
====================================================== */

const hasRemainingPaymentsField = () =>
    Boolean(Order.schema.path("remainingPayments"));

/* ======================================================
   USER:
   POST /api/user/orders/:id/remaining-payment/bank-transfer

   Submit receipt for remaining amount.
   Order is NOT marked paid until admin approves.
====================================================== */

export const submitRemainingBankTransfer = async (
    req,
    res,
    next
) => {
    try {
        const userId = req.user?._id;
        const { id } = req.params;

        const {
            amount,
            paymentMethod,
            receiptUrl,
            referenceNumber,
            remarks,
        } = req.body;

        if (!hasRemainingPaymentsField()) {
            return next(
                new CustomError(
                    "Order schema is missing the remainingPayments field",
                    500
                )
            );
        }

        const order = await Order.findOne({
            _id: id,
            userId,
        });

        if (!order) {
            return next(
                new CustomError("Order not found", 404)
            );
        }

        // Original order must already be confirmed.
        const orderConfirmed =
            order.status === "CHARGED" ||
            order.bankTransfer?.verificationStatus === "VERIFIED";

        if (!orderConfirmed) {
            return next(
                new CustomError(
                    "This order is not confirmed yet",
                    400
                )
            );
        }

        const pending = round2(getOrderPendingAmount(order));
        const amt = round2(amount);

        if (pending <= 0) {
            return next(
                new CustomError(
                    "Order is already fully paid",
                    400
                )
            );
        }

        if (
            typeof receiptUrl !== "string" ||
            !receiptUrl.trim() ||
            !Number.isFinite(amt) ||
            amt <= 0
        ) {
            return next(
                new CustomError(
                    "Invalid amount or receipt",
                    400
                )
            );
        }

        // Receipt amount must match the exact pending amount.
        if (Math.abs(amt - pending) > 0.01) {
            return next(
                new CustomError(
                    `Amount must match the remaining amount (${pending})`,
                    400
                )
            );
        }

        // Do not allow multiple receipts awaiting approval.
        const alreadyAwaiting = (
            order.remainingPayments || []
        ).some(
            (payment) =>
                payment.status === "PENDING_VERIFICATION"
        );

        if (alreadyAwaiting) {
            return next(
                new CustomError(
                    "A receipt for this order is already awaiting verification",
                    400
                )
            );
        }

        if (!["BANK_TRANSFER", "INTERNATIONAL_WIRE"].includes(paymentMethod)) {
            return next(
                new CustomError(
                    "Invalid payment method",
                    400
                )
            );
        }

        if (!Array.isArray(order.remainingPayments)) {
            order.remainingPayments = [];
        }

        order.remainingPayments.push({
            method: paymentMethod,
            amount: amt,
            receiptUrl: receiptUrl.trim(),
            referenceNumber: referenceNumber || undefined,
            remarks: remarks || undefined,
            status: "PENDING_VERIFICATION",
            submittedAt: new Date(),
        });

        // Save receipt without changing order payment totals.
        await order.save();

        // Notify admin about the submitted receipt.
        try {
            const user = await User.findById(userId);

            const notification = await Notification.create({
                userId,
                title: "Remaining payment receipt submitted",
                message: `Remaining payment receipt submitted for order ${order._id} by ${user?.firstName ?? ""} ${user?.lastName ?? ""}`,
                orderId: order._id,
                notificationType: "ORDER",
                receiver: "admin",
                isMutlipleOrder: order.isMutlipleOrder,
            });

            await broadcast({
                type: "admin-notification",
                data: notification,
            });
        } catch (notifyError) {
            console.error(
                "[remaining-payment] Notification failed:",
                notifyError
            );
        }

        return res.status(200).json({
            success: true,
            message: "Receipt submitted for verification",
            order,
        });
    } catch (error) {
        console.error(
            "[submitRemainingBankTransfer]",
            error
        );

        return next(
            new CustomError(
                error?.message || "Failed to submit receipt",
                500
            )
        );
    }
};

/* ======================================================
   ADMIN:
   PATCH /api/admin/orders/:id/remaining-payments/:paymentId

   Body:
   {
       "action": "APPROVE" | "REJECT" | "PENDING",
       "note": "Optional review note (required for REJECT)"
   }

   The admin can move a payment between Verified, Rejected and
   Pending verification at any time. Changing a VERIFIED payment
   takes its amount back out of the order totals first.
====================================================== */

export const reviewRemainingPayment = async (
    req,
    res,
    next
) => {
    try {
        const { id, paymentId } = req.params;

        const action = String(req.body?.action ?? "")
            .trim()
            .toUpperCase();

        const note =
            typeof req.body?.note === "string"
                ? req.body.note.trim()
                : "";

        if (!["APPROVE", "REJECT", "PENDING"].includes(action)) {
            return next(
                new CustomError("Invalid action", 400)
            );
        }

        if (action === "REJECT" && !note) {
            return next(
                new CustomError(
                    "Rejection reason is required",
                    400
                )
            );
        }

        const order = await Order.findById(id);

        if (!order) {
            return next(
                new CustomError("Order not found", 404)
            );
        }

        const entry = order.remainingPayments?.id(paymentId);

        if (!entry) {
            return next(
                new CustomError("Payment entry not found", 404)
            );
        }

        const nextStatus = {
            APPROVE: "VERIFIED",
            REJECT: "REJECTED",
            PENDING: "PENDING_VERIFICATION",
        }[action];

        const wasVerified = isVerifiedEntry(entry);

        const currentStatus = wasVerified
            ? "VERIFIED"
            : String(
                entry.status || "PENDING_VERIFICATION"
            );

        // Nothing to change.
        if (currentStatus === nextStatus) {
            return res.status(200).json({
                success: true,
                message: "Payment is already in this status",
                order,
            });
        }

        // Gateway payments are confirmed by Razorpay / HDFC themselves.
        if (
            GATEWAY_METHODS.includes(
                String(entry.method ?? "").toUpperCase()
            )
        ) {
            return next(
                new CustomError(
                    "Razorpay and HDFC payments are confirmed by the gateway and cannot be changed here",
                    400
                )
            );
        }

        // Take a verified payment back out of the order totals first.
        if (wasVerified) {
            reopenOrderBalance(order, round2(entry.amount));
        }

        if (nextStatus === "VERIFIED") {
            const pending = round2(
                getOrderPendingAmount(order)
            );

            if (pending <= 0) {
                return next(
                    new CustomError(
                        "Order is already fully paid. Change the other verified payment first.",
                        400
                    )
                );
            }

            const receiptAmount = round2(entry.amount);

            if (Math.abs(receiptAmount - pending) > 0.01) {
                return next(
                    new CustomError(
                        `Receipt amount does not match the pending amount (${pending})`,
                        400
                    )
                );
            }

            // Update order totals only after admin approval.
            markOrderFullyPaid(order);
        }

        entry.status = nextStatus;

        if (nextStatus === "PENDING_VERIFICATION") {
            entry.reviewNote = undefined;
            entry.reviewedAt = undefined;
        } else {
            entry.reviewNote = note || undefined;
            entry.reviewedAt = new Date();
        }

        await order.save();

        // Send customer notification only after the status change is saved.
        // The unchanged-status early return above prevents duplicate sends.
        if (nextStatus === "VERIFIED") {
            notifyOrderEvent("payment_verified", order).catch((error) => {
                console.error(
                    "[user-notification] remaining payment verified:",
                    error?.message
                );
            });
        } else if (nextStatus === "REJECTED") {
            notifyOrderEvent("payment_failed", order).catch((error) => {
                console.error(
                    "[user-notification] remaining payment rejected:",
                    error?.message
                );
            });
        }

        return res.status(200).json({
            success: true,
            message:
                nextStatus === "VERIFIED"
                    ? "Remaining payment verified successfully"
                    : nextStatus === "REJECTED"
                        ? "Remaining payment rejected"
                        : "Remaining payment returned to pending verification",
            order,
        });
    } catch (error) {
        console.error(
            "[reviewRemainingPayment]",
            error
        );

        return next(
            new CustomError(
                error?.message || "Failed to review payment",
                500
            )
        );
    }
};

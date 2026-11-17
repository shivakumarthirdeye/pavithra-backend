
import { broadcast } from "../../config/websocket.js";
import Notification from "../../models/adminModels/notificationModel.js";
import Order from "../../models/commonModel/orderModel.js";
import User from "../../models/userModels/user_model.js";
import CustomError from "../../utils/customError.js";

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
       "action": "APPROVE" | "REJECT",
       "note": "Optional review note"
   }
====================================================== */

export const reviewRemainingPayment = async (
    req,
    res,
    next
) => {
    try {
        const { id, paymentId } = req.params;
        const { action, note } = req.body;

        const order = await Order.findById(id);

        if (!order) {
            return next(
                new CustomError("Order not found", 404)
            );
        }

        const entry = order.remainingPayments?.id(paymentId);

        if (
            !entry ||
            entry.status !== "PENDING_VERIFICATION"
        ) {
            return next(
                new CustomError(
                    "Nothing to review",
                    400
                )
            );
        }

        if (action === "APPROVE") {
            const pending = round2(
                getOrderPendingAmount(order)
            );

            if (pending <= 0) {
                return next(
                    new CustomError(
                        "Order is already fully paid",
                        400
                    )
                );
            }

            const receiptAmount = round2(entry.amount);

            if (
                Math.abs(receiptAmount - pending) > 0.01
            ) {
                return next(
                    new CustomError(
                        `Receipt amount does not match the pending amount (${pending})`,
                        400
                    )
                );
            }

            // Update order totals only after admin approval.
            markOrderFullyPaid(order);

            entry.status = "VERIFIED";
        } else if (action === "REJECT") {
            // Rejection does not change payment totals.
            entry.status = "REJECTED";
        } else {
            return next(
                new CustomError(
                    "Invalid action",
                    400
                )
            );
        }

        entry.reviewNote =
            typeof note === "string" && note.trim()
                ? note.trim()
                : undefined;

        entry.reviewedAt = new Date();

        await order.save();

        return res.status(200).json({
            success: true,
            message:
                action === "APPROVE"
                    ? "Remaining payment verified successfully"
                    : "Remaining payment rejected",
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

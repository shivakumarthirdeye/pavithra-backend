import Order from "../../models/commonModel/orderModel.js";
import Setting from "../../models/commonModel/settingModel.js";
import User from "../../models/userModels/user_model.js";
import { notifyOrderEvent } from "../../services/userNotificationService.js";
import { buildOrderFromCart } from "../../utils/bankTransferOrderBuilder.js";
import { runPostOrderSteps } from "../../utils/bankTransferPostOrder.js";

/*
 * BANK TRANSFER FLOW
 *
 * USER:
 *  GET  /api/user/bank-transfer/details
 *  POST /api/user/bank-transfer/orders
 *  PATCH /api/user/bank-transfer/orders/:id/resubmit
 *  GET  /api/user/bank-transfer/orders/:id
 *  GET  /api/user/bank-transfer/orders
 *
 * ADMIN:
 *  PUT   /api/admin/bank-transfer/details
 *  GET   /api/admin/bank-transfer/orders
 *  PATCH /api/admin/bank-transfer/orders/:id/verify
 *  PATCH /api/admin/bank-transfer/orders/:id/reject
 *  PATCH /api/admin/bank-transfer/orders/:id/pending
 */

const adminId = (req) => req.admin?._id ?? req.user?._id;

const cleanUrl = (value) => {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    return /^https:\/\//i.test(trimmed) ? trimmed : null;
};

const cleanText = (value) => {
    if (typeof value !== "string") return undefined;
    const trimmed = value.trim();
    return trimmed || undefined;
};

/* ============================================================
   SAVE CHECKOUT DETAILS TO USER
   ============================================================ */

const addressKey = (address) => {
    return [
        address?.firstName,
        address?.lastName,
        address?.streetAddress,
        address?.unit,
        address?.city,
        address?.state,
        address?.pincode,
        address?.phone,
    ]
        .map((value) => String(value ?? "").trim().toLowerCase())
        .join("|");
};

const saveCheckoutDetailsToUser = async ({
    userId,
    billingAddress,
    shippingAddress,
    panNumber,
    panImage,
    dlNumber,
    dlImage,
}) => {
    try {
        const user = await User.findById(userId).select(
            "billingAddress shippingAddress panNumber panImage dlNumber dlImage"
        );

        if (!user) {
            console.warn(
                "[bank-transfer] saveCheckoutDetailsToUser: user not found",
                userId
            );
            return;
        }

        const push = {};
        const set = {};

        if (
            billingAddress &&
            !(user.billingAddress ?? []).some(
                (address) =>
                    addressKey(address) === addressKey(billingAddress)
            )
        ) {
            push.billingAddress = billingAddress;
        }

        if (
            shippingAddress &&
            !(user.shippingAddress ?? []).some(
                (address) =>
                    addressKey(address) === addressKey(shippingAddress)
            )
        ) {
            push.shippingAddress = shippingAddress;
        }

        if (panNumber) set.panNumber = panNumber;
        if (panImage) set.panImage = panImage;
        if (dlNumber) set.dlNumber = dlNumber;
        if (dlImage) set.dlImage = dlImage;

        const update = {};

        if (Object.keys(push).length) {
            update.$push = push;
        }

        if (Object.keys(set).length) {
            update.$set = set;
        }

        if (Object.keys(update).length) {
            await User.findByIdAndUpdate(userId, update);
        }
    } catch (error) {
        console.error(
            "[bank-transfer] saveCheckoutDetailsToUser failed:",
            error?.message
        );
        console.error(error?.stack);
    }
};

/* ============================================================
   BANK DETAILS
   ============================================================ */

export const getBankDetails = async (req, res) => {
    try {
        const setting = await Setting.findOne({
            key: "bankDetails",
        });

        if (!setting) {
            return res.status(404).json({
                message: "Bank details not configured",
            });
        }

        return res.json(setting.value);
    } catch (error) {
        console.error("[bank-transfer] getBankDetails:", error);
        console.error(error?.stack);

        return res.status(500).json({
            message: "Server error",
        });
    }
};

export const updateBankDetails = async (req, res) => {
    try {
        const {
            bankName,
            branch,
            accountName,
            accountNumber,
            ifsc,
            swift,
        } = req.body;

        if (!bankName || !accountName || !accountNumber || !ifsc) {
            return res.status(400).json({
                message:
                    "bankName, accountName, accountNumber and ifsc are required",
            });
        }

        const setting = await Setting.findOneAndUpdate(
            {
                key: "bankDetails",
            },
            {
                value: {
                    bankName: String(bankName).trim(),
                    branch: branch ? String(branch).trim() : "",
                    accountName: String(accountName).trim(),
                    accountNumber: String(accountNumber).trim(),
                    ifsc: String(ifsc).trim(),
                    swift: swift ? String(swift).trim() : "",
                },
            },
            {
                upsert: true,
                new: true,
                setDefaultsOnInsert: true,
            }
        );

        return res.json(setting.value);
    } catch (error) {
        console.error("[bank-transfer] updateBankDetails:", error);
        console.error(error?.stack);

        return res.status(500).json({
            message: "Server error",
        });
    }
};

/* ============================================================
   CREATE BANK TRANSFER ORDER
   ============================================================ */

export const createBankTransferOrder = async (req, res) => {
    let stage = "start";
    let orderSaved = false;
    let savedOrderId = null;

    try {
        if (!req.user?._id) {
            return res.status(401).json({
                success: false,
                message: "User authentication is required",
            });
        }

        const receiptUrl = cleanUrl(req.body?.receiptUrl);
        const referenceNumber = cleanText(req.body?.referenceNumber);
        const remarks = cleanText(req.body?.remarks);

        if (!receiptUrl) {
            return res.status(400).json({
                success: false,
                message: "Receipt is required",
            });
        }

        if (referenceNumber) {
            const duplicateOrder = await Order.exists({
                "bankTransfer.referenceNumber": referenceNumber,
            });

            if (duplicateOrder) {
                return res.status(409).json({
                    success: false,
                    message: "This reference number was already used",
                });
            }
        }

        stage = "build";

        console.log(
            "[bank-transfer] Building order for user:",
            String(req.user._id)
        );

        console.log("[bank-transfer] Incoming order payload:", {
            userId: String(req.user._id),
            bodyKeys: Object.keys(req.body || {}),
            productsIsArray: Array.isArray(req.body?.products),
            productsCount: Array.isArray(req.body?.products)
                ? req.body.products.length
                : 0,
            productIds: Array.isArray(req.body?.products)
                ? req.body.products.map((item) => item?.productId)
                : [],
        });

        const builtOrder = await buildOrderFromCart(req);

        if (!builtOrder) {
            return res.status(400).json({
                success: false,
                message: "Could not build order",
            });
        }

        const {
            amountPayableNow,
            ...orderFields
        } = builtOrder;

        const payableAmount = Number(amountPayableNow);

        if (!Number.isFinite(payableAmount) || payableAmount <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid payable amount",
            });
        }

        console.log(
            "[bank-transfer] Amount payable:",
            payableAmount
        );

        stage = "save";

        const paymentData = {
            type: "BANK_TRANSFER",
            method: "BANK_TRANSFER",
        };

        if (referenceNumber) {
            paymentData.id = referenceNumber;
        }

        const bankTransferData = {
            verificationStatus: "PENDING_VERIFICATION",
            amountExpected: payableAmount,
            receiptUrl,
            submittedAt: new Date(),
        };

        if (referenceNumber) {
            bankTransferData.referenceNumber = referenceNumber;
        }

        if (remarks) {
            bankTransferData.remarks = remarks;
        }

        const order = new Order({
            ...orderFields,
            userId: req.user._id,
            status: "PENDING",
            payment: paymentData,
            bankTransfer: bankTransferData,
        });

        console.log("[bank-transfer] Saving order...");

        await order.save();

        orderSaved = true;
        savedOrderId = order._id;

        console.log(
            "[bank-transfer] ORDER SAVED SUCCESSFULLY:",
            String(order._id)
        );

        stage = "save-user-details";

        const saveFlag = req.body?.saveBillingAddress;

        if (saveFlag === true || saveFlag === "true") {
            await saveCheckoutDetailsToUser({
                userId: req.user._id,
                billingAddress: orderFields.billingAddress,
                shippingAddress: orderFields.shippingAddress,
                panNumber: orderFields.panNumber,
                panImage: orderFields.panImage,
                dlNumber: orderFields.dlNumber,
                dlImage: orderFields.dlImage,
            });
        }

        stage = "post";

        try {
            await runPostOrderSteps({
                order,
                userId: req.user._id,
            });

            console.log(
                "[bank-transfer] Post-order steps completed:",
                String(order._id)
            );
        } catch (postError) {
            console.error(
                "[bank-transfer] Post-order steps failed, but order was saved:",
                String(order._id)
            );

            console.error(
                postError?.name,
                postError?.message
            );

            console.error(postError?.stack);
        }

        return res.status(201).json({
            success: true,
            message: "Order confirmed successfully",
            orderId: order._id,
            order,
        });
    } catch (error) {
        if (error?.code === 11000) {
            console.error(
                "[bank-transfer] Duplicate key error:",
                error
            );

            return res.status(409).json({
                success: false,
                message: "This reference number was already used",
            });
        }

        if (error?.statusCode === 400) {
            console.error(
                `[bank-transfer] User error at stage "${stage}":`,
                error?.message
            );

            return res.status(400).json({
                success: false,
                message:
                    error?.message || "Unable to create order",
            });
        }

        let reason = error?.message;

        if (
            error?.name === "ValidationError" &&
            error?.errors
        ) {
            reason = Object.values(error.errors)
                .map((item) => item.message)
                .join("; ");
        }

        console.error("==============================================");
        console.error("[bank-transfer] CREATE ORDER FAILED");
        console.error("[bank-transfer] Stage:", stage);
        console.error("[bank-transfer] Order already saved:", orderSaved);
        console.error("[bank-transfer] Error:", error?.name);
        console.error("[bank-transfer] Message:", error?.message);
        console.error("[bank-transfer] Reason:", reason);
        console.error("[bank-transfer] Stack:", error?.stack);
        console.error("==============================================");

        if (orderSaved) {
            return res.status(201).json({
                success: true,
                message: "Order confirmed successfully",
                orderId: savedOrderId,
            });
        }

        const showReason =
            process.env.NODE_ENV !== "production" ||
            process.env.SHOW_ERROR_REASON === "true";

        return res.status(500).json({
            success: false,
            message:
                showReason && reason
                    ? `Could not create order (${stage}): ${reason}`
                    : "Could not create order",
        });
    }
};

/* ============================================================
   RESUBMIT BANK TRANSFER
   ============================================================ */

export const resubmitBankTransfer = async (req, res) => {
    try {
        const receiptUrl = cleanUrl(req.body?.receiptUrl);
        const referenceNumber = cleanText(req.body?.referenceNumber);
        const remarks = cleanText(req.body?.remarks);

        if (!receiptUrl) {
            return res.status(400).json({
                success: false,
                message: "Receipt is required",
            });
        }

        if (referenceNumber) {
            const duplicate = await Order.exists({
                "bankTransfer.referenceNumber": referenceNumber,
                _id: {
                    $ne: req.params.id,
                },
            });

            if (duplicate) {
                return res.status(409).json({
                    success: false,
                    message: "This reference number was already used",
                });
            }
        }

        const order = await Order.findOne({
            _id: req.params.id,
            userId: req.user._id,
            "bankTransfer.verificationStatus": "REJECTED",
        });

        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Order not found or not rejected",
            });
        }


        if (!Array.isArray(order.bankTransfer.history)) {
            order.bankTransfer.history = [];
        }

        order.bankTransfer.history.push({
            receiptUrl: order.bankTransfer.receiptUrl,
            referenceNumber: order.bankTransfer.referenceNumber,
            submittedAt: order.bankTransfer.submittedAt,
            rejectionReason: order.bankTransfer.rejectionReason,
        });

        order.bankTransfer.receiptUrl = receiptUrl;
        order.bankTransfer.referenceNumber = referenceNumber;
        order.bankTransfer.remarks = remarks;
        order.bankTransfer.submittedAt = new Date();
        order.bankTransfer.rejectionReason = undefined;
        order.bankTransfer.verificationStatus = "PENDING_VERIFICATION";

        if (referenceNumber) {
            order.payment.id = referenceNumber;
        } else {
            order.payment.id = undefined;
        }

        await order.save();

        console.log(
            "[bank-transfer] Receipt resubmitted:",
            String(order._id)
        );

        return res.json({
            success: true,
            message: "Payment receipt resubmitted successfully",
            order,
        });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "This reference number was already used",
            });
        }

        console.error("[bank-transfer] resubmitBankTransfer:", error);
        console.error(error?.stack);

        return res.status(500).json({
            success: false,
            message: "Could not resubmit receipt",
        });
    }
};

/* ============================================================
   GET SINGLE USER BANK TRANSFER ORDER
   ============================================================ */

export const getMyBankTransferOrder = async (req, res) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isFinite(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid order id",
            });
        }

        const order = await Order.findOne({
            _id: id,
            userId: req.user._id,
            "payment.method": "BANK_TRANSFER",
        }).select(
            "bankTransfer grandTotal subTotal total payment status createdAt updatedAt"
        );

        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Order not found",
            });
        }

        return res.json(order);
    } catch (error) {
        console.error(
            "[bank-transfer] getMyBankTransferOrder:",
            error
        );

        console.error(error?.stack);

        return res.status(500).json({
            message: "Server error",
        });
    }
};

/* ============================================================
   GET USER BANK TRANSFER ORDERS
   ============================================================ */

export const getMyBankTransferOrders = async (req, res) => {
    try {
        const orders = await Order.find({
            userId: req.user._id,
            "payment.method": "BANK_TRANSFER",
        }).sort({
            createdAt: -1,
        });

        return res.json({
            success: true,
            orders,
        });
    } catch (error) {
        console.error(
            "[bank-transfer] getMyBankTransferOrders:",
            error
        );

        console.error(error?.stack);

        return res.status(500).json({
            success: false,
            message: "Server error",
        });
    }
};

/* ============================================================
   ADMIN - LIST BANK TRANSFERS
   ============================================================ */

export const adminListBankTransfers = async (req, res) => {
    try {
        const {
            verificationStatus,
        } = req.query;

        const filter = {
            "payment.method": "BANK_TRANSFER",
        };

        if (verificationStatus) {
            filter["bankTransfer.verificationStatus"] =
                verificationStatus;
        }

        const orders = await Order.find(filter)
            .sort({
                "bankTransfer.submittedAt": -1,
            })
            .populate(
                "userId",
                "name email phone"
            );

        return res.json({
            success: true,
            orders,
        });
    } catch (error) {
        console.error(
            "[bank-transfer] adminListBankTransfers:",
            error
        );

        console.error(error?.stack);

        return res.status(500).json({
            success: false,
            message: "Server error",
        });
    }
};

/* ============================================================
   ADMIN - PAYMENT STATUS HELPERS
   ============================================================ */

/*
 * NOTE:
 * This reversal adjusts order-level totals only.
 * It does not reconcile per-product payment ledgers or foreign
 * currency conversion fields. Test those order types separately
 * before using status reversals on live orders.
 */

const reverseVerifiedBankTransfer = (order) => {
    if (
        order.bankTransfer?.verificationStatus !== "VERIFIED"
    ) {
        return;
    }

    const received = Number(
        order.bankTransfer.amountReceived || 0
    );

    const paidAmount = Number(order.paidAmount || 0);
    const advancePaid = Number(order.advancePaid || 0);
    const grandTotal = Number(order.grandTotal || 0);

    const revisedPaid = Math.max(
        0,
        paidAmount - received
    );

    order.paidAmount = revisedPaid;

    order.advancePaid = Math.max(
        0,
        advancePaid - received
    );

    order.pendingAmount = Math.max(
        0,
        grandTotal - revisedPaid
    );

    order.payment.status =
        revisedPaid >= grandTotal
            ? "Fully Paid"
            : "Ad Paid";

    order.status =
        revisedPaid > 0
            ? "CHARGED"
            : "PENDING";

    order.bankTransfer.amountReceived = undefined;
    order.bankTransfer.amountReceivedINR = undefined;
};

const findBankTransferOrder = (id) => {
    return Order.findOne({
        _id: id,
        "payment.method": "BANK_TRANSFER",
    });
};

/* ============================================================
   ADMIN - VERIFY BANK TRANSFER
   ============================================================ */

/**
 * PATCH /api/admin/bank-transfer/orders/:id/verify
 *
 * Body:
 * {
 *   "amountReceived": 1261065.09
 * }
 */


export const adminVerifyBankTransfer = async (req, res) => {
    try {
        const amountReceived = Number(
            req.body?.amountReceived
        );

        if (
            !Number.isFinite(amountReceived) ||
            amountReceived <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: "A valid amountReceived is required",
            });
        }

        const order = await findBankTransferOrder(
            req.params.id
        );

        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Bank transfer order not found",
            });
        }

        const previousVerificationStatus =
            order.bankTransfer?.verificationStatus;

        const amountExpected = Number(
            order.bankTransfer?.amountExpected
        );

        if (
            !Number.isFinite(amountExpected) ||
            amountExpected <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid expected payment amount",
            });
        }

        if (amountReceived < amountExpected) {
            return res.status(400).json({
                success: false,
                message: "Amount received is less than expected",
            });
        }

        // Reverse the previous bank-transfer credit if it was verified.
        reverseVerifiedBankTransfer(order);

        const grandTotal = Number(
            order.grandTotal || 0
        );

        const isAdvance =
            amountExpected < grandTotal;

        order.paidAmount =
            Number(order.paidAmount || 0) +
            amountReceived;

        if (isAdvance) {
            order.advancePaid =
                Number(order.advancePaid || 0) +
                amountReceived;
        }

        order.pendingAmount = Math.max(
            0,
            grandTotal - Number(order.paidAmount || 0)
        );

        order.payment.status =
            order.pendingAmount <= 0
                ? "Fully Paid"
                : "Ad Paid";

        order.status = "CHARGED";

        order.bankTransfer.verificationStatus =
            "VERIFIED";

        order.bankTransfer.amountReceived =
            amountReceived;

        order.bankTransfer.verifiedBy =
            adminId(req);

        order.bankTransfer.verifiedAt =
            new Date();

        order.bankTransfer.rejectionReason =
            undefined;

        await order.save();

        // Notify only when verification status changes.
        if (previousVerificationStatus !== "VERIFIED") {
            notifyOrderEvent(
                isAdvance ? "advance_payment" : "payment_verified",
                order
            ).catch((error) => {
                console.error(
                    "[user-notification] bank transfer verification:",
                    error?.message
                );
            });
        }

        console.log(
            "[bank-transfer] Payment VERIFIED:",
            String(order._id)
        );

        return res.json({
            success: true,
            message: "Bank transfer verified successfully",
            order,
        });
    } catch (error) {
        console.error(
            "[bank-transfer] adminVerifyBankTransfer:",
            error
        );

        console.error(error?.stack);

        return res.status(500).json({
            success: false,
            message: "Server error",
        });
    }
};

/* ============================================================
   ADMIN - REJECT BANK TRANSFER
   ============================================================ */

/**
 * PATCH /api/admin/bank-transfer/orders/:id/reject
 *
 * Body:
 * {
 *   "reason": "Receipt is not clear"
 * }
 */


export const adminRejectBankTransfer = async (req, res) => {
    try {
        const reason =
            typeof req.body?.reason === "string"
                ? req.body.reason.trim()
                : "";

        if (!reason) {
            return res.status(400).json({
                success: false,
                message: "Rejection reason is required",
            });
        }

        const order = await findBankTransferOrder(
            req.params.id
        );

        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Bank transfer order not found",
            });
        }

        const previousVerificationStatus =
            order.bankTransfer?.verificationStatus;

        reverseVerifiedBankTransfer(order);

        order.bankTransfer.verificationStatus =
            "REJECTED";

        order.bankTransfer.rejectionReason =
            reason;

        order.bankTransfer.verifiedBy =
            adminId(req);

        order.bankTransfer.verifiedAt =
            new Date();

        await order.save();

        // Notify only when payment becomes rejected.
        if (previousVerificationStatus !== "REJECTED") {
            notifyOrderEvent("payment_failed", order).catch((error) => {
                console.error(
                    "[user-notification] bank transfer rejection:",
                    error?.message
                );
            });
        }

        console.log(
            "[bank-transfer] Payment REJECTED:",
            String(order._id)
        );

        return res.json({
            success: true,
            message: "Bank transfer rejected successfully",
            order,
        });
    } catch (error) {
        console.error(
            "[bank-transfer] adminRejectBankTransfer:",
            error
        );

        console.error(error?.stack);

        return res.status(500).json({
            success: false,
            message: "Server error",
        });
    }
};

/* ============================================================
   ADMIN - RETURN BANK TRANSFER TO PENDING
   ============================================================ */

/**
 * PATCH /api/admin/bank-transfer/orders/:id/pending
 *
 * Allows:
 * REJECTED -> PENDING_VERIFICATION
 * VERIFIED -> PENDING_VERIFICATION
 */

export const adminResetBankTransferToPending = async (
    req,
    res
) => {
    try {
        const order = await findBankTransferOrder(
            req.params.id
        );

        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Bank transfer order not found",
            });
        }

        reverseVerifiedBankTransfer(order);

        order.bankTransfer.verificationStatus =
            "PENDING_VERIFICATION";

        order.bankTransfer.rejectionReason =
            undefined;

        order.bankTransfer.verifiedBy =
            undefined;

        order.bankTransfer.verifiedAt =
            undefined;

        order.bankTransfer.amountReceived =
            undefined;

        order.bankTransfer.amountReceivedINR =
            undefined;

        await order.save();

        console.log(
            "[bank-transfer] Payment returned to PENDING_VERIFICATION:",
            String(order._id)
        );

        return res.json({
            success: true,
            message:
                "Bank transfer returned to pending verification",
            order,
        });
    } catch (error) {
        console.error(
            "[bank-transfer] adminResetBankTransferToPending:",
            error
        );

        console.error(error?.stack);

        return res.status(500).json({
            success: false,
            message: "Server error",
        });
    }
};
import Order from "../../models/commonModel/orderModel.js";
import Setting from "../../models/commonModel/settingModel.js";
import User from "../../models/userModels/user_model.js";

import { buildOrderFromCart } from "../../utils/bankTransferOrderBuilder.js";
import { runPostOrderSteps } from "../../utils/bankTransferPostOrder.js";

/*
 * Path:
 * pavithra-backend/controller/commonController/bankTransferController.js
 *
 * BANK TRANSFER FLOW
 *
 * USER:
 *  POST /api/user/bank-transfer/orders
 *      -> validates receipt
 *      -> builds order from current cart
 *      -> saves order
 *      -> runs post-order tasks
 *      -> ALWAYS returns success after order is saved
 *
 * ADMIN:
 *  GET  /api/admin/bank-transfer/orders
 *  PATCH /api/admin/bank-transfer/orders/:id/verify
 *  PATCH /api/admin/bank-transfer/orders/:id/reject
 *
 * IMPORTANT:
 * Once order.save() succeeds, post-order failures must NEVER
 * change the response to "Could not create order".
 *
 * This allows the React Native app to:
 *
 *   1. Show "Order confirmed"
 *   2. Navigate automatically to Orders
 *
 * even if email/SMS/cart cleanup has a problem.
 */

/* ============================================================
   HELPERS
   ============================================================ */

const adminId = (req) => req.admin?._id ?? req.user?._id;

/**
 * Only accept a valid HTTPS receipt URL.
 */
const cleanUrl = (value) => {
    if (typeof value !== "string") return null;

    const valueTrimmed = value.trim();

    if (!valueTrimmed) return null;

    return /^https:\/\//i.test(valueTrimmed) ? valueTrimmed : null;
};

/**
 * Optional text fields.
 */
const cleanText = (value) => {
    if (typeof value !== "string") return undefined;

    const valueTrimmed = value.trim();

    return valueTrimmed ? valueTrimmed : undefined;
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

        /* --------------------------------------------------------
           BILLING ADDRESS
        -------------------------------------------------------- */

        if (
            billingAddress &&
            !(
                user.billingAddress ?? []
            ).some(
                (address) =>
                    addressKey(address) === addressKey(billingAddress)
            )
        ) {
            push.billingAddress = billingAddress;
        }

        /* --------------------------------------------------------
           SHIPPING ADDRESS
        -------------------------------------------------------- */

        if (
            shippingAddress &&
            !(
                user.shippingAddress ?? []
            ).some(
                (address) =>
                    addressKey(address) === addressKey(shippingAddress)
            )
        ) {
            push.shippingAddress = shippingAddress;
        }


/* --------------------------------------------------------
   PAN
-------------------------------------------------------- */

if (panNumber) {
    set.panNumber = panNumber;
}

if (panImage) {
    set.panImage = panImage;
}

/* --------------------------------------------------------
   DRIVING LICENCE
-------------------------------------------------------- */

if (dlNumber) {
    set.dlNumber = dlNumber;
}

if (dlImage) {
    set.dlImage = dlImage;
}

        /* --------------------------------------------------------
           UPDATE
        -------------------------------------------------------- */

        const update = {};

        if (Object.keys(push).length > 0) {
            update.$push = push;
        }

        if (Object.keys(set).length > 0) {
            update.$set = set;
        }

        if (Object.keys(update).length > 0) {
            await User.findByIdAndUpdate(userId, update);
        }
    } catch (error) {
        /*
         * Saving checkout information is optional.
         *
         * NEVER allow this to break order creation.
         */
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

/**
 * GET /api/user/bank-transfer/details
 *
 * Used by React Native app.
 */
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

/**
 * PUT /api/admin/bank-transfer/details
 *
 * Used by admin dashboard.
 */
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

        if (
            !bankName ||
            !accountName ||
            !accountNumber ||
            !ifsc
        ) {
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

/**
 * POST /api/user/bank-transfer/orders
 *
 * This is the important function for your current problem.
 *
 * Flow:
 *
 * 1. Validate receipt
 * 2. Check duplicate reference
 * 3. Build order
 * 4. Save order
 * 5. Run optional post-order tasks
 * 6. Return success
 *
 * IMPORTANT:
 * Once order.save() succeeds, post-order errors are swallowed.
 *
 * Therefore the app receives:
 *
 * {
 *   success: true,
 *   orderId: 123,
 *   order: {...}
 * }
 *
 * and can immediately:
 *
 * Toast -> Order confirmed
 * Navigate -> Orders
 */
export const createBankTransferOrder = async (req, res) => {
    let stage = "start";
    let orderSaved = false;

    try {
        /* ========================================================
           AUTHENTICATION
        ======================================================== */

        if (!req.user?._id) {
            return res.status(401).json({
                success: false,
                message: "User authentication is required",
            });
        }

        /* ========================================================
           INPUT
        ======================================================== */

        const receiptUrl = cleanUrl(req.body?.receiptUrl);

        const referenceNumber = cleanText(
            req.body?.referenceNumber
        );

        const remarks = cleanText(req.body?.remarks);

        /* ========================================================
           RECEIPT VALIDATION
        ======================================================== */

        if (!receiptUrl) {
            return res.status(400).json({
                success: false,
                message: "Receipt is required",
            });
        }

        /* ========================================================
           DUPLICATE REFERENCE CHECK
        ======================================================== */

        if (referenceNumber) {
            const duplicateOrder = await Order.exists({
                "bankTransfer.referenceNumber": referenceNumber,
            });

            if (duplicateOrder) {
                return res.status(409).json({
                    success: false,
                    message:
                        "This reference number was already used",
                });
            }
        }

        /* ========================================================
           STAGE 1
           BUILD ORDER
        ======================================================== */

        stage = "build";

        console.log(
            "[bank-transfer] Building order for user:",
            String(req.user._id)
        );
console.log('[bank-transfer] Incoming order payload:', {
    userId: String(req.user._id),
    bodyKeys: Object.keys(req.body || {}),
    productsIsArray: Array.isArray(req.body?.products),
    productsCount: Array.isArray(req.body?.products)
        ? req.body.products.length
        : 0,
    productIds: Array.isArray(req.body?.products)
        ? req.body.products.map(item => item?.productId)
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

        /* ========================================================
           PAYABLE AMOUNT
        ======================================================== */

        const payableAmount = Number(amountPayableNow);

        if (
            !Number.isFinite(payableAmount) ||
            payableAmount <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid payable amount",
            });
        }

        console.log(
            "[bank-transfer] Amount payable:",
            payableAmount
        );

        /* ========================================================
           STAGE 2
           CREATE ORDER DOCUMENT
        ======================================================== */

        stage = "save";

        const paymentData = {
            type: "BANK_TRANSFER",
            method: "BANK_TRANSFER",
        };

        /*
         * Only add payment.id when the user actually supplied
         * a reference number.
         *
         * This avoids empty/null unique-index problems.
         */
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
            bankTransferData.referenceNumber =
                referenceNumber;
        }

        if (remarks) {
            bankTransferData.remarks = remarks;
        }

        const order = new Order({
            ...orderFields,

            userId: req.user._id,

            /*
             * Order is waiting for admin payment verification.
             */
            status: "PENDING",

            payment: paymentData,

            bankTransfer: bankTransferData,
        });

        console.log(
            "[bank-transfer] Saving order..."
        );

        await order.save();

        orderSaved = true;

        console.log(
            "[bank-transfer] ORDER SAVED SUCCESSFULLY:",
            String(order._id)
        );

        /* ========================================================
           STAGE 3
           SAVE USER CHECKOUT INFORMATION
        ======================================================== */

        stage = "save-user-details";

        const saveFlag = req.body?.saveBillingAddress;

        if (
            saveFlag === true ||
            saveFlag === "true"
        ) {
            await saveCheckoutDetailsToUser({
                userId: req.user._id,

                billingAddress:
                    orderFields.billingAddress,

                shippingAddress:
                    orderFields.shippingAddress,

                panNumber:
                    orderFields.panNumber,

                panImage:
                    orderFields.panImage,

                    dlNumber: orderFields.dlNumber,
dlImage: orderFields.dlImage,
            });
        }

        /* ========================================================
           STAGE 4
           POST ORDER STEPS
        ======================================================== */

        stage = "post";

        /*
         * VERY IMPORTANT:
         *
         * The order has already been saved.
         *
         * Email / SMS / cart clearing / notifications must NEVER
         * make order creation fail.
         */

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
            /*
             * DO NOT return 500 here.
             *
             * The order already exists in MongoDB.
             */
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

        /* ========================================================
           SUCCESS RESPONSE
        ======================================================== */

        console.log(
            "[bank-transfer] Sending SUCCESS response:",
            String(order._id)
        );

        return res.status(201).json({
            success: true,

            message:
                "Order confirmed successfully",

            orderId: order._id,

            order,
        });
    } catch (error) {
        /* ========================================================
           DUPLICATE KEY
        ======================================================== */

        if (error?.code === 11000) {
            console.error(
                "[bank-transfer] Duplicate key error:",
                error
            );

            return res.status(409).json({
                success: false,
                message:
                    "This reference number was already used",
            });
        }

        /* ========================================================
           KNOWN USER ERROR
        ======================================================== */

        if (error?.statusCode === 400) {
            console.error(
                `[bank-transfer] User error at stage "${stage}":`,
                error?.message
            );

            return res.status(400).json({
                success: false,
                message:
                    error?.message ||
                    "Unable to create order",
            });
        }

        /* ========================================================
           MONGOOSE VALIDATION ERROR
        ======================================================== */

        let reason = error?.message;

        if (
            error?.name === "ValidationError" &&
            error?.errors
        ) {
            reason = Object.values(error.errors)
                .map((item) => item.message)
                .join("; ");
        }

        /* ========================================================
           SERVER LOG
        ======================================================== */

        console.error(
            `================================================`
        );

        console.error(
            `[bank-transfer] CREATE ORDER FAILED`
        );

        console.error(
            `[bank-transfer] Stage: ${stage}`
        );

        console.error(
            `[bank-transfer] Order already saved: ${orderSaved}`
        );

        console.error(
            `[bank-transfer] Error:`,
            error?.name
        );

        console.error(
            `[bank-transfer] Message:`,
            error?.message
        );

        console.error(
            `[bank-transfer] Reason:`,
            reason
        );

        console.error(
            `[bank-transfer] Stack:`,
            error?.stack
        );

        console.error(
            `================================================`
        );

        /* ========================================================
           IMPORTANT:
           If order was already saved, NEVER tell app that
           order creation failed.
        ======================================================== */

        if (orderSaved) {
            /*
             * This should normally not be reached because post
             * errors are already caught above.
             *
             * But keep this safety net.
             */
            return res.status(201).json({
                success: true,

                message:
                    "Order confirmed successfully",

                orderId:
                    req.body?.orderId ?? null,
            });
        }

        /* ========================================================
           DEBUG ERROR RESPONSE
        ======================================================== */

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

/**
 * PATCH /api/user/bank-transfer/orders/:id/resubmit
 */
export const resubmitBankTransfer = async (req, res) => {
    try {
        const receiptUrl = cleanUrl(
            req.body?.receiptUrl
        );

        const referenceNumber = cleanText(
            req.body?.referenceNumber
        );

        const remarks = cleanText(
            req.body?.remarks
        );

        if (!receiptUrl) {
            return res.status(400).json({
                success: false,
                message: "Receipt is required",
            });
        }

        /* --------------------------------------------------------
           CHECK REFERENCE DUPLICATE
        -------------------------------------------------------- */

        if (referenceNumber) {
            const duplicate = await Order.exists({
                "bankTransfer.referenceNumber":
                    referenceNumber,

                _id: {
                    $ne: req.params.id,
                },
            });

            if (duplicate) {
                return res.status(409).json({
                    success: false,
                    message:
                        "This reference number was already used",
                });
            }
        }

        /* --------------------------------------------------------
           FIND REJECTED ORDER
        -------------------------------------------------------- */

        const order = await Order.findOne({
            _id: req.params.id,

            userId: req.user._id,

            "bankTransfer.verificationStatus":
                "REJECTED",
        });

        if (!order) {
            return res.status(404).json({
                success: false,
                message:
                    "Order not found or not rejected",
            });
        }

        /* --------------------------------------------------------
           SAVE HISTORY
        -------------------------------------------------------- */

        if (!Array.isArray(order.bankTransfer.history)) {
            order.bankTransfer.history = [];
        }

        order.bankTransfer.history.push({
            receiptUrl:
                order.bankTransfer.receiptUrl,

            referenceNumber:
                order.bankTransfer.referenceNumber,

            submittedAt:
                order.bankTransfer.submittedAt,

            rejectionReason:
                order.bankTransfer.rejectionReason,
        });

        /* --------------------------------------------------------
           UPDATE CURRENT SUBMISSION
        -------------------------------------------------------- */

        order.bankTransfer.receiptUrl =
            receiptUrl;

        order.bankTransfer.referenceNumber =
            referenceNumber;

        order.bankTransfer.remarks =
            remarks;

        order.bankTransfer.submittedAt =
            new Date();

        order.bankTransfer.rejectionReason =
            undefined;

        order.bankTransfer.verificationStatus =
            "PENDING_VERIFICATION";

        if (referenceNumber) {
            order.payment.id =
                referenceNumber;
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
            message:
                "Payment receipt resubmitted successfully",
            order,
        });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({
                success: false,
                message:
                    "This reference number was already used",
            });
        }

        console.error(
            "[bank-transfer] resubmitBankTransfer:",
            error
        );

        console.error(error?.stack);

        return res.status(500).json({
            success: false,
            message:
                "Could not resubmit receipt",
        });
    }
};

/* ============================================================
   GET SINGLE USER BANK TRANSFER ORDER
   ============================================================ */

/**
 * GET /api/user/bank-transfer/orders/:id
 */
export const getMyBankTransferOrder = async (
    req,
    res
) => {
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

            "payment.method":
                "BANK_TRANSFER",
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
            success: false,
            message: "Server error",
        });
    }
};

/* ============================================================
   GET USER BANK TRANSFER ORDERS
   ============================================================ */

/**
 * GET /api/user/bank-transfer/orders
 */
export const getMyBankTransferOrders = async (
    req,
    res
) => {
    try {
        const orders = await Order.find({
            userId: req.user._id,

            "payment.method":
                "BANK_TRANSFER",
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

/**
 * GET /api/admin/bank-transfer/orders
 *
 * Optional:
 *
 * ?verificationStatus=PENDING_VERIFICATION
 */
export const adminListBankTransfers = async (
    req,
    res
) => {
    try {
        const {
            verificationStatus,
        } = req.query;

        const filter = {
            "payment.method":
                "BANK_TRANSFER",
        };

        if (verificationStatus) {
            filter[
                "bankTransfer.verificationStatus"
            ] = verificationStatus;
        }

        const orders = await Order.find(
            filter
        )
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
   ADMIN - VERIFY BANK TRANSFER
   ============================================================ */

/**
 * PATCH /api/admin/bank-transfer/orders/:id/verify
 *
 * Body:
 *
 * {
 *   "amountReceived": 1261065.09
 * }
 */
export const adminVerifyBankTransfer = async (
    req,
    res
) => {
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
                message:
                    "amountReceived is required",
            });
        }

        /* --------------------------------------------------------
           FIND PENDING ORDER
        -------------------------------------------------------- */

        const order = await Order.findOne({
            _id: req.params.id,

            "bankTransfer.verificationStatus":
                "PENDING_VERIFICATION",
        });

        if (!order) {
            return res.status(404).json({
                success: false,
                message:
                    "Order not awaiting verification",
            });
        }

        /* --------------------------------------------------------
           EXPECTED AMOUNT
        -------------------------------------------------------- */

        const amountExpected = Number(
            order.bankTransfer.amountExpected
        );

        if (
            !Number.isFinite(amountExpected) ||
            amountExpected <= 0
        ) {
            return res.status(400).json({
                success: false,
                message:
                    "Invalid expected payment amount",
            });
        }

        /* --------------------------------------------------------
           CHECK PAYMENT AMOUNT
        -------------------------------------------------------- */

        if (
            amountReceived <
            amountExpected
        ) {
            return res.status(400).json({
                success: false,
                message:
                    "Amount received is less than expected",
            });
        }

        /* --------------------------------------------------------
           DETERMINE ADVANCE / FULL
        -------------------------------------------------------- */

        const grandTotal = Number(
            order.grandTotal
        );

        const isAdvance =
            amountExpected <
            grandTotal;

        /* --------------------------------------------------------
           UPDATE ORDER
        -------------------------------------------------------- */

        order.status = "CHARGED";

        /*
         * IMPORTANT:
         *
         * Only after admin verifies payment:
         *
         * Ad Paid
         * OR
         * Fully Paid
         */
        order.payment.status = isAdvance
            ? "Ad Paid"
            : "Fully Paid";

        order.paidAmount =
            amountReceived;

        if (isAdvance) {
            order.advancePaid =
                amountReceived;

            order.pendingAmount =
                Math.max(
                    0,
                    grandTotal -
                        amountReceived
                );
        } else {
            /*
             * Full payment means nothing pending.
             */
            order.pendingAmount = 0;
        }

        order.bankTransfer.verificationStatus =
            "VERIFIED";

        order.bankTransfer.amountReceived =
            amountReceived;

        order.bankTransfer.verifiedBy =
            adminId(req);

        order.bankTransfer.verifiedAt =
            new Date();

        await order.save();

        console.log(
            "[bank-transfer] Payment VERIFIED:",
            String(order._id)
        );

        console.log(
            "[bank-transfer] Payment status:",
            order.payment.status
        );

        return res.json({
            success: true,

            message:
                "Bank transfer verified successfully",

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
 *
 * {
 *   "reason": "Receipt is not clear"
 * }
 */
export const adminRejectBankTransfer = async (
    req,
    res
) => {
    try {
        const reason =
            typeof req.body?.reason === "string"
                ? req.body.reason.trim()
                : "";

        if (!reason) {
            return res.status(400).json({
                success: false,
                message:
                    "Rejection reason is required",
            });
        }

        const order =
            await Order.findOneAndUpdate(
                {
                    _id: req.params.id,

                    "bankTransfer.verificationStatus":
                        "PENDING_VERIFICATION",
                },

                {
                    "bankTransfer.verificationStatus":
                        "REJECTED",

                    "bankTransfer.rejectionReason":
                        reason,

                    "bankTransfer.verifiedBy":
                        adminId(req),

                    "bankTransfer.verifiedAt":
                        new Date(),
                },

                {
                    new: true,
                }
            );

        if (!order) {
            return res.status(404).json({
                success: false,
                message:
                    "Order not awaiting verification",
            });
        }

        console.log(
            "[bank-transfer] Payment REJECTED:",
            String(order._id)
        );

        return res.json({
            success: true,

            message:
                "Bank transfer rejected successfully",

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
   ADMIN - RETURN REJECTED TRANSFER TO PENDING
   ============================================================ */

/**
 * PATCH /api/admin/bank-transfer/orders/:id/pending
 *
 * Allows an admin to change:
 * REJECTED -> PENDING_VERIFICATION
 *
 * A verified payment cannot be downgraded.
 */
export const adminResetBankTransferToPending = async (
    req,
    res
) => {
    try {
        const order = await Order.findOne({
            _id: req.params.id,
            "payment.method": "BANK_TRANSFER",
            "bankTransfer.verificationStatus": "REJECTED",
        });

        if (!order) {
            return res.status(404).json({
                success: false,
                message:
                    "Only a rejected bank transfer can be returned to pending verification.",
            });
        }

        // Reset the verification decision.
        order.bankTransfer.verificationStatus =
            "PENDING_VERIFICATION";

        order.bankTransfer.rejectionReason = undefined;
        order.bankTransfer.verifiedBy = undefined;
        order.bankTransfer.verifiedAt = undefined;
        order.bankTransfer.amountReceived = undefined;

        await order.save();

        console.log(
            "[bank-transfer] Payment returned to PENDING_VERIFICATION:",
            String(order._id)
        );

        return res.json({
            success: true,
            message:
                "Bank transfer returned to pending verification.",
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


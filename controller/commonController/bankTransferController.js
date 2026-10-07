import Order from "../../models/commonModel/orderModel.js";
import Setting from "../../models/commonModel/settingModel.js";
import User from "../../models/userModels/user_model.js";
import { buildOrderFromCart } from "../../utils/bankTransferOrderBuilder.js";
import { runPostOrderSteps } from "../../utils/bankTransferPostOrder.js";

/*
 * Path: pavithra-backend/controller/commonController/bankTransferController.js
 * Changes vs previous version:
 *  - createBankTransferOrder tracks the failing stage (build / save / post)
 *  - full error + stack always printed to the server log
 *  - SHOW_ERROR_REASON=true in .env shows the reason in the app (temporary debugging)
 *  - empty referenceNumber / remarks are never stored (avoids unique-index clashes)
 */

const adminId = (req) => req.admin?._id ?? req.user?._id;

const cleanUrl = (u) =>
    typeof u === "string" && /^https:\/\//i.test(u.trim()) ? u.trim() : null;

const cleanText = (t) => (typeof t === "string" && t.trim() ? t.trim() : undefined);

/* ---------- Save checkout details to the user (same as the web) ---------- */

const addressKey = (a) =>
    [
        a?.firstName,
        a?.lastName,
        a?.streetAddress,
        a?.unit,
        a?.city,
        a?.state,
        a?.pincode,
        a?.phone,
    ]
        .map((v) => String(v ?? "").trim().toLowerCase())
        .join("|");

const saveCheckoutDetailsToUser = async ({
    userId,
    billingAddress,
    shippingAddress,
    panNumber,
    panImage,
}) => {
    const user = await User.findById(userId).select("billingAddress shippingAddress");
    if (!user) return;

    const push = {};
    const set = {};

    if (
        billingAddress &&
        !(user.billingAddress ?? []).some((a) => addressKey(a) === addressKey(billingAddress))
    ) {
        push.billingAddress = billingAddress;
    }

    if (
        shippingAddress &&
        !(user.shippingAddress ?? []).some((a) => addressKey(a) === addressKey(shippingAddress))
    ) {
        push.shippingAddress = shippingAddress;
    }

    if (panNumber) set.panNumber = panNumber;
    if (panImage) set.panImage = panImage;

    const update = {};
    if (Object.keys(push).length) update.$push = push;
    if (Object.keys(set).length) update.$set = set;

    if (Object.keys(update).length) {
        await User.findByIdAndUpdate(userId, update);
    }
};

/* ---------- Bank details ---------- */

// GET /api/user/bank-transfer/details  (user auth)
export const getBankDetails = async (req, res) => {
    try {
        const s = await Setting.findOne({ key: "bankDetails" });
        if (!s) return res.status(404).json({ message: "Bank details not configured" });
        res.json(s.value);
    } catch (e) {
        console.error("getBankDetails", e);
        res.status(500).json({ message: "Server error" });
    }
};

// PUT /api/admin/bank-transfer/details  (admin auth)
export const updateBankDetails = async (req, res) => {
    try {
        const { bankName, branch, accountName, accountNumber, ifsc, swift } = req.body;
        if (!bankName || !accountName || !accountNumber || !ifsc) {
            return res
                .status(400)
                .json({ message: "bankName, accountName, accountNumber and ifsc are required" });
        }
        const s = await Setting.findOneAndUpdate(
            { key: "bankDetails" },
            { value: { bankName, branch, accountName, accountNumber, ifsc, swift } },
            { upsert: true, new: true }
        );
        res.json(s.value);
    } catch (e) {
        console.error("updateBankDetails", e);
        res.status(500).json({ message: "Server error" });
    }
};

/* ---------- User (app) ---------- */

// POST /api/user/bank-transfer/orders
export const createBankTransferOrder = async (req, res) => {
    let stage = "start";

    try {
        const receiptUrl = cleanUrl(req.body.receiptUrl);
        const referenceNumber = cleanText(req.body.referenceNumber); // optional
        const remarks = cleanText(req.body.remarks); // optional

        if (!receiptUrl) {
            return res.status(400).json({ message: "Receipt is required" });
        }

        if (referenceNumber) {
            const dup = await Order.exists({ "bankTransfer.referenceNumber": referenceNumber });
            if (dup) {
                return res.status(409).json({ message: "This reference number was already used" });
            }
        }

        /* ---- Stage 1: build the order from the user's cart ---- */
        stage = "build";
        const { amountPayableNow, ...orderFields } = await buildOrderFromCart(req);
        if (!amountPayableNow || amountPayableNow <= 0) {
            return res.status(400).json({ message: "Invalid payable amount" });
        }

        /* ---- Stage 2: save the order ---- */
        stage = "save";
        const order = new Order({
            ...orderFields,
            userId: req.user._id,
            status: "PENDING",
            payment: {
                // payment.status is intentionally NOT set; admin verification sets it
                ...(referenceNumber ? { id: referenceNumber } : {}),
                type: "BANK_TRANSFER",
                method: "BANK_TRANSFER",
            },
            bankTransfer: {
                verificationStatus: "PENDING_VERIFICATION",
                amountExpected: amountPayableNow,
                receiptUrl,
                ...(referenceNumber ? { referenceNumber } : {}),
                ...(remarks ? { remarks } : {}),
                submittedAt: new Date(),
            },
        });
        await order.save(); // pre-save hook assigns the numeric _id

        /* ---- Stage 3: post-order steps (never fail the saved order) ---- */
        stage = "post";

        // Optional "save my information" (must never fail the order)
        const saveFlag = req.body.saveBillingAddress;
        if (saveFlag === true || saveFlag === "true") {
            try {
                await saveCheckoutDetailsToUser({
                    userId: req.user._id,
                    billingAddress: orderFields.billingAddress,
                    shippingAddress: orderFields.shippingAddress,
                    panNumber: orderFields.panNumber,
                    panImage: orderFields.panImage,
                });
            } catch (saveErr) {
                console.error("saveCheckoutDetailsToUser", saveErr);
            }
        }

        // Confirmation email + SMS + cart clearing (same as HDFC). Never throws.
        await runPostOrderSteps({ order, userId: req.user._id });

        return res.status(201).json({ success: true, orderId: order._id, order });
    } catch (e) {
        if (e.code === 11000) {
            return res.status(409).json({ message: "This reference number was already used" });
        }

        // Known, user-actionable problems from the builder (empty cart,
        // missing billing address, product removed...). Always shown.
        if (e.statusCode === 400) {
            return res.status(400).json({ message: e.message });
        }

        // The real cause always goes to the server log
        console.error(
            `createBankTransferOrder FAILED at stage "${stage}":`,
            e?.name,
            e?.message
        );
        console.error(e?.stack);

        const reason =
            e?.name === "ValidationError" && e.errors
                ? Object.values(e.errors)
                      .map((x) => x.message)
                      .join("; ")
                : e?.message;

        // Reason is shown in the app outside production, or when
        // SHOW_ERROR_REASON=true is set in .env (remove it after debugging).
        const showReason =
            process.env.NODE_ENV !== "production" ||
            process.env.SHOW_ERROR_REASON === "true";

        return res.status(500).json({
            message:
                showReason && reason
                    ? `Could not create order (${stage}): ${reason}`
                    : "Could not create order",
        });
    }
};

// PATCH /api/user/bank-transfer/orders/:id/resubmit
export const resubmitBankTransfer = async (req, res) => {
    try {
        const receiptUrl = cleanUrl(req.body.receiptUrl);
        const referenceNumber = cleanText(req.body.referenceNumber);
        const remarks = cleanText(req.body.remarks);
        if (!receiptUrl) {
            return res.status(400).json({ message: "Receipt is required" });
        }

        const order = await Order.findOne({
            _id: req.params.id,
            userId: req.user._id,
            "bankTransfer.verificationStatus": "REJECTED",
        });
        if (!order) {
            return res.status(404).json({ message: "Order not found or not rejected" });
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
        order.payment.id = referenceNumber;
        await order.save();

        res.json(order);
    } catch (e) {
        if (e.code === 11000) {
            return res.status(409).json({ message: "This reference number was already used" });
        }
        console.error("resubmitBankTransfer", e);
        res.status(500).json({ message: "Could not resubmit receipt" });
    }
};

// GET /api/user/bank-transfer/orders/:id
export const getMyBankTransferOrder = async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isFinite(id)) {
            return res.status(400).json({ message: "Invalid order id" });
        }

        const order = await Order.findOne({
            _id: id,
            userId: req.user._id,
            "payment.method": "BANK_TRANSFER",
        }).select("bankTransfer grandTotal status createdAt");

        if (!order) {
            return res.status(404).json({ message: "Order not found" });
        }

        res.json(order);
    } catch (e) {
        console.error("getMyBankTransferOrder", e);
        res.status(500).json({ message: "Server error" });
    }
};

// GET /api/user/bank-transfer/orders
export const getMyBankTransferOrders = async (req, res) => {
    try {
        const orders = await Order.find({
            userId: req.user._id,
            "payment.method": "BANK_TRANSFER",
        }).sort({ createdAt: -1 });
        res.json(orders);
    } catch (e) {
        console.error("getMyBankTransferOrders", e);
        res.status(500).json({ message: "Server error" });
    }
};

/* ---------- Admin ---------- */

// GET /api/admin/bank-transfer/orders?verificationStatus=PENDING_VERIFICATION
export const adminListBankTransfers = async (req, res) => {
    try {
        const { verificationStatus } = req.query;
        const filter = { "payment.method": "BANK_TRANSFER" };
        if (verificationStatus) {
            filter["bankTransfer.verificationStatus"] = verificationStatus;
        }

        const orders = await Order.find(filter)
            .sort({ "bankTransfer.submittedAt": -1 })
            .populate("userId", "name email phone");
        res.json(orders);
    } catch (e) {
        console.error("adminListBankTransfers", e);
        res.status(500).json({ message: "Server error" });
    }
};

// PATCH /api/admin/bank-transfer/orders/:id/verify   body: { amountReceived }
export const adminVerifyBankTransfer = async (req, res) => {
    try {
        const amountReceived = Number(req.body.amountReceived);
        if (!amountReceived || amountReceived <= 0) {
            return res.status(400).json({ message: "amountReceived is required" });
        }

        const order = await Order.findOne({
            _id: req.params.id,
            "bankTransfer.verificationStatus": "PENDING_VERIFICATION",
        });
        if (!order) {
            return res.status(404).json({ message: "Order not awaiting verification" });
        }

        if (amountReceived < order.bankTransfer.amountExpected) {
            return res.status(400).json({ message: "Amount received is less than expected" });
        }

        const isAdvance = order.bankTransfer.amountExpected < order.grandTotal;

        order.status = "CHARGED";
        order.payment.status = isAdvance ? "Ad Paid" : "Fully Paid";
        order.paidAmount = amountReceived;
        if (isAdvance) {
            order.advancePaid = amountReceived;
            order.pendingAmount = order.grandTotal - amountReceived;
        }
        order.bankTransfer.verificationStatus = "VERIFIED";
        order.bankTransfer.amountReceived = amountReceived;
        order.bankTransfer.verifiedBy = adminId(req);
        order.bankTransfer.verifiedAt = new Date();
        await order.save();

        // ADAPT (optional): product status -> CONFIRMED, "payment verified" email/push
        res.json(order);
    } catch (e) {
        console.error("adminVerifyBankTransfer", e);
        res.status(500).json({ message: "Server error" });
    }
};

// PATCH /api/admin/bank-transfer/orders/:id/reject   body: { reason }
export const adminRejectBankTransfer = async (req, res) => {
    try {
        const reason = req.body.reason?.trim();
        if (!reason) {
            return res.status(400).json({ message: "Rejection reason is required" });
        }

        const order = await Order.findOneAndUpdate(
            { _id: req.params.id, "bankTransfer.verificationStatus": "PENDING_VERIFICATION" },
            {
                "bankTransfer.verificationStatus": "REJECTED",
                "bankTransfer.rejectionReason": reason,
                "bankTransfer.verifiedBy": adminId(req),
                "bankTransfer.verifiedAt": new Date(),
            },
            { new: true }
        );
        if (!order) {
            return res.status(404).json({ message: "Order not awaiting verification" });
        }
        res.json(order);
    } catch (e) {
        console.error("adminRejectBankTransfer", e);
        res.status(500).json({ message: "Server error" });
    }
};
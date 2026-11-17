import axios from "axios";
import { razorpayInstance } from "../../config/razorpayServices.js";
import { broadcast } from "../../config/websocket.js";
import Coupon from "../../models/adminModels/couponsModule.js";
import Notification from "../../models/adminModels/notificationModel.js";
import Order from "../../models/commonModel/orderModel.js";
import Cart from "../../models/userModels/cartModel.js";
import User from "../../models/userModels/user_model.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";
import crypto from "crypto";
import { PaymentHandler, APIException, SimpleLogger, validateHMAC_SHA256 } from "../../services/paymentHandler.js";
import { publisSNSForOrder } from "../../utils/publisSNSForOrder.js";
import { sendConfirmationEmail } from '../../services/emailService.js';
import dotenv from "dotenv";
dotenv.config();

// common
export const getPincodeValidation = async (req, res, next) => {
    try {
        const { pincode } = req.body;
        const token = "f60efc8d2284eb80f71a13a9ba6d0ff4";

        if (!pincode) {
            throw new Error("Pin code is required");
        }

        const serviceabilityResponse = await axios.post(
            `${process.env.SEQUEL_BASE_URL}/api/checkServiceability`,
            {
                token: token,
                pin_code: pincode.toString(),
            },
            {
                headers: {
                    Authorization: `Bearer ${token}`,
                    "Content-Type": "application/json",
                },
            }
        );

        console.log("Serviceability API Response:", serviceabilityResponse.data);

        if (serviceabilityResponse.status === false) {
            return next(new CustomError("Service not available at this location", 400));
        }

        return sendResponse(res, 200, { message: serviceabilityResponse.data.message });
    } catch (error) {
        if (error) {
            console.error("API Response Error:", error);
        }
        return next(new CustomError(error, 500));
    }
};

// razorpay
export const paymentStepOne = async (req, res, next) => {
    try {
        const { grandTotal, currency } = req.body;

        console.log("graaand", typeof grandTotal)

        const { _id } = req.user;

        const user = await User.findById(_id);

        if (!user) {
            return next(new CustomError("User not found", 404));
        }

        const order = await razorpayInstance.orders.create({
            amount: parseInt(grandTotal * 100),
            currency: currency,
            payment_capture: 1,
            receipt: crypto.randomBytes(10).toString("hex"),
        });

        return sendResponse(res, 200, { order });
    } catch (error) {
        console.log("error", error);
        return next(new CustomError("unexpected error occured", 500));
    }
};

// hdfc
export const paymentStepOneHdfc = async (req, res, next) => {
    const { amount, } = req.body;

    // Use provided order_id from frontend (which matches DB)
    const orderId = `order_${Date.now()}`; // fallback just in case

    const returnUrl = `${process.env.BACKEND_BASE_URL}/user/handlePaymentResponse`;
    const paymentHandler = PaymentHandler.getInstance();
    const customerId = req.user._id;
    const user = await User.findById(customerId);

    try {
        const orderSessionResp = await paymentHandler.orderSession({
            order_id: orderId,
            amount,
            currency: 'INR',
            return_url: returnUrl,
            customer_id: customerId,
            customer_email: user.email,
            customer_phone: user.phone,
            first_name: user.firstName,
            last_name: user.lastName
        });

        return res.status(200).json({
            success: true,
            paymentUrl: orderSessionResp.payment_links.web,
            order: orderSessionResp
        });

    } catch (error) {
        return next(new CustomError(error, 500));
    }
};

export const saveOrderDraft = async (req, res, next) => {
    const userId = req.user?._id;
    const orderId = req.body.order_id || `order_${Date.now()}`; // fallback if not sent
    let isMutlipleOrder = false
    const { billingAddress, saveBillingAddress, products, panImage, panNumber, shippingAddress, gstIN, payment } = req.body;
    if (req.body.products.length > 1) {
        isMutlipleOrder = true
    }
    if (saveBillingAddress && billingAddress) {
        await User.findByIdAndUpdate(
            userId,
            {
                $push: {
                    billingAddress,
                    shippingAddress
                },
                $set: {
                    panImage,
                    panNumber,
                    dlImage: req.body.dlImage,
                    dlNumber: req.body.dlNumber,
                    dlFileName: req.body.dlFileName,
                    dlFileType: req.body.dlFileType,
                }
            },
            { new: true }
        );
    }
    const draft = await Order.create({
        ...req.body,
        hdfc_order_id: orderId,
        isMutlipleOrder,
        userId,
        status: "PENDING",
        payment: {
            ...payment,
            id: orderId,
            status: payment && payment.status ? payment.status : "Fully Paid",
            method: payment && payment.method ? payment.method : "HDFC"
        }
    });

    return sendResponse(res, 200, { message: "Order draft saved", draft });
};

export const handlePaymentResponse = async (req, res, next) => {
    const orderId = req.body.order_id || req.body.orderId;
    const paymentHandler = PaymentHandler.getInstance();
    const token = '14345d072e3882059b83268175cc0f44';

    if (!orderId) return next(new CustomError("Order ID not found", 404));
    console.log("Expected Signature Key ===>", paymentHandler.getResponseKey());
    try {

        const orderStatusResp = await paymentHandler.orderStatus(orderId);

        const isCancelled = req.body?.sdk_status === 'backpressed';

        if (!isCancelled && !validateHMAC_SHA256(req.body, paymentHandler.getResponseKey())) {
            return res.redirect(`${process.env.WEBSITE_BASE_URL}/paymentFailed`);
        }

        const orderStatus = orderStatusResp.status;

        const pendingOrder = await Order.findOne({ hdfc_order_id: orderId, status: "PENDING" });

        if (!pendingOrder) return next(new CustomError("Pending order not found", 404));

        const hasPanDetails =
            Boolean(pendingOrder.panImage && pendingOrder.panNumber);

        const hasDlDetails =
            Boolean(pendingOrder.dlImage && pendingOrder.dlNumber);

        if (!hasPanDetails && !hasDlDetails) {
            return next(
                new CustomError('PAN or driving licence details are required', 400)
            );
        }

        // Only proceed with Sequel + order update if CHARGED
        if (orderStatus === "CHARGED") {
            pendingOrder.status = "CHARGED";

            await pendingOrder.save();

            const user = await User.findById(pendingOrder.userId);

            const fullName = `${user.firstName} ${user.lastName}`;
            await sendConfirmationEmail(pendingOrder, fullName);

            // Prepare Sequel API data
            const billing = pendingOrder.billingAddress;

            const sequelApiData = {
                token,
                location: "domestic",
                shipmentType: "D&J",
                serviceType: "valuable",
                fromStoreCode: "BLRPVJ",
                toAddress: {
                    consignee_name: billing.firstName + " " + billing.lastName,
                    address_line1: billing.unit,
                    address_line: billing.streetAddress || "",
                    pinCode: billing.pincode.toString(),
                    auth_receiver_name: billing.firstName,
                    auth_receiver_phone: billing.phone,
                },
                net_weight: "10",
                gross_weight: "23",
                net_value: pendingOrder?.paidAmount?.toString(),
                codValue: 0,
                no_of_packages: "1",
            };

            try {
                const sequelApiResponse = await axios.post(
                    `${process.env.SEQUEL_BASE_URL}/api/shipment/create`,
                    sequelApiData,
                    {
                        headers: {
                            Authorization: `Bearer ${token}`,
                            "Content-Type": "application/json",
                        },
                    }
                );

                if (sequelApiResponse.data.code === 103) {
                    return res.status(400).json({
                        success: false,
                        message: "Sequel serviceability check failed",
                        error: sequelApiResponse.data,
                    });
                }

            } catch (sequelError) {
                console.error("Sequel API Error:", sequelError.response?.data || sequelError.message);
                return next(new CustomError("Sequel API shipment creation failed", 500));
            }

            // Notification
            const firstName = orderStatusResp?.metadata?.payment_page_sdk_payload?.firstName
            const lastName = orderStatusResp?.metadata?.payment_page_sdk_payload?.lastName
            const phone = orderStatusResp?.metadata?.payment_page_sdk_payload?.customerPhone
            const customerName = `${firstName} ${lastName}`
            const notification = await Notification.create({
                userId: pendingOrder.userId,
                title: "Order created",
                message: `Order created by ${firstName} ${lastName}`,
                orderId: pendingOrder._id,
                notificationType: "ORDER",
                receiver: "admin",
                orderType: pendingOrder.orderType,
                isMutlipleOrder: pendingOrder?.isMutlipleOrder
            });

            await broadcast({ type: "admin-notification", data: notification });

            // Clear cart
            await Cart.deleteMany({ userId: pendingOrder.userId });

            await publisSNSForOrder(`${phone}`, customerName,);

            // Redirect success
            return res.redirect(`${process.env.WEBSITE_BASE_URL}/thankyouPopup?order_id=${orderId}`);
        }

        // Handle failure
        let message = "";
        switch (orderStatus) {
            case "PENDING":
            case "PENDING_VBV":
                message = "Order payment pending";
                break;
            case "AUTHORIZATION_FAILED":
                message = "Order payment authorization failed";
                break;
            case "AUTHENTICATION_FAILED":
                message = "Order payment authentication failed";
                break;
            default:
                message = "Order status: " + orderStatus;
                break;
        }

        return res.redirect(`${process.env.WEBSITE_BASE_URL}/paymentFailed?reason=${encodeURIComponent(message)}`);

    } catch (error) {
        console.error("Payment error:", error);
        return next(new CustomError("Payment verification failed", 500));
    }
};

// razorpay
export const placeOrder = async (req, res, next) => {
    const token = '14345d072e3882059b83268175cc0f44'
    let isMutlipleOrder = false
    const userId = req.user?._id
    const { razorpay_order_id, razorpay_signature, razorpay_payment_id } = req.body

    console.log('req.bosy=====', req.body);

    try {
        const { billingAddress, couponCode, saveBillingAddress, products, panImage, panNumber, shippingAddress, gstIN, paidAmount, payment } = req.body;

        const hasPanDetails = Boolean(panImage && panNumber);
        const hasDlDetails = Boolean(req.body.dlImage && req.body.dlNumber);

        if (!hasPanDetails && !hasDlDetails) {
            return next(
                new CustomError('PAN or driving licence details are required', 400)
            );
        }

        const existingOrder = await Order.findOne({ payment: { id: razorpay_payment_id } });
        if (existingOrder) {
            return sendResponse(res, 200, { message: 'Order already exists', order: existingOrder });
        }

        const sequelApiData = {
            token: token,
            location: "domestic",
            shipmentType: "D&J",
            serviceType: "valuable",
            fromStoreCode: "BLRPVJ",
            toAddress: {
                consignee_name: billingAddress.firstName + " " + billingAddress.lastName,
                address_line1: billingAddress.unit,
                address_line: billingAddress.streetAddress || "",
                pinCode: billingAddress.pincode.toString(),
                auth_receiver_name: billingAddress.firstName,
                auth_receiver_phone: billingAddress.phone,
            },
            net_weight: "10",
            gross_weight: "23",
            net_value: req.body.grandTotal.toString(),
            no_of_packages: "1"
        }
        const sign = razorpay_order_id + "|" + razorpay_payment_id;
        const expectedSign = crypto
            .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
            .update(sign.toString())
            .digest("hex");

        if (razorpay_signature === expectedSign) {
            const sequelApiResponse = await axios.post(
                `${process.env.SEQUEL_BASE_URL}/api/shipment/create`,
                sequelApiData,
                {
                    headers: {
                        Authorization: `Bearer ${token}`,
                        "Content-Type": "application/json",
                    },
                }
            );

            if (sequelApiResponse.code === 103) {
                return res.status(400).json({
                    success: false,
                    message: "Serviceability check failed",
                    error: sequelApiResponse.data
                });
            }

            if (req.body.products.length > 1) {
                isMutlipleOrder = true
            }
            // Create a new order
            const newOrder = await Order.create({
                ...req.body,
                isMutlipleOrder,
                userId,
                hdfc_order_id: razorpay_order_id,
                status: "CHARGED",
                payment: {
                    ...payment,
                    id: razorpay_payment_id,
                    status: payment && payment.status ? payment.status : "Fully Paid",
                    method: payment && payment.method ? payment.method : "RAZORPAY"
                }
            });

            const username = await User.findById(userId);
            const phone = username?.phone;
            const customerName = `${username.firstName} ${username.lastName}`;

            await sendConfirmationEmail(newOrder, customerName);

            // If saveBillingAddress is true, update the user's billing address
            if (saveBillingAddress && billingAddress) {
                await User.findByIdAndUpdate(
                    userId,
                    {
                        $push: {
                            billingAddress,
                            shippingAddress
                        },
                        $set: {
                            panImage,
                            panNumber,
                            dlImage: req.body.dlImage,
                            dlNumber: req.body.dlNumber,
                            dlFileName: req.body.dlFileName,
                            dlFileType: req.body.dlFileType,
                        }
                    },
                    { new: true }
                );
            }

            const notification = await Notification.create({
                userId: userId,
                title: "Order created",
                message: `please check the order created by ${username.firstName} ${username.lastName}`,
                orderId: newOrder?._id,
                notificationType: "ORDER",
                receiver: "admin",
                orderType: newOrder?.orderType,
                isMutlipleOrder: isMutlipleOrder
            })

            await broadcast({
                type: "admin-notification",
                data: notification
            })

            await publisSNSForOrder(`${phone}`, customerName,);
            await Cart.deleteMany({ userId });

            return sendResponse(res, 200, { message: 'Order placed successfully', order: newOrder })
        } else {
            return next(new CustomError("Invalid payment signature", 400));
        }

    } catch (error) {
        return next(new CustomError(error.message || 'Failed to place order', 500));
    }
};

// user get orders
export const getAllorder = async (req, res, next) => {
    const userId = req.user?._id;

    if (!userId) {
        return next(new CustomError("User not found", 401));
    }

    try {
        const page = Math.max(
            1,
            parseInt(req.query.page, 10) || 1
        );

        const size = Math.max(
            1,
            Math.min(parseInt(req.query.size, 10) || 10, 100)
        );

        const sort = String(
            req.query.sort || "newest"
        ).toLowerCase();

        const sortCriteria =
            sort === "oldest"
                ? { createdAt: 1 }
                : { createdAt: -1 };

        const filter = {
            userId,
            $or: [
                { status: "CHARGED" },
                {
                    status: "PENDING",
                    "payment.method": "BANK_TRANSFER",
                    "bankTransfer.verificationStatus": {
                        $in: [
                            "PENDING_VERIFICATION",
                            "VERIFIED",
                        ],
                    },
                },
            ],
        };

        const totalOrders = await Order.countDocuments(filter);

        const orders = await Order.find(filter)
            .select(
                "_id status grandTotal total discount createdAt products payment bankTransfer orderType isMutlipleOrder pendingAmount advancePaid paidAmount"
            )
            .populate(
                "products.productId",
                "productName featurerdImage"
            )
            .sort(sortCriteria)
            .skip((page - 1) * size)
            .limit(size)
            .lean();

        const totalPages = Math.ceil(totalOrders / size);

        return sendResponse(res, 200, {
            orders,
            totalOrders,
            totalPages,
            pageOrders: orders.length,
            isFirst: page === 1,
            isLast: page >= totalPages || totalPages === 0,
            hasNext: page < totalPages,
            hasPrevious: page > 1,
        });
    } catch (err) {
        console.error("[getAllorder] Failed to fetch orders:", err);

        return next(
            new CustomError("Failed to fetch orders", 500)
        );
    }
};

export const getorderDetails = async (req, res, next) => {
    const { id } = req.params
    try {
        const data = await Order.findOne({ _id: id })
        return sendResponse(res, 200, data)
    } catch (err) {
        return next(new CustomError())
    }
};

// ======================================================
// REMAINING PAYMENT HELPERS
// ======================================================

const getOrderPending = (order) => {
    if (/fully\s*paid/i.test(String(order?.payment?.status ?? ""))) {
        return 0;
    }

    if (order?.isMutlipleOrder === true && Array.isArray(order?.products)) {
        const productsPending = order.products.reduce(
            (sum, item) => sum + Number(item?.pendingAmount ?? 0),
            0
        );

        if (productsPending > 0) {
            return productsPending;
        }
    }

    const backendPending = Number(order?.pendingAmount ?? 0);

    if (backendPending > 0) {
        return backendPending;
    }

    return Math.max(
        0,
        Number(order?.grandTotal ?? 0) - Number(order?.paidAmount ?? 0)
    );
};

/*
 * Adds a VERIFIED entry to order.remainingPayments so HDFC / Razorpay
 * payments appear in the admin history next to bank transfers.
 * Safe no-op if the schema does not have the field yet.
 */
const logGatewayRemainingPayment = (order, { method, amount, reference }) => {
    if (!order.schema.path("remainingPayments")) {
        return;
    }

    order.remainingPayments.push({
        method,
        amount: Number(amount),
        referenceNumber: reference,
        status: "VERIFIED",
        submittedAt: new Date(),
        reviewedAt: new Date(),
    });
};

// pending amount for razorpay (single product)
export const payRemainingprice = async (req, res, next) => {
    const userId = req.user?._id;
    const { razorpay_order_id, razorpay_signature, razorpay_payment_id, id } = req.body;

    try {
        const sign = razorpay_order_id + "|" + razorpay_payment_id;
        const expectedSign = crypto
            .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
            .update(sign.toString())
            .digest("hex");

        if (razorpay_signature !== expectedSign) {
            return next(new CustomError("Invalid payment signature", 400));
        }

        const order = await Order.findOne({ _id: id, userId });

        if (!order) {
            return next(new CustomError("Order not found", 404));
        }

        const pendingBefore = getOrderPending(order);

        // Already paid: return the order without changing anything.
        if (pendingBefore <= 0) {
            return sendResponse(res, 200, order);
        }

        order.pendingAmount = 0;
        order.paidAmount = Number(order.grandTotal || 0);
        order.advancePaid = 0;

        if (Array.isArray(order.products)) {
            order.products.forEach((product) => {
                product.pendingAmount = 0;
            });

            order.markModified("products");
        }

        if (!order.payment) {
            order.payment = {};
        }

        order.payment.status = "Fully Paid";
        order.markModified("payment");

        logGatewayRemainingPayment(order, {
            method: "RAZORPAY",
            amount: pendingBefore,
            reference: razorpay_payment_id,
        });

        const data = await order.save();

        const username = await User.findById(userId);

        const notification = await Notification.create({
            userId: userId,
            title: "Pending Amount paid",
            message: `pending amount paid for  the order ${id}  by ${username.firstName} ${username.lastName}`,
            orderId: id,
            notificationType: "ORDER",
            receiver: "admin",
        });

        await broadcast({
            type: "admin-notification",
            data: notification
        });

        return sendResponse(res, 200, data);
    } catch (err) {
        console.error("Error in payRemainingprice:", err);
        return next(new CustomError("Something went wrong", 500));
    }
};

// pending amount for razorpay (multiple products)
export const payRemainingpriceForMultiplleProduct = async (req, res, next) => {
    const userId = req.user?._id;
    const { razorpay_order_id, razorpay_signature, razorpay_payment_id, id } = req.body;

    try {
        const sign = razorpay_order_id + "|" + razorpay_payment_id;
        const expectedSign = crypto
            .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
            .update(sign.toString())
            .digest("hex");

        if (razorpay_signature !== expectedSign) {
            return next(new CustomError("Invalid payment signature", 400));
        }

        const order = await Order.findOne({ _id: id, userId });

        if (!order) {
            return next(new CustomError("Order not found", 404));
        }

        const pendingBefore = getOrderPending(order);

        // Already paid: return the order without changing anything.
        if (pendingBefore <= 0) {
            return sendResponse(res, 200, order);
        }

        // Set each product's pendingAmount to 0
        order.products = order.products.map(product => ({
            ...product.toObject(),
            pendingAmount: 0,
        }));

        order.pendingAmount = 0;
        order.paidAmount = Number(order.grandTotal || 0);

        order.payment.status = "Fully Paid";
        order.markModified("payment");

        logGatewayRemainingPayment(order, {
            method: "RAZORPAY",
            amount: pendingBefore,
            reference: razorpay_payment_id,
        });

        const updatedOrder = await order.save();

        const username = await User.findById(userId);

        const notification = await Notification.create({
            userId: userId,
            title: "Pending Amount paid",
            message: `Pending amount paid for the order ${id} by ${username.firstName} ${username.lastName}`,
            orderId: id,
            notificationType: "ORDER",
            receiver: "admin",
        });

        await broadcast({
            type: "admin-notification",
            data: notification
        });

        return sendResponse(res, 200, updatedOrder);

    } catch (err) {
        console.error("Error in payRemainingpriceForMultiplleProduct:", err);
        return next(new CustomError("Something went wrong", 500));
    }
};

// pending amount for hdfc
export const payPendingAmountHdfc = async (req, res, next) => {
    const { amount, originalOrderId } = req.body;

    // Use provided order_id from frontend (which matches DB)
    const orderId = `order_${Date.now()}`; // fallback just in case

    const returnUrl = `${process.env.BACKEND_BASE_URL}/user/handlePaymentResponseForPendingAmount`;
    const paymentHandler = PaymentHandler.getInstance();
    const customerId = req.user._id;
    const user = await User.findById(customerId);

    try {

        await Order.findOneAndUpdate({
            hdfc_order_id: originalOrderId
        }, {
            $set: {
                new_hdfc_order_id: orderId
            }
        }, { new: true })

        const orderSessionResp = await paymentHandler.orderSession({
            order_id: orderId,
            amount,
            currency: 'INR',
            return_url: returnUrl,
            customer_id: customerId,
            customer_email: user.email,
            customer_phone: user.phone,
            first_name: user.firstName,
            last_name: user.lastName
        });

        return res.status(200).json({
            success: true,
            paymentUrl: orderSessionResp.payment_links.web,
            order: orderSessionResp
        });

    } catch (error) {
        return next(new CustomError(error, 500));
    }
};

// ======================================================
// NEW: BANK TRANSFER / INTERNATIONAL WIRE FOR THE REMAINING AMOUNT
// Adds a PENDING_VERIFICATION entry to order.remainingPayments.
// The order is NOT marked fully paid here; an admin approves it later.
// ======================================================
export const submitRemainingBankTransfer = async (req, res, next) => {
    const userId = req.user?._id;
    const { id } = req.params;
    const { amount, paymentMethod, receiptUrl, referenceNumber, remarks } = req.body;

    try {
        if (!userId) {
            return next(new CustomError("User not found", 401));
        }

        if (!receiptUrl || typeof receiptUrl !== "string") {
            return next(new CustomError("Receipt is required", 400));
        }

        const parsedAmount = Number(amount);
        if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
            return next(new CustomError("Valid amount is required", 400));
        }

        // Only the owner of the order can submit a receipt.
        const order = await Order.findOne({ _id: id, userId });

        if (!order) {
            return next(new CustomError("Order not found", 404));
        }

        if (getOrderPending(order) <= 0) {
            return next(new CustomError("This order has no pending amount", 400));
        }

        // One receipt at a time: wait for the admin to review the last one.
        const alreadyWaiting = (order.remainingPayments || []).some(
            (entry) => entry.status === "PENDING_VERIFICATION"
        );

        if (alreadyWaiting) {
            return next(
                new CustomError(
                    "A receipt is already waiting for verification for this order",
                    400
                )
            );
        }

        const cleanReference = String(referenceNumber || "").trim();

        // The same reference number cannot be reused (rejected ones are ignored).
        if (cleanReference) {
            const duplicate = await Order.exists({
                remainingPayments: {
                    $elemMatch: {
                        referenceNumber: cleanReference,
                        status: { $ne: "REJECTED" },
                    },
                },
            });

            if (duplicate) {
                return next(
                    new CustomError("This reference number has already been used", 400)
                );
            }
        }

        // Must match the schema enum.
        const method = /wire|international/i.test(String(paymentMethod || ""))
            ? "INTERNATIONAL_WIRE"
            : "BANK_TRANSFER";

        // $push avoids re-validating the whole (possibly older) order document.
        await Order.updateOne(
            { _id: id, userId },
            {
                $push: {
                    remainingPayments: {
                        method,
                        amount: parsedAmount,
                        receiptUrl,
                        referenceNumber: cleanReference || undefined,
                        remarks: String(remarks || "").trim() || undefined,
                        status: "PENDING_VERIFICATION",
                        submittedAt: new Date(),
                    },
                },
            }
        );

        // Tell the admin, same as the other payment flows.
        try {
            const username = await User.findById(userId);

            const notification = await Notification.create({
                userId,
                title: "Remaining payment receipt submitted",
                message: `Receipt for the remaining amount of order ${id} submitted by ${username?.firstName ?? ""} ${username?.lastName ?? ""}`,
                orderId: id,
                notificationType: "ORDER",
                receiver: "admin",
                isMutlipleOrder: order.isMutlipleOrder,
            });

            await broadcast({
                type: "admin-notification",
                data: notification,
            });
        } catch (notifyErr) {
            // A notification failure must not fail the submission.
            console.error("[submitRemainingBankTransfer] notify failed:", notifyErr?.message);
        }

        return res.status(200).json({
            success: true,
            message: "Receipt submitted. We will verify it shortly.",
        });
    } catch (err) {
        console.error("Error in submitRemainingBankTransfer:", err);
        return next(new CustomError("Failed to submit receipt", 500));
    }
};

export const handlePaymentResponseForPendingAmount = async (req, res, next) => {
    const orderId = req.body.order_id || req.body.orderId;

    const paymentHandler = PaymentHandler.getInstance();

    if (orderId === undefined) {
        return next(new CustomError("order ID not found", 404))
    }

    try {
        const orderStatusResp = await paymentHandler.orderStatus(orderId);
        if (validateHMAC_SHA256(req.body, paymentHandler.getResponseKey()) === false) {
            return next(new CustomError("Signature verification failed"));
        }
        const orderStatus = orderStatusResp.status;
        const pendingOrder = await Order.findOne({ new_hdfc_order_id: orderId, });

        if (!pendingOrder) return next(new CustomError("Pending order not found", 404));

        if (orderStatus === "CHARGED") {
            const pendingBefore = getOrderPending(pendingOrder);

            // Skip the update if this callback was already processed.
            if (pendingBefore > 0) {
                pendingOrder.pendingAmount = 0;
                pendingOrder.paidAmount = Number(pendingOrder.grandTotal || 0);

                pendingOrder.products.forEach(product => {
                    product.pendingAmount = 0;
                });

                pendingOrder.payment.status = "Fully Paid";
                pendingOrder.markModified("payment");

                logGatewayRemainingPayment(pendingOrder, {
                    method: "HDFC",
                    amount: pendingBefore,
                    reference: orderId,
                });

                await pendingOrder.save();

                const username = await User.findById(pendingOrder?.userId)
                const notification = await Notification.create({
                    userId: pendingOrder?.userId,
                    title: "Pending Amount paid",
                    message: `pending amount paid for  the order ${pendingOrder?._id}  by ${username.firstName} ${username.lastName}`,
                    orderId: pendingOrder?._id,
                    notificationType: "ORDER",
                    receiver: "admin",
                    isMutlipleOrder: pendingOrder?.isMutlipleOrder
                })

                await broadcast({
                    type: "admin-notification",
                    data: notification
                })
            }
            return res.redirect(`${process.env.WEBSITE_BASE_URL}/thankyouPopup?order_id=${orderId}`);
        }

        let message = "";
        switch (orderStatus) {
            case "PENDING":
            case "PENDING_VBV":
                message = "Order payment pending";
                break;
            case "AUTHORIZATION_FAILED":
                message = "Order payment authorization failed";
                break;
            case "AUTHENTICATION_FAILED":
                message = "Order payment authentication failed";
                break;
            default:
                message = "Order status: " + orderStatus;
                break;
        }
        return res.redirect(`${process.env.WEBSITE_BASE_URL}/paymentFailed?reason=${encodeURIComponent(message)}`);

    } catch (error) {
        console.error(error);
        return next(new CustomError(error, 500))
    }
};

const makeOrderStatusResponse = (title, message, req, response) => {
    let inputParamsTableRows = "";
    for (const [key, value] of Object.entries(req.body)) {
        const pvalue = value !== null ? JSON.stringify(value) : "";
        inputParamsTableRows += `<tr><td>${key}</td><td>${pvalue}</td></tr>`;
    }

    let orderTableRows = "";
    for (const [key, value] of Object.entries(response)) {
        const pvalue = value !== null ? JSON.stringify(value) : "";
        orderTableRows += `<tr><td>${key}</td><td>${pvalue}</td></tr>`;
    }

    return `
          <html>
          <head>
              <title>${title}</title>
          </head>
          <body>
              <h1>${message}</h1>
  
              <center>
                  <font size="4" color="blue"><b>Return url request body params</b></font>
                  <table border="1">
                      ${inputParamsTableRows}
                  </table>
              </center>
  
              <center>
                  <font size="4" color="blue"><b>Response received from order status payment server call</b></font>
                  <table border="1">
                      ${orderTableRows}
                  </table>
              </center>
          </body>
          </html>
      `;
};
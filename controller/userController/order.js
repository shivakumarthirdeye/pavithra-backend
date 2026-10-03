// [SERVER] controller/userController/order.js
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

// ---------------------------------------------------------------------------
// Payment status rules
//   Pending    -> draft created, HDFC has not confirmed anything yet
//   Fully Paid -> set ONLY after HDFC reports CHARGED (or "Ad Paid" if the
//   Ad Paid     customer chose advance payment at checkout)
//   Failed     -> HDFC reported a terminal failure / user cancelled
// ---------------------------------------------------------------------------

// Terminal HDFC failure statuses. Add any others your HDFC dashboard shows.
// Anything not listed (e.g. PENDING, PENDING_VBV) stays "Pending".
const FAILED_STATUSES = [
    "AUTHORIZATION_FAILED",
    "AUTHENTICATION_FAILED",
    "JUSPAY_DECLINED",
    "CANCELLED",
    "AUTO_REFUNDED"
];

// Only touches orders that are not already confirmed as paid.
const markPaymentFailed = async (hdfcOrderId) => {
    await Order.updateOne(
        { hdfc_order_id: hdfcOrderId, status: "PENDING" },
        { $set: { "payment.status": "Failed" } }
    );
};

const getFailureMessage = (orderStatus) => {
    switch (orderStatus) {
        case "PENDING":
        case "PENDING_VBV":
            return "Order payment pending";
        case "AUTHORIZATION_FAILED":
            return "Order payment authorization failed";
        case "AUTHENTICATION_FAILED":
            return "Order payment authentication failed";
        default:
            return "Order status: " + orderStatus;
    }
};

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
        // return sendResponse(res, 200, { message: "Service available (bypassed for local testing)" });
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
    try {
        const userId = req.user?._id;
        const orderId = req.body.order_id || `order_${Date.now()}`; // fallback if not sent
        const { billingAddress, saveBillingAddress, products, panImage, panNumber, shippingAddress, payment } = req.body;

        const isMutlipleOrder = Array.isArray(products) && products.length > 1;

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
                status: "Pending", // never trust the client; the HDFC callback decides
                requestedStatus: payment?.status === "Ad Paid" ? "Ad Paid" : "Fully Paid",
                method: payment?.method || "HDFC"
            }
        });

        return sendResponse(res, 200, { message: "Order draft saved", draft });
    } catch (error) {
        console.error("saveOrderDraft error:", error);
        return next(new CustomError("Failed to save order draft", 500));
    }
};

export const handlePaymentResponse = async (req, res, next) => {
    const orderId = req.body.order_id || req.body.orderId;
    const paymentHandler = PaymentHandler.getInstance();
    const token = '14345d072e3882059b83268175cc0f44';

    if (!orderId) return next(new CustomError("Order ID not found", 404));

    try {
        const isCancelled = req.body?.sdk_status === 'backpressed';

        // 1. Signature check (no DB write here: an unsigned request must not change an order)
        if (!isCancelled && !validateHMAC_SHA256(req.body, paymentHandler.getResponseKey())) {
            return res.redirect(`${process.env.WEBSITE_BASE_URL}/paymentFailed`);
        }

        // 2. Ask HDFC for the real status (server to server)
        const orderStatusResp = await paymentHandler.orderStatus(orderId);
        const orderStatus = orderStatusResp.status;

        // 3. Find the order (any status, so duplicate callbacks are safe)
        const order = await Order.findOne({ hdfc_order_id: orderId });
        if (!order) return next(new CustomError("Order not found", 404));

        // Already processed: don't run shipment/email/notification twice
        if (order.status === "CHARGED") {
            return res.redirect(`${process.env.WEBSITE_BASE_URL}/thankyouPopup?order_id=${orderId}`);
        }

        // 4. User cancelled the payment page
        if (isCancelled && orderStatus !== "CHARGED") {
            await markPaymentFailed(orderId);
            return res.redirect(`${process.env.WEBSITE_BASE_URL}/paymentFailed?reason=${encodeURIComponent("Payment cancelled")}`);
        }

        // 5. SUCCESS
        if (orderStatus === "CHARGED") {
            if (!order.panImage || !order.panNumber) {
                return next(new CustomError('pan details is required', 400));
            }

            order.status = "CHARGED";
            order.payment.status = order.payment.requestedStatus || "Fully Paid";
            await order.save();

            const user = await User.findById(order.userId);
            const fullName = `${user.firstName} ${user.lastName}`;
            await sendConfirmationEmail(order, fullName);

            // 📦 Prepare Sequel API data
            const billing = order.billingAddress;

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
                net_value: order?.paidAmount?.toString(),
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

            // ✅ Notification
            const payload = orderStatusResp?.metadata?.payment_page_sdk_payload;
            const firstName = payload?.firstName;
            const lastName = payload?.lastName;
            const phone = payload?.customerPhone;
            const customerName = `${firstName} ${lastName}`;

            const notification = await Notification.create({
                userId: order.userId,
                title: "Order created",
                message: `Order created by ${firstName} ${lastName}`,
                orderId: order._id,
                notificationType: "ORDER",
                receiver: "admin",
                orderType: order.orderType,
                isMutlipleOrder: order?.isMutlipleOrder
            });

            await broadcast({ type: "admin-notification", data: notification });

            // ✅ Clear cart
            await Cart.deleteMany({ userId: order.userId });

            await publisSNSForOrder(`${phone}`, customerName);

            // ✅ Redirect success
            return res.redirect(`${process.env.WEBSITE_BASE_URL}/thankyouPopup?order_id=${orderId}`);
        }

        // 6. FAILURE or still pending
        if (FAILED_STATUSES.includes(orderStatus)) {
            order.payment.status = "Failed";
            await order.save();
        }

        const message = getFailureMessage(orderStatus);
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

    try {
        const { billingAddress, saveBillingAddress, panImage, panNumber, shippingAddress, payment } = req.body;

        if (!panImage || !panNumber) {
            return next(new CustomError('pan details is required', 400))
        }

        // fixed: match the nested field, not the whole embedded object
        const existingOrder = await Order.findOne({ "payment.id": razorpay_payment_id });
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

            // fixed: the code is inside .data (same as the HDFC flow)
            if (sequelApiResponse.data?.code === 103) {
                return res.status(400).json({
                    success: false,
                    message: "Serviceability check failed",
                    error: sequelApiResponse.data
                });
            }

            if (req.body.products.length > 1) {
                isMutlipleOrder = true
            }

            // Signature is verified, so the payment is real
            const newOrder = await Order.create({
                ...req.body,
                isMutlipleOrder,
                userId,
                hdfc_order_id: razorpay_order_id,
                status: "CHARGED",
                payment: {
                    ...payment,
                    id: razorpay_payment_id,
                    status: payment?.status === "Ad Paid" ? "Ad Paid" : "Fully Paid",
                    method: payment?.method || "RAZORPAY"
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

            await publisSNSForOrder(`${phone}`, customerName);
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
    const userId = req.user._id;

    try {
        let { page = 1, size = 10, sort = "newest" } = req.query;
        page = Math.max(1, parseInt(page, 10));
        size = Math.max(1, Math.min(parseInt(size, 10), 100));

        const sortCriteria = sort.toLowerCase() === "oldest" ? { createdAt: 1 } : { createdAt: -1 };

        const filter = { userId, status: "CHARGED" };
        const totalOrders = await Order.countDocuments(filter);

        const orders = await Order.find(filter).select("_id status grandTotal total discount createdAt").select("products.orderType products.productId")
            .populate("products.productId", "productName featurerdImage").sort(sortCriteria).skip((page - 1) * size).limit(size).lean();

        const totalPages = Math.ceil(totalOrders / size);
        const pageOrders = orders.length;
        const isFirst = page === 1;
        const isLast = page === totalPages || totalPages === 0;
        const hasNext = page < totalPages;
        const hasPrevious = page > 1;

        return sendResponse(res, 200, { orders, totalOrders, totalPages, pageOrders, isFirst, isLast, hasNext, hasPrevious });
    } catch (err) {
        return next(new CustomError("Failed to fetch orders", 500));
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

// pending amount for razorpay
export const payRemainingprice = async (req, res, next) => {

    const userId = req.user?._id
    const { razorpay_order_id, razorpay_signature, razorpay_payment_id, id } = req.body
    try {
        const sign = razorpay_order_id + "|" + razorpay_payment_id;
        const expectedSign = crypto
            .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
            .update(sign.toString())
            .digest("hex");

        if (razorpay_signature === expectedSign) {

            const data = await Order.findByIdAndUpdate(id, {
                $set: {
                    pendingAmount: 0,
                    advancePaid: 0,
                    'payment.status': 'Fully Paid'
                },

            }, { new: true })

            const username = await User.findById(userId)

            const notification = await Notification.create({
                userId: userId,
                title: "Pending Amount paid",
                message: `pending amount paid for  the order ${id}  by ${username.firstName} ${username.lastName}`,
                orderId: id,
                notificationType: "ORDER",
                receiver: "admin",
            })

            await broadcast({
                type: "admin-notification",
                data: notification
            })

            return sendResponse(res, 200, data)

        } else {
            return next(new CustomError("Invalid payment signature", 400));
        }
    } catch (err) {
        return next(new CustomError())
    }
};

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

        const order = await Order.findById(id);
        if (!order) return next(new CustomError("Order not found", 404));

        // ✅ Set each product's pendingAmount to 0
        order.products = order.products.map(product => ({
            ...product.toObject(),  // Convert Mongoose doc to plain object
            pendingAmount: 0,
            adPaymentAmount: 0
        }));

        // ✅ Set order level pendingAmount and payment status
        order.pendingAmount = 0;
        order.payment.status = "Fully Paid";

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
        console.error("Error in payRemainingprice:", err);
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

// Pending-amount top-up. A failed top-up must NOT mark the original order as
// Failed (it was already paid/advance-paid), so only the CHARGED branch writes.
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
            pendingOrder.pendingAmount = 0;
            pendingOrder.advancePaid = 0;

            pendingOrder.products.forEach(product => {
                product.pendingAmount = 0;
                product.adPaymentAmount = 0;
            });

            pendingOrder.payment.status = "Fully Paid";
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

            return res.redirect(`${process.env.WEBSITE_BASE_URL}/thankyouPopup?order_id=${orderId}`);
        }

        const message = getFailureMessage(orderStatus);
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
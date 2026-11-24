import moment from "moment/moment.js";
import Order from "../../models/commonModel/orderModel.js";
import Review from "../../models/commonModel/reviewsModel.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";
import { FLOW, MTO_ALL, latestName, isMtoOnlyStatus, expandStatusFilter } from '../../utils/madeToOrderStatus.js';
import { notifyOrderEvent, notificationTypeForStatus } from "../../services/userNotificationService.js";


export const getOrderStatistics = async (req, res, next) => {
    try {
        let statistics = {};

        // Aggregate total statistics considering only the latest product status
        const totalStats = await Order.aggregate([
            {
                $match: {
    isTrashed: false,
    $nor: [
        {
            status: "PENDING",
            "payment.method": "HDFC"
        }
    ]
}// Remove orderType filter
            },
            {
                $unwind: "$products"  // Unwind the products array to access status inside products
            },
            {
                $addFields: {
                    latestStatus: { $arrayElemAt: [{ $reverseArray: "$products.status" }, 0] } // Get latest status from each product
                }
            },
            {
                $group: {
                    _id: "$latestStatus.name", // Group by latest status name
                    totalCount: { $sum: 1 }
                }
            }
        ]);

        // Get today's date range
        const date = new Date();
        const startDate = new Date(date.setHours(0, 0, 0, 0));
        const endDate = new Date(date.setHours(23, 59, 59, 999));

        // Aggregate today's statistics considering only the latest status
        const todayStats = await Order.aggregate([
            {
                $match: {
                    createdAt: { $gte: startDate, $lt: endDate },
                    isTrashed: false
                }
            },
            {
                $unwind: "$products" // Unwind products to access statuses
            },
            {
                $addFields: {
                    latestStatus: { $arrayElemAt: [{ $reverseArray: "$products.status" }, 0] } // Get latest status per product
                }
            },
            {
                $group: {
                    _id: "$latestStatus.name",
                    totalCount: { $sum: 1 }
                }
            }
        ]);

        // Format statistics
        totalStats.forEach((item) => {
            const todayStat = todayStats.find((elm) => elm._id === item._id);
            statistics[item._id] = {
                totalCount: item.totalCount,
                todayCount: todayStat ? todayStat.totalCount : 0
            };
        });

        return res.status(200).json(statistics);
    } catch (err) {
        console.error(err);
        return next(new CustomError());
    }
};

export const getAllOrder = async (req, res, next) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;
        const search = req.query.search || "";
        const status = req.query.status || "";
        const sortBy = req.query.sortBy || "createdAt";
        const order = req.query.order === "asc" ? 1 : -1;
        const filter = req.query.filter || ""
        const isMutlipleOrder = req.query.isMutlipleOrder?.toLowerCase() === 'true';


        let dateFilter = {};

        switch (filter) {
            case "12 Months":
                dateFilter = { createdAt: { $gte: moment().subtract(12, "months").toDate() } };
                break;
            case "30 Days":
                dateFilter = { createdAt: { $gte: moment().subtract(30, "days").toDate() } };
                break;
            case "7 Days":
                dateFilter = { createdAt: { $gte: moment().subtract(7, "days").toDate() } };
                break;
            case "24 Hour":
                dateFilter = { createdAt: { $gte: moment().subtract(24, "hours").toDate() } };
                break;
            default:
                dateFilter = {};
                break;
        }

        // Function to check if a date is valid
        const isValidDate = (date) => !isNaN(new Date(date).getTime());

        const startDate = isValidDate(req.query.startDate) ? new Date(req.query.startDate) : null;
        const endDate = isValidDate(req.query.endDate) ? new Date(req.query.endDate) : null;

        // Initialize dynamic match conditions
        const matchConditions = {
    isTrashed: false,
    isMutlipleOrder,
    $nor: [
        {
            status: "PENDING",
            "payment.method": "HDFC"
        }
    ]
};

        if (startDate && endDate) {
            matchConditions.createdAt = { $gte: startDate, $lte: endDate };
        } else if (startDate) {
            matchConditions.createdAt = { $gte: startDate };
        } else if (endDate) {
            matchConditions.createdAt = { $lte: endDate };
        }
        Object.assign(matchConditions, dateFilter);

        console.log(matchConditions, "multipleOrder");

        const result = await Order.aggregate([
            { $match: matchConditions },

            // Flatten products so each can be evaluated individually
            { $unwind: "$products" },

            // Get the last status for each product
            {
                $addFields: {
                    status: {
                        $arrayElemAt: ["$products.status", -1]
                    }
                }
            },

            // Match only the documents where the last status matches filter
            ...(status
                ? [{
                    $match: {
                        "status.name": { $in: expandStatusFilter(status) }
                    }
                }]
                : []),

            // Lookup user
            {
                $lookup: {
                    from: "users",
                    localField: "userId",
                    foreignField: "_id",
                    as: "customer"
                }
            },
            {
                $unwind: {
                    path: "$customer",
                    preserveNullAndEmptyArrays: true
                }
            },

            // Lookup product details
            {
                $lookup: {
                    from: "products",
                    localField: "products.productId",
                    foreignField: "_id",
                    as: "productDetails"
                }
            },

            // Project relevant fields
            {
                $project: {
                    _id: 1,
                    createdAt: 1,
                    grandTotal: 1,
                    advancePaid: 1,
                    orderType: 1,
                    payment: 1,
                    "bankTransfer.verificationStatus": 1,   // NEW: needed for "Bank Transfer" label
                    "customer.firstName": 1,
                    "customer.lastName": 1,
                    "customer.email": 1,
                    "productDetails.productName": 1,
                    "productId": "$products.productId",
                    status: "$status"
                }
            },

            // Sort
            { $sort: { [sortBy]: order } },

            // Pagination
            {
                $facet: {
                    data: [
                        { $skip: (page - 1) * limit },
                        { $limit: limit }
                    ],
                    totalCount: [
                        { $count: "count" }
                    ]
                }
            }
        ]);


        const data = result[0].data;
        const totalItems = result[0].totalCount[0]?.count || 0;
        const totalPages = Math.ceil(totalItems / limit);

        return sendResponse(res, 200, data, {
            totalPages,
            currentPage: page,
            limit,
            totalItems
        });

    } catch (err) {
        console.error("Error Details:", err);
        return next(new CustomError("Failed to fetch orders", 500));
    }
};

export const getAllOrderWithMultipleProducts = async (req, res, next) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;
        const search = req.query.search || "";
        const sortBy = req.query.sortBy || "createdAt";
        const order = req.query.order === "asc" ? 1 : -1;
        const filter = req.query.filter || "";

        let dateFilter = {};

        switch (filter) {
            case "12 Months":
                dateFilter = { createdAt: { $gte: moment().subtract(12, "months").toDate() } };
                break;
            case "30 Days":
                dateFilter = { createdAt: { $gte: moment().subtract(30, "days").toDate() } };
                break;
            case "7 Days":
                dateFilter = { createdAt: { $gte: moment().subtract(7, "days").toDate() } };
                break;
            case "24 Hour":
                dateFilter = { createdAt: { $gte: moment().subtract(24, "hours").toDate() } };
                break;
            default:
                dateFilter = {};
                break;
        }

        // Function to check if a date is valid
        const isValidDate = (date) => !isNaN(new Date(date).getTime());

        const startDate = isValidDate(req.query.startDate) ? new Date(req.query.startDate) : null;
        const endDate = isValidDate(req.query.endDate) ? new Date(req.query.endDate) : null;

        // Initialize dynamic match conditions
        const matchConditions = {
    isTrashed: false,
    $nor: [
        {
            status: "PENDING",
            "payment.method": "HDFC"
        }
    ]
};

        if (startDate && endDate) {
            matchConditions.createdAt = { $gte: startDate, $lte: endDate };
        } else if (startDate) {
            matchConditions.createdAt = { $gte: startDate };
        } else if (endDate) {
            matchConditions.createdAt = { $lte: endDate };
        }
        Object.assign(matchConditions, dateFilter);

        const data = await Order.aggregate([
            { $match: matchConditions },

            // Lookup User details (Only fetch name & email)
            {
                $lookup: {
                    from: "users",
                    localField: "userId",
                    foreignField: "_id",
                    as: "customer"
                }
            },
            {
                $unwind: {
                    path: "$customer",
                    preserveNullAndEmptyArrays: true
                }
            },

            // Lookup Product details
            {
                $lookup: {
                    from: "products",
                    localField: "products.productId",
                    foreignField: "_id",
                    as: "productDetails"
                }
            },

            // ** Apply product name search after lookup **
            ...(search
                ? [
                    {
                        $match: {
                            "productDetails.productName": { $regex: new RegExp(search, "i") }
                        }
                    }
                ]
                : []),

            // Project only necessary fields (status removed)
            {
                $project: {
                    "customer.firstName": 1,
                    "customer.lastName": 1,
                    "customer.email": 1,
                    "productDetails.productName": 1,
                    "orderType": 1,
                    "createdAt": 1,
                    "payment": 1,
                    "bankTransfer.verificationStatus": 1,   // NEW
                    "grandTotal": 1,
                    "advancePaid": 1
                }
            },

            { $sort: { [sortBy]: order } },
            { $skip: (page - 1) * limit },
            { $limit: limit }
        ]);

        const totalItems = await Order.countDocuments(matchConditions);
        const totalPages = Math.ceil(totalItems / limit);

        return sendResponse(res, 200, data, {
            totalPages,
            currentPage: page,
            limit,
            totalItems
        });
    } catch (err) {
        console.error("Error Details:", err);
        return next(new CustomError("Failed to fetch orders", 500));
    }
};

export const getAllOrderExport = async (req, res, next) => {
    try {
        const isTrashed = req.query.isTrashed === "true" ? true : false;

        const matchConditions = {
    isTrashed: isTrashed,
    $nor: [
        {
            status: "PENDING",
            "payment.method": "HDFC"
        }
    ]
};

        const data = await Order.aggregate([
            { $match: matchConditions },

            // Sort by newest first
            { $sort: { createdAt: -1 } },

            // Lookup User details
            {
                $lookup: {
                    from: "users",
                    localField: "userId",
                    foreignField: "_id",
                    as: "customer"
                }
            },
            {
                $unwind: {
                    path: "$customer",
                    preserveNullAndEmptyArrays: true
                }
            },

            // Lookup Product details
            {
                $lookup: {
                    from: "products",
                    localField: "products.productId",
                    foreignField: "_id",
                    as: "productDetails"
                }
            },

            // Only return necessary fields
            {
                $project: {
                    "customer.firstName": 1,
                    "customer.lastName": 1,
                    "customer.email": 1,
                    "productDetails": 1,
                    "orderType": 1,
                    "status": { $arrayElemAt: ["$products.status", -1] },
                    "createdAt": 1,
                    "payment": 1,
                    "bankTransfer.verificationStatus": 1,   // NEW
                    "grandTotal": 1,
                    "advancePaid": 1,
                }
            }
        ]);

        return sendResponse(res, 200, data);
    } catch (err) {
        console.error(err);
        return next(new CustomError("Failed to fetch orders", 500));
    }
};

export const getorderDetails = async (req, res, next) => {
    const { id } = req.params;
    try {
        const data = await Order.findById(id)
            .populate("userId", "email firstName lastName phone")
            .populate("products.productId");

        if (!data) {
            return next(new CustomError("Order not found", 404));
        }

        return sendResponse(res, 200, { data })

    } catch (err) {
        console.log(err);
        return next(new CustomError("Failed to fetch order details", 500));
    }
};


export const trashOrder = async (req, res, next) => {
    try {
        const orderId = req.params.id;
        const status = req.body.status;

        // Fetch the order
        const order = await Order.findById(orderId);

        if (!order) {
            return next(new CustomError("No order found", 400));
        }

        // Check each product's latest status
        const allDelivered = order.products.every(product => {
            const latestStatus = product.status?.[product.status.length - 1]?.name;
            return latestStatus === "DELIVERED";
        });

        if (!allDelivered) {
            return next(new CustomError("Only orders with all products delivered can be trashed", 400));
        }

        // Update the isTrashed field
        order.isTrashed = status;
        await order.save();

        return sendResponse(res, 200, order);
    } catch (err) {
        console.error("Error in trashOrder:", err);
        return next(new CustomError("An error occurred while trashing the order", 500));
    }
};
export const getAllTrashedOrder = async (req, res, next) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;
        const search = req.query.search || "";
        const status = req.query.status || "";
        const sortBy = req.query.sortBy || "createdAt";
        const order = req.query.order === "asc" ? 1 : -1;

        // Function to check if a date is valid
        const isValidDate = (date) => !isNaN(new Date(date).getTime());

        const startDate = isValidDate(req.query.startDate) ? new Date(req.query.startDate) : null;
        const endDate = isValidDate(req.query.endDate) ? new Date(req.query.endDate) : null;


        // Initialize dynamic match conditions
        const matchConditions = { isTrashed: true };
        if (status) matchConditions.status = status;

        if (startDate && endDate) {
            matchConditions.createdAt = { $gte: startDate, $lte: endDate };
        } else if (startDate) {
            matchConditions.createdAt = { $gte: startDate };
        } else if (endDate) {
            matchConditions.createdAt = { $lte: endDate };
        }

        const data = await Order.aggregate([
            { $match: matchConditions },

            // Lookup User details (Only fetch name & email)
            {
                $lookup: {
                    from: "users",  // Ensure collection name is lowercase
                    localField: "userId",
                    foreignField: "_id",
                    as: "customer"
                }
            },
            {
                $unwind: {
                    path: "$customer",
                    preserveNullAndEmptyArrays: true // Handle cases where userId is null
                }
            },

            // Lookup Product details (Only fetch product name)
            {
                $lookup: {
                    from: "products",  // Ensure collection name is lowercase
                    localField: "products.productId",
                    foreignField: "_id",
                    as: "productDetails"
                }
            },
            // Optional Search by Product Name
            ...(search
                ? [{
                    $match: {
                        "productDetails.productName": { $regex: new RegExp(search, "i") }
                    }
                }]
                : []),
            // Project only necessary fields
            {
                $project: {
                    "customer.firstName": 1,
                    "customer.lastName": 1,
                    "customer.email": 1,
                    "productDetails.productName": 1,
                    "orderType": 1,
                    "status": 1,
                    "createdAt": 1,
                    "payment": 1,
                    "bankTransfer.verificationStatus": 1,   // NEW
                    "grandTotal": 1,
                    "advancePaid": 1,
                }
            },

            { $sort: { [sortBy]: order } },
            { $skip: (page - 1) * limit },
            { $limit: limit }
        ]);

        const totalItems = await Order.countDocuments(matchConditions);
        const totalPages = Math.ceil(totalItems / limit);

        return sendResponse(res, 200, data, {
            totalPages,
            currentPage: page,
            limit,
            totalItems
        });
    } catch (err) {
        console.error(err);
        return next(new CustomError("Failed to fetch orders", 500));
    }
};



export const updateOrderStatus = async (req, res, next) => {
    const { id } = req.params;
    const { status, orderType } = req.body;

    try {
        const regularStatuses = [
            "NEW",
            "PROCESSING",
            "SHIPPED",
            "DELIVERED",
            "CONFIRMED",
            "READY TO SHIP"
        ];

        if (!status || typeof status !== "string") {
            return next(new CustomError("Status is required", 400));
        }

        const order = await Order.findById(id);

        if (!order) {
            return next(new CustomError("Order not found", 404));
        }

        // Find products belonging to the selected order type.
        const matching = order.products.filter(
            (product) => product.orderType === orderType
        );

        if (!matching.length) {
            return next(
                new CustomError(
                    "No products found for the selected order type",
                    400
                )
            );
        }

        // Identify made-to-order products.
        // DELIVERED and CANCELLED are shared/ambiguous statuses,
        // so identify their flow using order type or tracking history.
        const mtoSpecificStatuses = FLOW.filter(
            (value) => value !== "DELIVERED"
        );

        const isMadeToOrderType = (value) =>
            typeof value === "string" &&
            /made.?to.?order|\bmto\b/i.test(value);

        const hasMtoHistory = matching.some((product) =>
            (product.status || []).some((entry) =>
                mtoSpecificStatuses.includes(entry.name)
            )
        );

        const isMto =
            mtoSpecificStatuses.includes(status) ||
            isMadeToOrderType(orderType) ||
            matching.some((product) =>
                isMadeToOrderType(product.orderType)
            ) ||
            hasMtoHistory;

        // Validate status according to the product flow.
        const validStatuses = isMto
            ? MTO_ALL
            : regularStatuses;

        if (!validStatuses.includes(status)) {
            return next(
                new CustomError(
                    `Invalid ${isMto ? "made-to-order" : "regular"} order status: ${status}`,
                    400
                )
            );
        }

        // Check whether the selected status actually changes.
        const statusChanged = matching.some((product) => {
            const history = product.status || [];
            const latest = history[history.length - 1]?.name;

            return isMto
                ? latestName(history) !== status
                : latest !== status;
        });

        const productLabel =
            matching.length > 1
                ? `${matching[0].productName} +${matching.length - 1} more`
                : matching[0]?.productName;

        // Update only matching products.
        const updatedProducts = order.products.map((product) => {
            if (product.orderType !== orderType) {
                return product;
            }

            const currentStatuses = Array.isArray(product.status)
                ? [...product.status]
                : [];

            const latest =
                currentStatuses[currentStatuses.length - 1]?.name;

            // Avoid duplicate status entries.
            if (
                isMto
                    ? latestName(currentStatuses) === status
                    : latest === status
            ) {
                return product;
            }

            let updatedStatus;

            if (isMto) {
                // MADE-TO-ORDER FLOW
                if (status === "CANCELLED") {
                    updatedStatus = [
                        ...currentStatuses,
                        {
                            name: "CANCELLED",
                            date: new Date()
                        }
                    ];
                } else {
                    const selectedIndex = FLOW.indexOf(status);

                    // Remove the selected status and all later
                    // known flow statuses, allowing backward corrections.
                    const previousStatuses = currentStatuses.filter(
                        (entry) => {
                            const normalizedName = latestName([entry]);
                            const existingIndex = FLOW.indexOf(
                                normalizedName
                            );

                            // Preserve unrelated/unknown history.
                            return (
                                existingIndex === -1 ||
                                existingIndex < selectedIndex
                            );
                        }
                    );

                    updatedStatus = [
                        ...previousStatuses,
                        {
                            name: status,
                            date: new Date()
                        }
                    ];
                }
            } else {
                // REGULAR READY-TO-SHIP FLOW
                // Preserve the original status update behavior.
                const statusSeq = [
                    "NEW",
                    "PROCESSING",
                    "SHIPPED",
                    "DELIVERED"
                ];

                const statusIndex = statusSeq.indexOf(status);
                const unMarkedStatus = statusSeq.slice(statusIndex + 1);

                let orderStatusClone = [...currentStatuses];

                for (const unMarked of unMarkedStatus) {
                    const markedStatusIndex =
                        orderStatusClone.findIndex(
                            (item) => item.name === unMarked
                        );

                    if (markedStatusIndex !== -1) {
                        orderStatusClone.splice(
                            markedStatusIndex,
                            1
                        );
                    }
                }

                // Remove an existing occurrence of the selected status.
                const currentStatusMap = orderStatusClone.filter(
                    (value) => value.name === status
                );

                for (const unMarked of currentStatusMap) {
                    const markedStatusIndex =
                        orderStatusClone.findIndex(
                            (item) => item.name === unMarked.name
                        );

                    if (markedStatusIndex !== -1) {
                        orderStatusClone.splice(
                            markedStatusIndex,
                            1
                        );
                    }
                }

                updatedStatus = [
                    ...orderStatusClone,
                    {
                        name: status,
                        date: new Date()
                    }
                ];
            }

            return {
                ...product.toObject(),
                status: updatedStatus
            };
        });

        // Save updated product tracking history.
        order.products = updatedProducts;

        await order.save();

        // CUSTOMER NOTIFICATION
        // Notification failures must not interrupt the admin update.
        try {
            const notificationType = notificationTypeForStatus(
                status,
                orderType
            );

            if (statusChanged && notificationType) {
                notifyOrderEvent(
                    notificationType,
                    order,
                    {
                        product: productLabel
                    }
                ).catch((error) => {
                    console.error(
                        "[user-notification] unexpected:",
                        error?.message
                    );
                });
            }
        } catch (notifyErr) {
            console.error(
                "[user-notification] skipped:",
                notifyErr?.message
            );
        }

        return sendResponse(res, 200, {
            message: "Status updated successfully",
            order
        });

    } catch (err) {
        console.error("updateOrderStatus error:", err);

        return next(
            new CustomError(
                "Failed to update order status",
                500
            )
        );
    }
};

export const updatePendingPrice = async (req, res, next) => {
    const { id } = req.params;
    const { weigthStatus, extraWeight, pendingAmount, customerNote } = req.body;

    try {
        // Step 1: Fetch the order
        const order = await Order.findById(id);
        if (!order) {
            return next(new CustomError('Order not found', 404));
        }

        // Step 2: Add new pendingAmount to existing one
        const updatedPendingAmount = weigthStatus === "INCREASED" ? (order.pendingAmount || 0) + (pendingAmount || 0) : (order.pendingAmount || 0) - (pendingAmount || 0)

        // Step 3: Update the order fields
        order.weigthStatus = weigthStatus;
        order.extraWeight = extraWeight;
        order.customerNote = customerNote;
        order.pendingAmount = updatedPendingAmount;

        // Step 4: Update total and grandTotal by adding the new pendingAmount
        order.total = weigthStatus === "INCREASED" ? (order.total || 0) + (pendingAmount || 0) : (order.total || 0) - (pendingAmount || 0)
        order.grandTotal = weigthStatus === "INCREASED" ? (order.grandTotal || 0) + (pendingAmount || 0) : (order.grandTotal || 0) - (pendingAmount || 0)

        const updatedOrder = await order.save();

        return sendResponse(res, 200, {
            message: 'Pending amount updated and totals adjusted',
            data: updatedOrder
        });

    } catch (err) {
        console.error(err);
        return next(new CustomError());
    }
};
export const updatePendingPriceMultiProducts = async (req, res, next) => {
    const { orderId, productId } = req.params;
    const {
        weigthStatus,
        extraWeight,
        pendingAmount = 0,
        customerNote
    } = req.body;

    try {
        const order = await Order.findById(orderId);
        if (!order) return next(new CustomError('Order not found', 404));
        console.log('product============', order);
        const product = order.products.find(p => p.productId == productId);
        console.log('product============', product);

        if (!product) return next(new CustomError('Product not found in the order', 404));

        // Sanitize and convert types
        const parsedExtraWeight = parseFloat(extraWeight || 0);
        const parsedPendingAmount = parseFloat(pendingAmount || 0);

        // Update the product's pendingAmount
        if (weigthStatus === "INCREASED") {
            product.pendingAmount = (product.pendingAmount || 0) + parsedPendingAmount;
        } else {
            product.pendingAmount = Math.max(0, (product.pendingAmount || 0) - parsedPendingAmount);
        }

        // Update other product fields
        product.weigthStatus = weigthStatus;
        product.extraWeight = parsedExtraWeight;
        product.customerNote = customerNote;

        // Recalculate pendingAmount and totals for the entire order
        const totalPendingAmount = order.products.reduce((sum, p) => {
            return sum + parseFloat(p.pendingAmount || 0);
        }, 0);

        order.pendingAmount = totalPendingAmount;
        console.log('totalPendingAmount', totalPendingAmount);

        if (weigthStatus === "INCREASED") {
            product.totalPrice += parsedPendingAmount;
        } else {
            product.totalPrice = Math.max(0, product.totalPrice - parsedPendingAmount);
        }

        console.log("totalPrice", product.totalPrice);

        const subTotal = order.products.reduce((sum, p) => {
            return sum + parseFloat(p.totalPrice || 0);
        }, 0);
        console.log('subTotal==================', subTotal);

        order.total = subTotal;
        order.grandTotal =
            subTotal +
            (parseFloat(order.gst || 0)) +
            (parseFloat(order.shippingRate || 0)) -
            (parseFloat(order.discount || 0));

        const updatedOrder = await order.save();

        return sendResponse(res, 200, {
            message: 'Pending amount updated and order totals adjusted',
            data: updatedOrder
        });

    } catch (err) {
        console.error(err);
        return next(new CustomError('Something went wrong while updating pending price', 500));
    }
};


export const getreview = async (req, res, next) => {
    const { id } = req.params
    try {

        const data = await Review.find({ orderId: id }).populate('userId', 'firstName lastName').populate('productId', 'productName featurerdImage');
        return sendResponse(res, 200, data)

    } catch (err) {
        console.log(err);
        return next(new CustomError())
    }
};
export const rejectorapprove = async (req, res, next) => {
    const { id } = req.params
    const { status } = req.body
    try {

        const data = await Review.findByIdAndUpdate(id, {
            $set: {
                status: status
            }
        })
        return sendResponse(res, 200, { message: 'status updated successfully', data })

    } catch (err) {
        console.log(err);
        return next(new CustomError())
    }
};
export const editReview = async (req, res, next) => {
    const { id } = req.params
    try {

        const data = await Review.findByIdAndUpdate(id, req.body, { new: true })
        return sendResponse(res, 200, { message: 'review updated successfully', data })

    } catch (err) {
        console.log(err);
        return next(new CustomError())
    }
};
export const revertDeletedOrder = async (req, res, next) => {
    try {
        const { orderId } = req.params;

        const order = await Order.findByIdAndUpdate(
            { _id: orderId },
            { isTrashed: false },
            { new: true, runValidators: true }
        );

        if (!order) {
            return next(new CustomError("Order not found", 404));
        }

        res.status(200).json({
            success: true,
            message: "Order Reverted successfully",
            data: order,
        });

    } catch (error) {
        return next(new CustomError(error.message, 500));
    }
};
import mongoose from "mongoose";

import Order from "../../models/commonModel/orderModel.js";
import User from "../../models/userModels/user_model.js";
import Cart from "../../models/userModels/cartModel.js";
import Wishlist from "../../models/userModels/wishlistModel.js";
import Notification from "../../models/commonModel/notification.js";

import CustomError from "../../utils/customError.js"
import sendResponse from "../../utils/sendResponse.js";


export const getSingleCustomer = async (req, res, next) => {
    try {
        const id = req.params.id;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid User ID" });
        }

        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;
        const search = req.query.search || "";
        const sortBy = req.query.sortBy || "createdAt";
        const order = req.query.order === "asc" ? 1 : -1;
        const status = req.query.status || "";

        // Validate date range
        const isValidDate = (date) => !isNaN(new Date(date).getTime());
        const startDate = isValidDate(req.query.startDate) ? new Date(req.query.startDate) : null;
        const endDate = isValidDate(req.query.endDate) ? new Date(req.query.endDate) : null;

        const matchConditions = { userId: new mongoose.Types.ObjectId(id) };

        if (search && mongoose.Types.ObjectId.isValid(search)) {
            matchConditions._id = new mongoose.Types.ObjectId(search);
        }

        // if (status) matchConditions.status = { $elemMatch: { name: status } };

        if (startDate && endDate) {
            matchConditions.createdAt = { $gte: startDate, $lte: endDate };
        } else if (startDate) {
            matchConditions.createdAt = { $gte: startDate };
        } else if (endDate) {
            matchConditions.createdAt = { $lte: endDate };
        }

        const ordersAggregate = await Order.aggregate([
            { $match: matchConditions },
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
                        "status.name": { $in: status.split(",") }
                    }
                }]
                : []),


            {
                $lookup: {
                    from: "products",
                    localField: "products.productId",
                    foreignField: "_id",
                    as: "productDetails"
                }
            },

            ...(search
                ? [
                    {
                        $match: {
                            "productDetails.productName": { $regex: new RegExp(search, "i") }
                        }
                    }
                ]
                : []),

            {
                $project: {
                    "productDetails.productName": 1,
                    "productDetails.featurerdImage": 1,
                    "orderType": 1,
                    "products.status": 1,
                    "createdAt": 1,
                    "payment": 1,
                    "grandTotal": 1,
                    "advancePaid": 1,
                    status: "$status"
                }
            },

            {
                $sort: { [sortBy]: order }
            },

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

        const orders = ordersAggregate[0].data;
        const totalItems = ordersAggregate[0].totalCount[0]?.count || 0;
        const totalPages = Math.ceil(totalItems / limit);


        const data = await User.findOne({ _id: new mongoose.Types.ObjectId(id) });

        if (!data) {
            return next(new CustomError("User not found", 404));
        }

        return sendResponse(res, 200, data, {
            orders,
            totalPages,
            currentPage: page,
            limit,
            totalItems
        });
    } catch (err) {
        console.error("Error in getSingleCustomer:", err);
        return next(new CustomError(err.message, 500));
    }
};

export const getAllCustomer = async (req, res, next) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;
        const search = req.query.search || "";
        const sortBy = req.query.sortBy || "createdAt"
        const order = req.query.order === "asc" ? 1 : -1;

        const matchConditions = {};

        if (search) {
            matchConditions.firstName = { $regex: new RegExp(`^${search}`, "i") };
        }

        const data = await User.aggregate([
            { $match: matchConditions },
            { $sort: { [sortBy]: order } },
            { $skip: (page - 1) * limit },
            { $limit: limit },
        ]);

        const totalItems = await User.countDocuments(matchConditions);
        const totalPages = Math.ceil(totalItems / limit);

        // if (!data || data.length === 0) {
        //     return next(new CustomError("No categories found", 404));
        // }
        return sendResponse(res, 200, data, {
            totalPages,
            currentPage: page,
            limit,
            totalItems,
        });
    } catch (err) {
        console.log(err);
        return next(new CustomError())
    }
}

// Alert >> only use if you are sure to delete this user & related things permanently
export const deleteCustomerById = async (req, res, next) => {
    const { id } = req.params;

    try {
        const user = await User.findById(id);

        if (!user) {
            return next(new CustomError("User not found", 404));
        }

        const [cartResult, wishlistResult, orderResult, notificationResult, userResult] = await Promise.all([
            Cart.deleteMany({ userId: id }),
            Wishlist.deleteMany({ userId: id }),
            Order.deleteMany({ userId: id }),
            Notification.deleteMany({ userId: id }),
            User.findByIdAndDelete(id)
        ]);

        return sendResponse(res, 200, {
            message: "Customer and all related data deleted successfully.",
            deleted: {
                cartItems: cartResult.deletedCount,
                wishlistItems: wishlistResult.deletedCount,
                orders: orderResult.deletedCount,
                notifications: notificationResult.deletedCount,
                user: userResult ? 1 : 0
            }
        });

    } catch (err) {
        console.error("Delete failed:", err);
        return next(new CustomError("Failed to delete customer and related data", 500));
    }
};

export const exportCustomer = async (req, res, next) => {
    try {
        const data = await User.find().sort({ createdAt: -1 });
        return sendResponse(res, 200, data);
    } catch (err) {
        console.log(err);
        return next(new CustomError())
    }
}

export const deleteCustomer = async (req, res, next) => {
    try {
        const id = req.params.id;

        // Check if there are any orders for this user
        const existingOrders = await Order.findOne({ userId: id });

        if (existingOrders) {
            return next(new CustomError("Customer has existing orders and cannot be deleted", 400));
        }

        const data = await User.findByIdAndUpdate(
            id,
            { status: "INACTIVE" },
            { new: true }
        );

        if (!data) {
            return next(new CustomError("Customer not found", 404));
        }

        return sendResponse(res, 200, { message: 'Customer deleted successfully', data });
    } catch (err) {
        console.log(err);
        return next(new CustomError());
    }
};

export const getDeletedCustomers = async (req, res, next) => {
    try {
        const deletedCustomers = await User.find({ status: "INACTIVE" });

        if (deletedCustomers.length === 0) {
            return sendResponse(res, 200, { message: 'No deleted customers found', data: [] });
        }

        return sendResponse(res, 200, { message: 'Deleted customers fetched successfully', data: deletedCustomers });
    } catch (err) {
        console.log(err);
        return next(new CustomError());
    }
};
export const revertDeletedCustomer = async (req, res, next) => {
    try {
        const id = req.params.id;
        const data = await User.findByIdAndUpdate(
            id,
            { status: "ACTIVE" },
            { new: true }
        );

        if (!data) {
            return next(new CustomError("Customer not found", 404));
        }

        return sendResponse(res, 200, { message: 'Customer account reactivated successfully', data });
    } catch (err) {
        console.log(err);
        return next(new CustomError());
    }
};
export const trashCustomerOrder = async (req, res, next) => {
    try {
        const orderId = req.params.id;
        const status = req.body.status;

        const order = await Order.findById(orderId);
        if (!order) {
            return next(new CustomError("No order found", 400));
        }

        const allDelivered = order.products.every(product => {
            const latestStatus = product.status?.[product.status.length - 1]?.name;
            return latestStatus === "DELIVERED";
        });

        if (!allDelivered) {
            return next(new CustomError("Only orders with all products delivered can be trashed", 400));
        }

        order.isTrashed = status;
        await order.save();

        // Re-fetch updated orders for that customer
        const userId = order.userId;
        const updatedOrders = await Order.find({ userId, isTrashed: true });

        return sendResponse(res, 200, {
            message: "Order trashed successfully",
            updatedOrders,
        });
    } catch (err) {
        console.error("Error in trashOrder:", err);
        return next(new CustomError("An error occurred while trashing the order", 500));
    }
};

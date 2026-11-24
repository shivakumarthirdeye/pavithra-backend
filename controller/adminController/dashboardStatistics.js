
import CustomError from "../../utils/customError.js";
import productSchema from "../../models/adminModels/productModel.js";
import userSchema from "../../models/userModels/user_model.js";
import orderSchema from "../../models/commonModel/orderModel.js";
import moment from "moment";

export const dashboardStatistics = async (req, res, next) => {
    try {
        const { filter } = req.query;

        let dateFilter = {};

        switch (filter) {
            case "12 Months":
                dateFilter = {
                    createdAt: {
                        $gte: moment().subtract(12, "months").toDate()
                    }
                };
                break;

            case "30 Days":
                dateFilter = {
                    createdAt: {
                        $gte: moment().subtract(30, "days").toDate()
                    }
                };
                break;

            case "7 Days":
                dateFilter = {
                    createdAt: {
                        $gte: moment().subtract(7, "days").toDate()
                    }
                };
                break;

            case "24 Hour":
                dateFilter = {
                    createdAt: {
                        $gte: moment().subtract(24, "hours").toDate()
                    }
                };
                break;

            default:
                dateFilter = {};
                break;
        }

        const totalProducts = await productSchema.countDocuments(dateFilter);

        const totalUsers = await userSchema.countDocuments(dateFilter);

        // Total orders: preserve existing trash exclusion.
        const totalOrders = await orderSchema.countDocuments({
            ...dateFilter,
            isTrashed: false
        });

        // Total sales: include trashed orders, but exclude unpaid HDFC drafts.
        const salesMatch = {
            ...dateFilter,
            $nor: [
                {
                    status: "PENDING",
                    "payment.method": "HDFC"
                }
            ]
        };

        const totalOrderRevenueResult = await orderSchema.aggregate([
            {
                $match: salesMatch
            },
            {
                $group: {
                    _id: null,
                    totalRevenue: {
                        $sum: "$grandTotal"
                    }
                }
            }
        ]);

        const totalOrderRevenue =
            totalOrderRevenueResult.length > 0
                ? totalOrderRevenueResult[0].totalRevenue
                : 0;

        return res.status(200).json({
            totalProducts,
            totalUsers,
            totalOrders,
            totalOrderRevenue
        });

    } catch (error) {
        console.error("Dashboard Statistics Error:", error);
        return next(new CustomError(error.message));
    }
};

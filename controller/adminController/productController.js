import mongoose from "mongoose";
import Product from "../../models/adminModels/productModel.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";
import Review from "../../models/commonModel/reviewsModel.js";
import GoldRate from "../../models/adminModels/goldRateModel.js";
import { calculatePrice } from "../userController/products.js";

// TEMPORARY: Remove this handler and its route after the price cleanup is complete.
export const truncateProductPrices = async (req, res, next) => {
    try {
        const result = await Product.updateMany(
            {
                $expr: {
                    $cond: [
                        { $isNumber: "$pricing.finalSalePrice.value" },
                        {
                            $ne: [
                                "$pricing.finalSalePrice.value",
                                { $trunc: ["$pricing.finalSalePrice.value", 0] }
                            ]
                        },
                        false
                    ]
                }
            },
            [
                {
                    $set: {
                        "pricing.finalSalePrice.value": {
                            $trunc: ["$pricing.finalSalePrice.value", 0]
                        }
                    }
                }
            ]
        );

        return sendResponse(res, 200, {
            message: "Product prices truncated successfully",
            matchedCount: result.matchedCount,
            modifiedCount: result.modifiedCount
        });
    } catch (err) {
        console.error("Error truncating product prices:", err);
        return next(new CustomError("Failed to truncate product prices", 500));
    }
};

export const addProduct = async (req, res, next) => {
    const { inventory } = req.body
    try {

        // const isExist = await Product.findOne({ 'inventory.sku': inventory.sku }).lean();

        // Ensure that sku is either provided or set to null
        if (inventory && (!inventory.sku || inventory.sku.trim() === "")) {
            inventory.sku = null; // Set it to null instead of an empty string
        }

        const data = await Product.create({
            ...req.body
        })

        return sendResponse(res, 200, { message: "product created successfully", data })

    } catch (err) {
        console.log(err);
        return next(new CustomError())

    }
}

export const editProduct = async (req, res, next) => {
    const { tags, inventory } = req.body;
    try {
        // Ensure `tags` is always an array
        // Removes any empty strings from the result
        const tagArray = Array.isArray(tags) ? tags : tags
            .split(/[\s,]+/)
            .filter(Boolean);

        const id = req.params.id;

        // Ensure that sku is either provided or set to null
        if (inventory && (!inventory.sku || inventory.sku.trim() === "")) {
            inventory.sku = null; // Set it to null instead of an empty string
        }

        const data = await Product.findByIdAndUpdate(
            id,
            {
                $set: {
                    ...req.body,
                    tags: tagArray // Use the array directly
                },
            },
            { new: true, returnDocument: true }
        );

        return sendResponse(res, 200, { message: 'Product edited successfully', data });

    } catch (err) {
        console.log(err);
        return next(new CustomError(err.message));
    }
};

export const getProductdetails = async (req, res, next) => {
    try {
        const { id } = req.params;

        const data = await Product.findOne({ _id: id }).populate({
            path: 'category.productCategory category.productSubcategory',
            select: 'name'
        });

        const goldRate = await GoldRate.find();

        const goldrate = String(data?.gold?.type).toLowerCase() === 'k22' ? goldRate[0]?.k22 : goldRate[0]?.k18;

        const { totalPrice, sellingPrice } = calculatePrice(
            data.pricing,
            data.discount,
            goldrate
        );

        const allreviews = await Review.find({ productId: id })

        // Fetch reviews and calculate total rating
        const reviews = await Review.find({ productId: id, status: 'APPROVED' });

        // Calculate average rating out of 5
        const totalRatings = reviews.length;
        const totalRatingValue = reviews.reduce((acc, review) => acc + review.ratings, 0);
        const averageRating = totalRatings > 0 ? (totalRatingValue / totalRatings).toFixed(2) : 0;

        return sendResponse(res, 200, {
            data,
            allreviews,
            totalPrice,
            sellingPrice,
            averageRating,
            totalRatings
        });
    } catch (err) {
        console.error("Error in product:", err);
        return next(new CustomError());
    }
};



export const getAllProduct = async (req, res, next) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;
        const search = req.query.search || "";
        const status = req.query.status || "";
        const sortBy = req.query.sortBy || "createdAt";
        const order = req.query.order === "asc" ? 1 : -1;
        const category = req.query.category || '';
        const subCategory = req.query.subCategory || '';

        // Function to check if a date is valid
        const isValidDate = (date) => !isNaN(new Date(date).getTime());

        const startDate = isValidDate(req.query.startDate) ? new Date(req.query.startDate) : null;
        const endDate = isValidDate(req.query.endDate) ? new Date(req.query.endDate) : null;

        // Initialize dynamic match conditions
        const matchConditions = {};

        if (search) {
            matchConditions.$or = [
                { productName: { $regex: new RegExp(search, "i") } },
                { _id: mongoose.Types.ObjectId.isValid(search) ? mongoose.Types.ObjectId(search) : null },
                { 'productCategoryDetails.name': { $regex: new RegExp(search, "i") } },
            ];
        }


        if (status) {
            matchConditions.status = status;
        }

        if (category) {
            matchConditions['category.productCategory'] = mongoose.Types.ObjectId.createFromHexString(category);
        }
        if (subCategory) {
            matchConditions['category.productSubcategory'] = mongoose.Types.ObjectId.createFromHexString(subCategory);
        }

        if (startDate && endDate) {
            matchConditions.createdAt = { $gte: startDate, $lte: endDate };
        } else if (startDate) {
            matchConditions.createdAt = { $gte: startDate };
        } else if (endDate) {
            matchConditions.createdAt = { $lte: endDate };
        }

        const products = await Product.aggregate([
            {
                $lookup: {
                    from: 'categories',
                    localField: 'category.productCategory',
                    foreignField: '_id',
                    pipeline: [{ $project: { name: 1 } }],
                    as: 'productCategoryDetails',
                },
            },
            {
                $lookup: {
                    from: 'categories',
                    localField: 'category.productSubcategory',
                    foreignField: '_id',
                    pipeline: [{ $project: { name: 1 } }],
                    as: 'productSubcategoryDetails',
                },
            },

            // Match before modifying structure
            { $match: matchConditions },

            // Transform after filtering
            {
                $addFields: {
                    category: {
                        productCategory: { $arrayElemAt: ['$productCategoryDetails', 0] },
                        productSubcategory: { $arrayElemAt: ['$productSubcategoryDetails', 0] },
                    },
                },
            },
            // Remove intermediate fields
            { $project: { productCategoryDetails: 0, productSubcategoryDetails: 0 } },


            // Sorting (latest created product first)
            { $sort: { createdAt: -1 } },

            // Pagination
            { $skip: (page - 1) * limit },
            { $limit: limit },

            // Sorting
            // { $sort: { [sortBy]: order } },
        ]);

        const goldRate = await GoldRate.find();


        // Step 7: Map the products to the desired format
        const data = products.map((product) => {


            const goldrate = String(product?.gold?.type).toLowerCase() === 'k22' ? goldRate[0]?.k22 : goldRate[0]?.k18;


            const { totalPrice, sellingPrice } = calculatePrice(
                product.pricing,
                product.discount,
                goldrate
            );

            return {
                totalPrice,
                sellingPrice,
                productdetails: product
            };
        });


        const totalItems = await Product.countDocuments(matchConditions);
        const totalPages = Math.ceil(totalItems / limit);

        return sendResponse(res, 200, data, { totalPages, currentPage: page, limit, totalItems });
    } catch (err) {
        console.error("Error in product:", err);
        return next(new CustomError("An error occurred while fetching products", 500));
    }
};



export const exportproduct = async (req, res, next) => {
    try {
        const products = await Product.aggregate([
            {
                $lookup: {
                    from: 'categories',
                    localField: 'category.productCategory',
                    foreignField: '_id',
                    pipeline: [{ $project: { name: 1 } }],
                    as: 'productCategoryDetails',
                },
            },
            {
                $lookup: {
                    from: 'categories',
                    localField: 'category.productSubcategory',
                    foreignField: '_id',
                    pipeline: [{ $project: { name: 1 } }],
                    as: 'productSubcategoryDetails',
                },
            },
            {
                $addFields: {
                    category: {
                        productCategory: { $arrayElemAt: ['$productCategoryDetails', 0] },
                        productSubcategory: { $arrayElemAt: ['$productSubcategoryDetails', 0] },
                    },
                },
            },
            { $project: { productCategoryDetails: 0, productSubcategoryDetails: 0 } },

            // **Sorting by createdAt in descending order**
            { $sort: { createdAt: -1 } }
        ]);

        const goldRate = await GoldRate.find();

        const data = products.map((product) => {
            const goldrate = String(product?.gold?.type).toLowerCase() === 'k22' ? goldRate[0]?.k22 : goldRate[0]?.k18;

            const { totalPrice, sellingPrice } = calculatePrice(
                product.pricing,
                product.discount,
                goldrate
            );

            return {
                totalPrice,
                sellingPrice,
                productdetails: product
            };
        });

        return sendResponse(res, 200, data);
    } catch (err) {
        console.error("Error in product:", err);
        return next(new CustomError("An error occurred while fetching products", 500));
    }
};

export const deleteProdcut = async (req, res, next) => {
    try {
        const id = req.params.id;

        const data = await Product.findByIdAndDelete(id);

        if (!data) {
            return next(new CustomError("product not found", 404));
        }

        return sendResponse(res, 200, { message: 'product Deleted successfully', data });
    } catch (err) {
        console.log(err);
        return next(new CustomError());
    }
};

export const getFeaturedProducts = async (req, res, next) => {
    try {
        const products = await Product.find({
            isFeaturedOnApp: true,
            status: 'PUBLISHED'
        })
            .select('productName pricing.finalSalePrice media.photo featurerdImage')
            .limit(10)
            .lean();

        return sendResponse(res, 200, { message: 'Featured products fetched', data: products });
    } catch (err) {
        console.error("Error in getFeaturedProducts:", err);
        return next(new CustomError("Failed to fetch featured products", 500));
    }
};

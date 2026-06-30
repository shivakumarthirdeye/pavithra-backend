// import Product from "../../../model/admin/productModel.js";
import Category from "../../models/adminModels/categoryModel.js";
import Order from "../../models/commonModel/orderModel.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";

export const addCategory = async (req, res, next) => {
    const { name } = req.body;

    if (!name) {
        return next(new CustomError('Category Name is required', 400))
    }

    try {
        const category = await Category.findOne({ name })

        if (category) {
            return next(new CustomError('category already exist', 400))
        }

        const data = await Category.create({
            ...req.body,
            isCategory: true
        })
        return sendResponse(res, 200, { message: "category created successfully", data })

    } catch (err) {
        console.log(err);
        return next(new CustomError())

    }
}


export const deleteCategory = async (req, res, next) => {
    try {
        const id = req.params.id;

        const isChildCategoryExist = await Category.find({ parentId: id })

        if (isChildCategoryExist.length > 0) {
            return next(new CustomError("Cannot delete: Category has child categories", 400));
        }

        const data = await Category.findByIdAndDelete(id);

        if (!data) {
            return next(new CustomError("category not found", 404));
        }

        return sendResponse(res, 200, { message: 'Category Deleted successfully', data });
    } catch (err) {
        console.log(err);
        return next(new CustomError());
    }
};



export const editCategory = async (req, res, next) => {
    try {
        const id = req.params.id;
        const { name } = req.body;

        const categoryExist = await Category.findById(id);


        if (!categoryExist) {
            return next(new CustomError("Category does not exist", 400));
        }

        const isExist = await Category.findOne({
            name,
            $nor: [
                {
                    _id: id,
                },
            ],
        });

        if (isExist) {
            return next(new CustomError("Category already exist", 400));
        }

        const data = await Category.findByIdAndUpdate(
            id,
            {
                $set: {
                    ...req.body,
                    isCategory: true
                },
            },
            { new: true, returnDocument: true }
        );

        return sendResponse(res, 200, { message: 'Category edited successfully', data });

    } catch (err) {
        console.log(err);

        return next(new CustomError());
    }
};




export const getSingleCategory = async (req, res, next) => {
    try {
        const id = req.params.id;
        const data = await Category.findOne({
            _id: id,
            isCategory: true
        });

        if (!data) {
            return next(new CustomError('category not found', 404));
        }
        return sendResponse(res, 200, data);
    } catch (err) {
        console.log(err);

        return next(new CustomError());
    }
};




// export const getAllCategory = async (req, res, next) => {
//     try {
//         const page = parseInt(req.query.page) || 1;
//         const limit = parseInt(req.query.limit) || 10;
//         const search = req.query.search || "";
//         const status = req.query.status || "";
//         const sortBy = req.query.sortBy || "createdAt";
//         const order = req.query.order === "asc" ? 1 : -1;

//         // Initialize dynamic match conditions
//         const matchConditions = { isCategory: true };

//         if (search) {
//             matchConditions.name = { $regex: new RegExp(`^${search}`, "i") };
//         }

//         if (status) {
//             matchConditions.status = status;
//         }

//         const data = await Category.aggregate([
//             { $match: matchConditions },
//             {
//                 $lookup: {
//                     from: "products",
//                     localField: "_id",
//                     foreignField: "category.productCategory",
//                     as: "products",
//                 },
//             },
//             {
//                 $lookup: {
//                     from: "orders",
//                     localField: "products._id",
//                     foreignField: "products.productId",
//                     as: "orders",
//                 },
//             },
//             {
//                 $addFields: {
//                     salesCount: { $size: "$orders" }, // Count of orders containing products from this category
//                 },
//             },
//             { $project: { products: 0, orders: 0 } }, // Exclude full product and order details for performance
//             { $sort: { [sortBy]: order } },
//             { $skip: (page - 1) * limit },
//             { $limit: limit },
//         ]);

//         const totalItems = await Category.countDocuments(matchConditions);
//         const totalPages = Math.ceil(totalItems / limit);

//         return sendResponse(res, 200, data, {
//             totalPages,
//             currentPage: page,
//             limit,
//             totalItems,
//         });
//     } catch (err) {
//         console.error("Error in getAllCategory:", err);
//         return next(new CustomError("An error occurred while fetching categories", 500));
//     }
// };

export const getAllCategory = async (req, res, next) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;
        const search = req.query.search || "";
        const status = req.query.status || "";
        const sortBy = req.query.sortBy || "createdAt";
        const order = req.query.order === "asc" ? 1 : -1;

        // Initialize dynamic match conditions
        const matchConditions = { isCategory: true };

        if (search) {
            matchConditions.name = { $regex: new RegExp(`^${search}`, "i") };
        }

        if (status) {
            matchConditions.status = status;
        }

        const data = await Order.aggregate([
            {
                $match: {}
            },
            {
                $unwind: {path: "$products"}
            },
            {
                $lookup: {
                    from: "products",
                    localField: "products.productId",
                    foreignField: "_id",
                    pipeline: [
                        {
                            $project: {
                                "category": 1
                            }
                        }
                    ],
                    as: "product"
                }
            },
            {
                $unwind: {
                    path: "$product"
                }
            },
            {
                $group: {
                    _id: "$product.category.productCategory", // Group by product category
                    totalSale: { $sum: "$products.sellingPrice" }, // Sum sellingPrice
                    orders: { $push: "$$ROOT" } // Optional: Keep order details
                  }
            }
        ])

        const categorySale = {}
        
        data.forEach((category) => {
            // categorySale.set(category._id)
            categorySale[category._id] = category.totalSale
        })

        const categoryData = await Category.aggregate([
            { $match: matchConditions },
        

            // Sorting, pagination, and limit
            { $sort: { [sortBy]: order } },
            { $skip: (page - 1) * limit },
            { $limit: limit },
        ]);

        let categoryClone = [];

        categoryData.forEach((category) => {
            if(categorySale[category._id]) {
                categoryClone.push({
                    ...category,
                    totalSale: categorySale[category._id]
                })
            } else {
                categoryClone.push({
                    ...category,
                    totalSale: 0
                })
            }
        })


        const totalItems = await Category.countDocuments(matchConditions);
        const totalPages = Math.ceil(totalItems / limit);

        return sendResponse(res, 200, categoryClone, {
            totalPages,
            currentPage: page,
            limit,
            totalItems,
        });

     } catch (err) {
        console.error("Error in getAllCategory:", err);
        return next(new CustomError("An error occurred while fetching categories", 500));
    }
};



export const ExportCategory = async (req, res, next) => {
    try {
        // Step 1: Get totalSale per category from orders
        const saleData = await Order.aggregate([
            {
                $unwind: "$products"
            },
            {
                $lookup: {
                    from: "products",
                    localField: "products.productId",
                    foreignField: "_id",
                    pipeline: [
                        {
                            $project: {
                                category: 1
                            }
                        }
                    ],
                    as: "product"
                }
            },
            {
                $unwind: "$product"
            },
            {
                $group: {
                    _id: "$product.category.productCategory",
                    totalSale: { $sum: "$products.sellingPrice" }
                }
            }
        ]);

        // Convert sale data to a map for quick access
        const categorySale = {};
        saleData.forEach(category => {
            categorySale[category._id] = category.totalSale;
        });

        // Step 2: Fetch all categories
        const categoryData = await Category.find({ isCategory: true }).sort({ createdAt: -1 });

        // Step 3: Attach totalSale to each category
        const enrichedData = categoryData.map(category => {
            const totalSale = categorySale[category._id?.toString()] || 0;
            return {
                ...category.toObject(),
                totalSale
            };
        });

        return sendResponse(res, 200, enrichedData);
    } catch (err) {
        console.error("Error in ExportCategory:", err);
        return next(new CustomError('An error occurred while exporting categories', 500));
    }
};


import mongoose from "mongoose";
import Category from "../../models/adminModels/categoryModel.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";


export const addSubCategory = async (req, res, next) => {
    const { parentId, name } = req.body;

    if (!parentId || !name) {
        return next(new CustomError("All fields are required", 400));
    }
    try {
        const SubCategory = await Category.findOne({ name, parentId });
        const isCategoryExist = await Category.findOne({ _id: parentId })

        if (!isCategoryExist) {
            return next(new CustomError("no category found", 400));
        }

        if (SubCategory) {
            return next(new CustomError("subcategory already exist", 400));
        }

        const data = await Category.create({
            ...req.body,
            isCategory: false
        });

        return sendResponse(res, 200, {
            message: "subcategory created successfully",
            data,
        });
    } catch (err) {
        console.log(err);
        return next(new CustomError());
    }
};




export const deleteSubCategory = async (req, res, next) => {
  try {
    const id = req.params.id;

    // const isCategoryInProduct = await Product.find({
    //   "category.product_subactegory": id
    // });

    // if (isCategoryInProduct.length > 0) {
    //   return next(new CustomError("Cannot delete: SubCategory is associated with products", 400));
    // }

    const data = await Category.findByIdAndDelete(id)

    if (!data) {
      return next(new CustomError("subCategory not found", 404));
    }

    return sendResponse(res, 200, { message: 'subCategory deleted successfully', data });
  } catch (err) {
    return next(new CustomError())
  }
}



export const editSubCategory = async (req, res, next) => {
    try {
        const id = req.params.id;
        const { name, parentId } = req.body;

        if (!parentId) {
            return next(new CustomError("Category Name is required", 400));
        }
        if (!name) {
            return next(new CustomError("Subcategory Name is required", 400));
        }

        const categoryExist = await Category.findById(id);


        if (!categoryExist) {
            return next(new CustomError("subcategory does not exist", 400));
        }

        const isExist = await Category.findOne({
            name,
            parentId,
            $nor: [
                {
                    _id: id,
                },
            ],
            isCategory: false
        });

        if (isExist) {
            return next(new CustomError("subCategory already exist", 400));
        }

        const data = await Category.findByIdAndUpdate(
            id,
            {
                $set: {
                    ...req.body,
                    isCategory: false
                },
            },
            { new: true, returnDocument: true }
        );

        return sendResponse(res, 200, { message: 'SubCategory edited successfully', data });

    } catch (err) {
        console.log(err);

        return next(new CustomError());
    }
};



export const getSingleSubCategory = async (req, res, next) => {
    try {
        const id = req.params.id;

        const subcategory = await Category.aggregate([
            {
                // Match the specific subcategory by ID
                $match: {
                    _id: mongoose.Types.ObjectId.createFromHexString(id),
                    parentId: { $exists: true, $ne: null }
                }
            },
            {
                $lookup: {
                    from: 'categories',
                    localField: 'parentId',
                    foreignField: '_id', // Parent category's _id
                    pipeline: [{
                        $project: {
                            name: 1
                        }
                    }],
                    as: 'category' // Name of the result field
                }
            },

            {
                $unwind: '$category' // Convert Category array into a single object
            },

        ]);

        // Check if the subcategory was found
        if (subcategory?.length === 0) {
            return res.status(404).json({ message: 'Subcategory not found.' });
        }


        return sendResponse(res, 200, subcategory[0]);
    } catch (err) {
        console.log(err);

        return next(new CustomError());
    }
};




export const getAllSubCategory = async (req, res, next) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;
        const search = req.query.search || "";
        const status = req.query.status || "";
        const parentId = req.query.parentId || "";
        const sortBy = req.query.sortBy || "createdAt";  // Default sorting field
        const order = req.query.order ? (req.query.order === "asc" ? 1 : -1) : -1; // Default to newest first

        // Initialize dynamic match conditions
        const matchConditions = { isCategory: false };

        if (search) {
            matchConditions.name = { $regex: new RegExp(`^${search}`, "i") };
        }

        if (status) {
            matchConditions.status = status;
        }
        if (parentId) {
            matchConditions.parentId = parentId;
        }

        const data = await Category.aggregate([
            {
                $match: {
                    ...matchConditions, 
                    parentId: { $exists: true, $ne: null } // Only fetch categories that have a parentId
                }
            },
            {
                $lookup: {
                    from: 'categories', // Lookup parent categories
                    localField: 'parentId', // Field in subcategory pointing to parent (which should be level 1)
                    foreignField: '_id', // Parent category's _id
                    pipeline:[{
                        $project:{
                            name:1
                        }
                    }],
                    as: 'category' // Name of the result field
                }
            },
            {
                $unwind: '$category' // Convert Category array into a single object
            },
            {
                // Match to ensure that the parent category has no parentId (meaning it's a level 1 category)
                $match: {
                    'category.parentId': { $exists: false }
                }
            },
            { $sort: { [sortBy]: order } }, // Ensure sorting places new data first
            { $skip: (page - 1) * limit },
            { $limit: limit }
        ]);

        // Pagination calculations
        const totalItems = await Category.countDocuments(matchConditions);
        const totalPages = Math.ceil(totalItems / limit);

        return sendResponse(res, 200, data, {
            totalPages,
            currentPage: page,
            limit,
            totalItems,
        });
    } catch (error) {
        console.error('Error fetching subcategories:', error);
        return next(new CustomError());
    }
};
export const ExportSubcategories = async (req, res, next) => {
    try {
        const data = await Category.aggregate([
            {
              $match: {
                isCategory: false,
                parentId: { $exists: true, $ne: null }
              }
            },
            {
              $addFields: {
                parentId: { $toObjectId: "$parentId" } // Ensure it's an ObjectId
              }
            },
            {
              $lookup: {
                from: 'categories',
                localField: 'parentId',
                foreignField: '_id',
                pipeline: [
                  { $project: { name: 1 } }
                ],
                as: 'category'
              }
            },
            {
              $unwind: {
                path: '$category',
                preserveNullAndEmptyArrays: true
              }
            },
            {
                $match: {
                    'category.parentId': { $exists: false }
                }
            },
            {
              $sort: { createdAt: -1 }
            }
          ]);
          
        return sendResponse(res, 200, data);
    } catch (err) {
        console.error("Error in ExportSubcategories:", err);
        return next(new CustomError('An error occurred while exporting subcategories', 500));
    }
};


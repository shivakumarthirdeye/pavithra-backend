import TopCategory from "../../models/adminModels/topcategories.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";



export const createCategories = async (req, res, next) => {

    try {
        const { categories } = req.body;
        if (categories?.length < 4) {
            return next(new CustomError('you must  select atleast 4 categories', 400));
        }

        const isExist = await TopCategory.findOne()
        if (isExist) {
            const categories = await TopCategory.findByIdAndUpdate(isExist._id, req.body, { new: true });
            return sendResponse(res, 201, categories);
        }
        const category = await TopCategory.create(req.body);
        return sendResponse(res, 201, category);
    } catch (error) {
        return next(new CustomError("Error creating Categories", 400));
    }
};

export const getCategories = async (req, res, next) => {
    try {
        const data = await TopCategory.find().populate({
            path: 'categories',
            select: 'name',
        });
        return sendResponse(res, 200, data[0]);
    } catch (error) {
        return next(new CustomError("Error fetching Categories", 500));
    }
};
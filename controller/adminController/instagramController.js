
import Instagram from "../../models/adminModels/instagramModel.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";


export const createInstagram = async (req, res, next) => {
    try {

        const isExist = await Instagram.find();
        if (isExist.length > 0) {
            const data = await Instagram.findByIdAndUpdate(isExist[0]._id, req.body, { new: true })
            return sendResponse(res, 200, data)
        }
        const data = await Instagram.create(req.body);
        return sendResponse(res, 200, data);
    } catch (error) {
        console.log(error);
        return next(new CustomError("Error creating instagram link", 400));
    }
};


export const getInstagram = async (req, res, next) => {
    try {
        const data = await Instagram.find();
        return sendResponse(res, 200, data[0]);
    } catch (error) {
        return next(new CustomError("Error fetching instagram link", 500));
    }
};

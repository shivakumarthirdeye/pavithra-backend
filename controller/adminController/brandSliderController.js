import Brandslider from "../../models/adminModels/brandsliderModel.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";



export const createBrandSlider = async (req, res, next) => {
    try {
        console.log(req.body);
        
        const isExist = await Brandslider.findOne()
        if (isExist) {
            const data = await Brandslider.findByIdAndUpdate(isExist._id, req.body, { new: true });
            return sendResponse(res, 200, data);
        }
        const data = await Brandslider.create(req.body);
        return sendResponse(res, 200, data);
    } catch (error) {
        console.log(error);
        
        return next(new CustomError("Error creating Brandslider", 400));
    }
};

export const getBrandSlider = async (req, res, next) => {
    try {
        const data = await Brandslider.find()
        return sendResponse(res, 200, data[0]);
    } catch (error) {
        return next(new CustomError("Error fetching Brandslider", 500));
    }
};
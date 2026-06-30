import Aboutus from "../../models/adminModels/aboutusModel.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";


export const createAboutus = async (req, res, next) => {
  try {
    
    const isExist = await Aboutus.find();

    if (isExist.length > 0) {
      const data = await Aboutus.findByIdAndUpdate(isExist[0]._id, req.body, { new: true })
      return sendResponse(res, 200, data)
    }
    const data = await Aboutus.create(req.body);
    return sendResponse(res, 200, data);
  } catch (error) {
    console.log(error);
    
    return next(new CustomError("Error creating Slider", 400));
  }
};


export const getAboutus = async (req, res, next) => {
  try {
    const data = await Aboutus.find();
    return sendResponse(res, 200, data[0]);
  } catch (error) {
    return next(new CustomError("Error fetching Aboutus", 500));
  }
};

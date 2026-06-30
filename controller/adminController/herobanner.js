import HeroBanner from "../../models/adminModels/herobannerModel.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";


export const createHeroBanner = async (req, res, next) => {
  try {
    
    const isExist = await HeroBanner.find();

    if (isExist.length > 0) {
      const slider = await HeroBanner.findByIdAndUpdate(isExist[0]._id, req.body, { new: true })
      return sendResponse(res, 200, slider)
    }
    const slider = await HeroBanner.create(req.body);
    return sendResponse(res, 200, slider);
  } catch (error) {
    console.log(error);
    
    return next(new CustomError("Error creating Slider", 400));
  }
};


export const getHeroBanner = async (req, res, next) => {
  try {
    const data = await HeroBanner.find();
    return sendResponse(res, 200, data[0]);
  } catch (error) {
    return next(new CustomError("Error fetching HeroBanner", 500));
  }
};

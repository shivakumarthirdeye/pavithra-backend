import Sliders from "../../models/adminModels/sliderModel.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";


export const createSlider = async (req, res, next) => {
  try {
    
    const isExist = await Sliders.find();

    if (isExist.length > 0) {
      const slider = await Sliders.findByIdAndUpdate(isExist[0]._id, req.body, { new: true })
      return sendResponse(res, 200, slider)
    }
    const slider = await Sliders.create(req.body);
    return sendResponse(res, 200, slider);
  } catch (error) {
    console.log(error);
    
    return next(new CustomError("Error creating Slider", 400));
  }
};


export const getSliders = async (req, res, next) => {
  try {
    const sliders = await Sliders.find();
    return sendResponse(res, 200, sliders[0]);
  } catch (error) {
    return next(new CustomError("Error fetching Sliders", 500));
  }
};

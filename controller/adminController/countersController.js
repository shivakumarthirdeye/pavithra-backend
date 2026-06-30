import Counters from "../../models/adminModels/countersModel.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";


export const createCounters = async (req, res, next) => {
  try {
    
    const isExist = await Counters.find();

    if (isExist.length > 0) {
      const data = await Counters.findByIdAndUpdate(isExist[0]._id, req.body, { new: true })
      return sendResponse(res, 200, data)
    }
    const data = await Counters.create(req.body);
    return sendResponse(res, 200, data);
  } catch (error) {
    console.log(error);
    return next(new CustomError("Error creating counters", 400));
  }
};


export const getCounters = async (req, res, next) => {
  try {
    const data = await Counters.find();
    return sendResponse(res, 200, data[0]);
  } catch (error) {
    return next(new CustomError("Error fetching Counters", 500));
  }
};

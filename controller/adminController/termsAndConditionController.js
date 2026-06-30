import Aboutus from "../../models/adminModels/aboutusModel.js";
import termsAndCondition from "../../models/adminModels/terms&Condition.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";


export const createTermsAndCondition = async (req, res, next) => {
  try {
    
    const isExist = await termsAndCondition.find();

    if (isExist.length > 0) {
      const data = await termsAndCondition.findByIdAndUpdate(isExist[0]._id, req.body, { new: true })
      return sendResponse(res, 200, data)
    }
    const data = await termsAndCondition.create(req.body);
    return sendResponse(res, 200, data);
  } catch (error) {
    console.log(error);
    
    return next(new CustomError("Error creating termsAndCondition", 400));
  }
};


export const getTermsAndCondition = async (req, res, next) => {
  try {
    const data = await termsAndCondition.find();
    return sendResponse(res, 200, data[0]);
  } catch (error) {
    return next(new CustomError("Error fetching termsAndCondition", 500));
  }
};

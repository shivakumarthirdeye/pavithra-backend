import OfferBanner from "../../models/adminModels/offersBanner.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";


export const createofferbanner = async (req, res, next) => {
  try {
    
    const isExist = await OfferBanner.find();

    if (isExist.length > 0) {
      const data = await OfferBanner.findByIdAndUpdate(isExist[0]._id, req.body, { new: true })
      return sendResponse(res, 200, data)
    }
    const data = await OfferBanner.create(req.body);
    return sendResponse(res, 200, data);
  } catch (error) {
    console.log(error);
    
    return next(new CustomError("Error creating OfferBanner", 400));
  }
};


export const getofferbanner = async (req, res, next) => {
  try {
    const data = await OfferBanner.find();
    return sendResponse(res, 200, data[0]);
  } catch (error) {
    return next(new CustomError("Error fetching OfferBanner", 500));
  }
};

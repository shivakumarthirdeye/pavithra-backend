import GoldRate from "../../models/adminModels/goldRateModel.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";

export const getGoldRate = async(req,res,next)=>{
    try{
          const data = await GoldRate.find()
          return sendResponse(res,200,data[0])
    }catch(err){
        console.log(err);
       return next(new CustomError())
    }
} 
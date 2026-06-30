import GoldRate from "../../models/adminModels/goldRateModel.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";


export const updateGoldRate = async (req, res, next) => {
    try {
        const isExist = await GoldRate.findOne()
        if (isExist) {
            const data = await GoldRate.findByIdAndUpdate(isExist._id, req.body, { new: true })
            return sendResponse(res, 200, { data, message: "updated successfullly" })
        }
        const data = await GoldRate.create(req.body)
        return sendResponse(res, 200, { data, message: "added successfully" })
    } catch (err) {
        console.log(err);
        return next(new CustomError)
    }
}


export const getGoldRate = async(req,res,next)=>{
    try{
          const data = await GoldRate.find()
          return sendResponse(res,200,data[0])
    }catch(err){
        console.log(err);
       return next(new CustomError())
    }
} 
import Review from "../../models/commonModel/reviewsModel.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";

export const writeReviews = async (req, res, next) => {
    const {_id} = req.user
    const { orderId } = req.body
    try {
        const isExist = await Review.findOne({ orderId });
        if (isExist) {
            const data = await Review.findOneAndUpdate({orderId}, {...req.body,userId:_id}, { new: true })
            return sendResponse(res, 200, { message: "review added successfully", data })
        }
        const data = await Review.create({...req.body,userId:_id});
        return sendResponse(res, 200, { message: 'review added succesfully', data });

    } catch (err) {
        console.log(err);
        return next(new CustomError())
    }
}
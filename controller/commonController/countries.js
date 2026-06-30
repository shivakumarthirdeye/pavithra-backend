import Countries from "../../models/adminModels/countryModel.js";
import CustomError from "../../utils/customError.js"
import sendResponse from "../../utils/sendResponse.js";



export const getActiveCountries = async (req, res, next) => {
    try {
        const data = await Countries.find({ status: 'ACTIVE' });
        return sendResponse(res, 200, data);
    } catch (err) {
        console.log(err);
        return next(new CustomError());
    }
};
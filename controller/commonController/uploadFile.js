import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { uploadFile } from "../../config/s3.js";
import CustomError from "../../utils/customError.js"
import sendResponse from "../../utils/sendResponse.js";
import dotenv from "dotenv"
dotenv.config();


export const upload = async (req, res, next) => {
    try {
        const data = await uploadFile(req, "admin");

        return sendResponse(res, 200, data);
    } catch (err) {
        console.log(err);

        return next(new CustomError())
    }
}
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import dotenv from 'dotenv';
import CustomError from "../utils/customError.js";
import sendResponse from "../utils/sendResponse.js";
import User from "../models/userModels/user_model.js";

dotenv.config();


// TODO change the key for production
const accessKeyId = process.env.AWS_ACCESS_KEY_1;
const secretAccessKey = process.env.AWS_SECRET_KEY_1;

const s3 = new S3Client({
    region: "ap-south-1",
    credentials: {
        accessKeyId,
        secretAccessKey,
    },
});


//needs a function that uploads a file to s3
export async function uploadFile(req, rootFolder) {

    let data = [];

    if (req?.files?.image?.length > 0) {
        for (let i = 0; i < req.files.image.length; i++) {
            let uniqueName;
            const extension = req.files.image[i].name.split(".").pop();

            uniqueName = `${rootFolder}/${Math.round(Math.random() * 1000)}${Date.now()}${Math.round(Math.random() * 10000)}.${extension}`;

            // Create a PutObjectCommand to upload the file
            const uploadCommand = new PutObjectCommand({
                Bucket: process.env.BUCKET_NAME,
                Body: req.files.image[i].data,
                Key: uniqueName,
                ContentType: req.files.image[i].mimetype
            });

            await s3.send(uploadCommand)

            const url = `https://${process.env.BUCKET_NAME}.s3.ap-south-1.amazonaws.com/${uniqueName}`

            data.push(url);
        }
    } else {
        let uniqueName;

        const extension = req.files.image.name.split(".").pop();

        uniqueName = `${rootFolder}/${Math.round(Math.random() * 1000)}${Date.now()}${Math.round(Math.random() * 10000)}.${extension}`;

        // Create a PutObjectCommand to upload the file
        const uploadCommand = new PutObjectCommand({
            Bucket: process.env.BUCKET_NAME,
            Key: `${uniqueName}`,
            Body: req.files.image.data,
            ContentType: req.files.image.mimetype,
        });

        await s3.send(uploadCommand)
        const url = `https://${process.env.BUCKET_NAME}.s3.ap-south-1.amazonaws.com/${uniqueName}`

        data.push(url);
    }

    return data;
}

export const putPreSignedUrl = async (req, res, next) => {
    try {
        const { key, fileType } = req.body;


        // command to put object
        const command = new PutObjectCommand({
            Bucket: process.env.BUCKET_NAME,
            Key: key,
            ContentType: fileType,
        })

        // create a presigned url
        const preSigned = await getSignedUrl(s3, command, {
            expiresIn: 60 * 60
        })

        const url = `https://${process.env.BUCKET_NAME}.s3.ap-south-1.amazonaws.com/${key}`

        return sendResponse(res, 200, {
            preSigned,
            url
        });
    } catch (err) {
        console.log(err)
        return next(new CustomError())
    }
}

export const deleteProfileImage = async (req, res, next) => {
    try {
        const userId = req.user._id;
        const user = await User.findById(userId);

        if (!user.profileImg) {
            return sendResponse(res, 400, "No profile image exists");
        }

        const url = new URL(user.profileImg);
        const pathParts = url.pathname.split('/');
        const key = pathParts[pathParts.length - 1]; 

        const deleteCommand = new DeleteObjectCommand({
            Bucket: process.env.BUCKET_NAME,
            Key: key
        });
        await s3.send(deleteCommand);

        user.profileImg = null;
        await user.save();

        return sendResponse(res, 200, "Profile image deleted");
    } catch (err) {
        console.log(err);
        return next(new CustomError());
    }
}

export const deleteS3Object = async (req, res, next) => {
    try {
        const { key } = req.body;

        const command = new DeleteObjectCommand({
            Bucket: process.env.BUCKET_NAME,
            Key: key,
        });

        await s3.send(command);

        return sendResponse(res, 200, { message: 'Image deleted successfully' });
    } catch (err) {
        console.log(err);
        return next(new CustomError());
    }
}